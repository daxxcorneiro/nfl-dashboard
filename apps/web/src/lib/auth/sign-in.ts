import type { SupabaseClient } from "@supabase/supabase-js";
import { safeNext } from "./safe-next";

// The parts of sign-in that don't depend on Next.js request APIs, so tests can drive them with
// a real Supabase client and in-memory cookies.

/** Where Supabase sends the browser after sign-in: our callback, carrying a vetted `next`. */
export function callbackUrl(origin: string, next: string | null | undefined): string {
  const url = new URL("/auth/callback", origin);
  const target = safeNext(next);
  if (target !== "/") url.searchParams.set("next", target);
  return url.toString();
}

/** Starts Google's PKCE flow: stores the verifier cookie and returns Google's sign-in URL. */
export async function startGoogleSignIn(supabase: SupabaseClient, origin: string, next: string | null | undefined): Promise<string> {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: callbackUrl(origin, next) },
  });
  if (error) throw new Error("Starting Google sign-in failed", { cause: error });
  return data.url;
}

export type EmailSendFailure = "rate_limited" | "unavailable";

/** Maps a Supabase signInWithOtp error to what the form tells the user. */
export function classifyOtpError(error: { status?: number; code?: string }): EmailSendFailure {
  return error.status === 429 || error.code === "over_email_send_rate_limit" ? "rate_limited" : "unavailable";
}
