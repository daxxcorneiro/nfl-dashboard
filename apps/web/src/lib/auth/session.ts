import { redirect } from "next/navigation";
import { cache } from "react";
import { log } from "@/lib/log";
import { getRequestId } from "@/lib/request-id";
import { sessionErrorLevel } from "@/lib/supabase/proxy";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// The real auth gate. proxy.ts also redirects signed-out visitors, but it can be skipped
// (its matcher leaves out some paths, and proxy bypasses have happened before:
// CVE-2025-29927), so every protected page and action checks the session itself.
//
// cache(): the header and the page both ask "who is signed in?" and "what's their profile?"
// during one page view. React memoizes each answer for the current request only (never across
// requests or users), so a page view does one session check and one profile read, not two.

/** The signed-in user's id, or null. getClaims verifies the token's signature. */
export const getSessionUserId = cache(async (): Promise<string | null> => {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getClaims();
  // A rejected token is just "signed out" (debug). An outage or timeout also reads as signed out
  // and sends the visitor to /login, so it warns here too: the proxy's warn is missing whenever
  // the proxy was skipped. During an outage that means two warns per view (proxy + page).
  if (error) {
    log[sessionErrorLevel(error)]({ event: "auth.session.check_failed", requestId: await getRequestId(), source: "page", cause: error.code ?? error.name, err: error });
  }
  return data?.claims.sub ?? null;
});

/** For protected pages: the user's id, or a redirect to /login that comes back to `path`. */
export async function requireUserId(path: string): Promise<string> {
  const userId = await getSessionUserId();
  if (!userId) redirect(`/login?next=${encodeURIComponent(path)}`);
  return userId;
}

export type Profile = { display_name: string; favorite_team_id: string | null };

/**
 * The user's profile, or null if it couldn't be read. Failures are logged here, so each is
 * logged once per request however many components ask. A missing row is a failure too: the
 * signup trigger always creates one.
 */
export const getProfile = cache(async (userId: string): Promise<Profile | null> => {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("profiles").select("display_name, favorite_team_id").eq("user_id", userId).maybeSingle();
  if (error || !data) {
    const cause = error ? error.code || "no_code" : "missing_row";
    log.error({ event: "profile.load_failed", requestId: await getRequestId(), userId, cause, detail: error?.message });
    return null;
  }
  return data;
});
