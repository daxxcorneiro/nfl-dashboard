"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { EmailInput } from "@/lib/auth/schema";
import { callbackUrl, classifyOtpError, startGoogleSignIn, type EmailSendFailure } from "@/lib/auth/sign-in";
import { log } from "@/lib/log";
import { getRequestId } from "@/lib/request-id";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// Server actions run only on the server, and Next.js rejects calls whose Origin header doesn't
// match the host, so the Origin we read below is the site the user is actually on. Supabase
// then checks the redirect against its allow-list (supabase/config.toml) as a second guard.

export type EmailSignInState =
  | { status: "idle" }
  | { status: "sent" }
  | { status: "error"; error: "invalid_email" | EmailSendFailure; message: string; requestId: string };

async function siteOrigin(): Promise<string | null> {
  return (await headers()).get("origin");
}

export async function signInWithEmail(_previous: EmailSignInState, formData: FormData): Promise<EmailSignInState> {
  const requestId = await getRequestId();
  const parsed = EmailInput.safeParse({ email: formData.get("email") });
  if (!parsed.success) {
    log.info({ event: "auth.otp.invalid", requestId });
    return { status: "error", error: "invalid_email", message: parsed.error.issues[0]?.message ?? "Enter a valid email address.", requestId };
  }

  const origin = await siteOrigin();
  if (!origin) {
    log.warn({ event: "auth.otp.failed", requestId, cause: "missing_origin" });
    return { status: "error", error: "unavailable", message: "Sign-in is unavailable right now. Try again.", requestId };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: { emailRedirectTo: callbackUrl(origin, formData.get("next")?.toString()), shouldCreateUser: true },
  });
  if (error) {
    const failure = classifyOtpError(error);
    // No `err` here: some Supabase messages quote the address ('Email address "…" is invalid'),
    // and redaction only covers field names. The code and status say what went wrong.
    log.warn({ event: "auth.otp.failed", requestId, cause: error.code ?? error.name, status: error.status });
    const message =
      failure === "rate_limited" ? "Too many sign-in emails. Wait a minute and try again." : "We couldn't send the email. Try again.";
    return { status: "error", error: failure, message, requestId };
  }

  log.info({ event: "auth.otp.sent", requestId });
  return { status: "sent" };
}

export async function signInWithGoogle(formData: FormData): Promise<never> {
  const requestId = await getRequestId();
  const origin = await siteOrigin();
  if (!origin) {
    log.warn({ event: "auth.oauth.failed", requestId, cause: "missing_origin" });
    redirect(`/auth/error?reason=exchange_failed&rid=${requestId}`);
  }

  let url: string;
  try {
    url = await startGoogleSignIn(await createSupabaseServerClient(), origin, formData.get("next")?.toString());
  } catch (error) {
    log.warn({ event: "auth.oauth.failed", requestId, provider: "google", err: error });
    redirect(`/auth/error?reason=exchange_failed&rid=${requestId}`);
  }
  log.info({ event: "auth.oauth.start", requestId, provider: "google" });
  redirect(url); // outside the try: redirect() works by throwing, and catch would swallow it
}

export async function signOut(): Promise<never> {
  const requestId = await getRequestId();
  const supabase = await createSupabaseServerClient();
  // scope "local": signs out this browser only, not the user's other devices.
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) {
    // The cookies are cleared either way; the server-side session just expires on its own.
    log.warn({ event: "auth.signout.failed", requestId, cause: error.code ?? error.name, err: error });
  } else {
    log.info({ event: "auth.signout", requestId });
  }
  redirect("/");
}
