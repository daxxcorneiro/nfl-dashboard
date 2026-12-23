import { createServerClient } from "@supabase/ssr";
import { describe, expect, it } from "vitest";
import { callbackUrl, classifyOtpError, startGoogleSignIn } from "./sign-in";

describe("callbackUrl", () => {
  it("points at our callback and carries a safe next", () => {
    expect(callbackUrl("http://localhost:3000", "/picks")).toBe("http://localhost:3000/auth/callback?next=%2Fpicks");
  });

  it("drops an unsafe or default next", () => {
    expect(callbackUrl("http://localhost:3000", "//evil.example")).toBe("http://localhost:3000/auth/callback");
    expect(callbackUrl("http://localhost:3000", "/")).toBe("http://localhost:3000/auth/callback");
  });
});

// A9: a real @supabase/ssr client with in-memory cookies. signInWithOAuth only builds a URL and
// stores the PKCE verifier, so no network or Google account is needed.
describe("startGoogleSignIn", () => {
  it("returns the Supabase authorize URL for Google with PKCE, and stores the verifier cookie", async () => {
    const written: { name: string; value: string; options: Record<string, unknown> }[] = [];
    const supabase = createServerClient("http://127.0.0.1:54321", "sb_publishable_test", {
      cookieOptions: { httpOnly: true, sameSite: "lax", secure: true, path: "/" },
      cookies: { getAll: () => [], setAll: (cookies) => void written.push(...cookies) },
    });

    const url = new URL(await startGoogleSignIn(supabase, "http://localhost:3000", "/picks"));

    expect(`${url.origin}${url.pathname}`).toBe("http://127.0.0.1:54321/auth/v1/authorize");
    expect(url.searchParams.get("provider")).toBe("google");
    expect(url.searchParams.get("redirect_to")).toBe("http://localhost:3000/auth/callback?next=%2Fpicks");
    expect(url.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.get("code_challenge_method")?.toLowerCase()).toBe("s256");

    const verifier = written.find((cookie) => cookie.name.endsWith("-code-verifier"));
    expect(verifier?.value).toBeTruthy();
    expect(verifier?.options).toMatchObject({ httpOnly: true, sameSite: "lax", secure: true });
  });
});

describe("classifyOtpError", () => {
  it.each([
    [{ status: 429 }, "rate_limited"],
    [{ status: 400, code: "over_email_send_rate_limit" }, "rate_limited"],
    [{ status: 500 }, "unavailable"],
    [{}, "unavailable"],
  ] as const)("%j → %s", (error, expected) => {
    expect(classifyOtpError(error)).toBe(expected);
  });
});
