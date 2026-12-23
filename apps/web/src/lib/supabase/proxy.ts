import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { log } from "@/lib/log";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/request-id";
import { AUTH_COOKIE_OPTIONS, fetchWithTimeout, REQUEST_TIMEOUT_MS, supabasePublishableKey, supabaseUrl } from "./env";

// Pages that need a signed-in user. Everything else is public.
export const PROTECTED_PREFIXES = ["/picks", "/account"] as const;

export function isProtected(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

// A rejected or missing session (a 4xx from Supabase Auth) is normal: the user just counts as
// signed out. Anything else (Supabase down or erroring, a timeout, a bad signature) needs a look,
// and so does 429: refreshes all come from this server's IP, and a rate-limited refresh signs
// the user out.
export function sessionErrorLevel(error: { name: string; status?: number }): "debug" | "warn" {
  if (error.name === "AuthSessionMissingError") return "debug";
  const status = error.status ?? 0;
  const rejected = status >= 400 && status < 500 && status !== 429;
  return error.name === "AuthApiError" && rejected ? "debug" : "warn";
}

// The redirect to /login depends on this visitor's cookies, so no shared cache may keep it.
const PRIVATE_NO_STORE = "private, no-store";

// Runs before every page (see src/proxy.ts). Three jobs:
// 1. give the request an id and pass it on to the page and back to the browser;
// 2. refresh the Supabase session, writing any new auth cookies to both the request (so this
//    render sees them) and the response (so the browser keeps them);
// 3. send signed-out visitors of protected pages to /login?next=<where they were going>.
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  const started = performance.now();
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));

  // Rebuilt whenever cookies change, so the forwarded headers always include the latest cookies.
  const forward = () => {
    const headers = new Headers(request.headers);
    headers.set(REQUEST_ID_HEADER, requestId);
    return NextResponse.next({ request: { headers } });
  };
  let response = forward();
  let cacheHeaders: Record<string, string> = {};

  const supabase = createServerClient(supabaseUrl(), supabasePublishableKey(), {
    cookieOptions: AUTH_COOKIE_OPTIONS,
    global: { fetch: fetchWithTimeout(REQUEST_TIMEOUT_MS) },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headersToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = forward();
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        // no-store headers: a response that sets auth cookies must never be cached by a CDN.
        cacheHeaders = headersToSet;
        for (const [key, value] of Object.entries(cacheHeaders)) response.headers.set(key, value);
      },
    },
  });

  // Supabase: run nothing between createServerClient and getClaims, or sessions can drop.
  // getClaims verifies the access token and refreshes it when it's about to expire.
  const { data, error } = await supabase.auth.getClaims();
  const userId = data?.claims.sub;
  const { pathname, search } = request.nextUrl;

  if (error) {
    log[sessionErrorLevel(error)]({ event: "auth.session.check_failed", requestId, path: pathname, cause: error.code ?? error.name, err: error });
  }

  if (!userId && isProtected(pathname)) {
    const login = new URL("/login", request.nextUrl);
    login.searchParams.set("next", `${pathname}${search}`);
    const redirect = NextResponse.redirect(login);
    // Keep any cookie changes (e.g. a cleared stale session) on the redirect too.
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    for (const [key, value] of Object.entries(cacheHeaders)) redirect.headers.set(key, value);
    if (!cacheHeaders["Cache-Control"]) redirect.headers.set("Cache-Control", PRIVATE_NO_STORE);
    redirect.headers.set(REQUEST_ID_HEADER, requestId);
    log.info({ event: "auth.redirect_to_login", requestId, path: pathname });
    return redirect;
  }

  response.headers.set(REQUEST_ID_HEADER, requestId);
  log.info({
    event: "request",
    requestId,
    method: request.method,
    path: pathname,
    signedIn: Boolean(userId),
    duration_ms: Math.round(performance.now() - started),
  });
  return response;
}
