import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { log } from "@/lib/log";

// The Supabase call is the only thing faked: everything else (redirect building, safeNext,
// logging) is the real code.
const exchangeCodeForSession = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ auth: { exchangeCodeForSession } }),
}));

const { GET } = await import("./route");

const RID = "rid-test-00000001";
function callback(query: string) {
  return GET(new NextRequest(`http://localhost:3000/auth/callback${query}`, { headers: { "x-request-id": RID } }));
}

describe("GET /auth/callback", () => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warn = vi.spyOn(log, "warn");
  });
  afterEach(() => {
    vi.restoreAllMocks();
    exchangeCodeForSession.mockReset();
  });

  it("signs in and goes to a safe next with 303", async () => {
    exchangeCodeForSession.mockResolvedValue({ data: { user: { id: "u1", app_metadata: { provider: "email" } } }, error: null });
    const response = await callback("?code=abc&next=%2Fpicks");
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("http://localhost:3000/picks");
    expect(exchangeCodeForSession).toHaveBeenCalledWith("abc");
  });

  // A2, end to end through the route.
  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "%2F%2Fevil.example", "/.//evil.example"])(
    "never leaves the site for next=%s",
    async (next) => {
      exchangeCodeForSession.mockResolvedValue({ data: { user: { id: "u1", app_metadata: {} } }, error: null });
      const response = await callback(`?code=abc&next=${encodeURIComponent(next)}`);
      expect(response.headers.get("location")).toBe("http://localhost:3000/");
    },
  );

  // A3 + A10: a failed exchange logs once, with the cause and the request id, and the error
  // page gets the same id so the user can quote it.
  it("sends a failed exchange to /auth/error and logs it once with cause and request id", async () => {
    exchangeCodeForSession.mockResolvedValue({
      data: { user: null, session: null },
      error: Object.assign(new Error("invalid flow state"), { name: "AuthApiError", code: "flow_state_not_found", status: 404 }),
    });
    const response = await callback("?code=reused");

    const location = new URL(response.headers.get("location") ?? "");
    expect(location.pathname).toBe("/auth/error");
    expect(location.searchParams.get("reason")).toBe("exchange_failed");
    expect(location.searchParams.get("rid")).toBe(RID);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toMatchObject({ event: "auth.callback.failed", requestId: RID, cause: "flow_state_not_found" });
    // The one-time code itself must not reach the logs.
    expect(JSON.stringify(warn.mock.calls[0])).not.toContain("reused");
  });

  it("explains an expired link", async () => {
    const response = await callback("?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired");
    expect(new URL(response.headers.get("location") ?? "").searchParams.get("reason")).toBe("expired");
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toMatchObject({ cause: "otp_expired", requestId: RID });
  });

  it("logs only a plain error code from the URL, never arbitrary text", async () => {
    await callback(`?error=${encodeURIComponent("victim@example.com said hi\n{\"level\":\"fatal\"}")}`);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toMatchObject({ cause: "unrecognised_error", requestId: RID });
    expect(JSON.stringify(warn.mock.calls[0])).not.toContain("victim@example.com");
  });

  it("handles a missing code", async () => {
    const response = await callback("");
    expect(new URL(response.headers.get("location") ?? "").searchParams.get("reason")).toBe("missing_code");
  });
});
