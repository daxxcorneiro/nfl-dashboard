import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isProtected, sessionErrorLevel, updateSession } from "./proxy";

// No auth cookies means getClaims answers "no session" locally, without a network call, so
// these run against the real @supabase/ssr client.
beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
});

function request(path: string, headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost:3000${path}`, { headers });
}

describe("isProtected", () => {
  it.each([
    ["/picks", true],
    ["/picks/week/3", true],
    ["/account", true],
    ["/picksfoo", false],
    ["/", false],
    ["/teams", false],
    ["/login", false],
  ])("%s → %s", (path, expected) => {
    expect(isProtected(path)).toBe(expected);
  });
});

describe("updateSession", () => {
  // A4
  it("sends a signed-out visitor of /picks to /login with next", async () => {
    const response = await updateSession(request("/picks?week=3"));
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("next")).toBe("/picks?week=3");
  });

  // The redirect depends on the visitor's cookies, so a shared cache must never keep it.
  it("marks the redirect to /login as private and uncacheable", async () => {
    const response = await updateSession(request("/account"));
    expect(response.status).toBe(307);
    expect(response.headers.get("cache-control")).toMatch(/private/);
    expect(response.headers.get("cache-control")).toMatch(/no-store/);
  });

  it("lets a signed-out visitor through to public pages", async () => {
    const response = await updateSession(request("/teams"));
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  // A10
  it("gives every response a request id, and passes it on to the page", async () => {
    const response = await updateSession(request("/teams"));
    const id = response.headers.get("x-request-id");
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    // NextResponse.next({ request: { headers } }) forwards overridden request headers this way.
    expect(response.headers.get("x-middleware-request-x-request-id")).toBe(id);
  });

  it("keeps a valid incoming request id, including on redirects", async () => {
    const response = await updateSession(request("/account", { "x-request-id": "client-rid-0001" }));
    expect(response.headers.get("x-request-id")).toBe("client-rid-0001");
  });
});

describe("sessionErrorLevel", () => {
  it.each([
    [{ name: "AuthSessionMissingError", status: 400 }, "debug"],
    [{ name: "AuthApiError", status: 400 }, "debug"], // refresh token revoked or already used
    [{ name: "AuthApiError", status: 403 }, "debug"],
    [{ name: "AuthApiError", status: 429 }, "warn"], // rate-limited refresh: the user gets signed out
    [{ name: "AuthApiError", status: 500 }, "warn"], // Supabase Auth itself is failing
    [{ name: "AuthApiError" }, "warn"],
    [{ name: "AuthRetryableFetchError", status: 0 }, "warn"], // timeout or network
    [{ name: "AuthInvalidJwtError", status: 400 }, "warn"], // bad signature: worth a look
  ])("%o → %s", (error, expected) => {
    expect(sessionErrorLevel(error)).toBe(expected);
  });
});
