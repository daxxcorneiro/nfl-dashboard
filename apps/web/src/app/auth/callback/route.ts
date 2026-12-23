import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/auth/safe-next";
import { log } from "@/lib/log";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/request-id";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// Both sign-in methods end here. The magic link and Google send the browser back with a
// one-time ?code=; we swap it (plus the PKCE verifier cookie set when sign-in started) for a
// session, which @supabase/ssr stores as HttpOnly cookies on this response.

export type CallbackFailure = "missing_code" | "expired" | "exchange_failed";

// The error params come from the URL, so anyone can put anything there (an email, a 10 KB
// string). Only a plain error code goes into the logs.
const ERROR_CODE = /^[a-z0-9_]{1,64}$/;
function providerErrorCode(searchParams: URLSearchParams): string | null {
  const raw = searchParams.get("error_code") ?? searchParams.get("error");
  if (raw === null) return null;
  return ERROR_CODE.test(raw) ? raw : "unrecognised_error";
}

function errorRedirect(origin: string, requestId: string, reason: CallbackFailure): NextResponse {
  const url = new URL("/auth/error", origin);
  url.searchParams.set("reason", reason);
  url.searchParams.set("rid", requestId);
  return NextResponse.redirect(url, 303);
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));
  const { origin, searchParams } = request.nextUrl;
  const next = safeNext(searchParams.get("next"));
  const authCode = searchParams.get("code");

  // Supabase redirects here with error params when a link is expired or already used.
  const providerError = providerErrorCode(searchParams);
  if (!authCode) {
    const reason: CallbackFailure = providerError === "otp_expired" ? "expired" : "missing_code";
    log.warn({ event: "auth.callback.failed", requestId, cause: providerError ?? "missing_code" });
    return errorRedirect(origin, requestId, reason);
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(authCode);
  if (error) {
    log.warn({ event: "auth.callback.failed", requestId, cause: error.code ?? error.name, status: error.status, err: error });
    return errorRedirect(origin, requestId, error.code === "otp_expired" ? "expired" : "exchange_failed");
  }

  log.info({ event: "auth.callback.ok", requestId, userId: data.user.id, provider: data.user.app_metadata.provider });
  // 303 turns the follow-up into a plain GET of the destination page.
  return NextResponse.redirect(new URL(next, origin), 303);
}
