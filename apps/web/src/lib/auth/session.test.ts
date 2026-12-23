import { afterEach, describe, expect, it, vi } from "vitest";
import { log } from "@/lib/log";

// The Supabase query is faked; the logging and the null-on-failure contract are the real code.
// (React's cache() only memoizes inside a server render, so here every call runs the query.)
const RID = "rid-session-0001";
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-request-id": RID }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const maybeSingle = vi.fn();
const getClaims = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getClaims },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }),
  }),
}));

const { getProfile, getSessionUserId } = await import("./session");

describe("getSessionUserId", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("returns the verified user id", async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: "u1" } }, error: null });
    expect(await getSessionUserId()).toBe("u1");
  });

  // An outage reads as "signed out" (the gate redirects to /login), so it must not be silent.
  it("warns once with the cause and request id when Supabase can't be reached", async () => {
    const warn = vi.spyOn(log, "warn").mockImplementation(() => {});
    getClaims.mockResolvedValue({ data: null, error: { name: "AuthRetryableFetchError", status: 0, message: "fetch failed" } });

    expect(await getSessionUserId()).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ event: "auth.session.check_failed", requestId: RID, cause: "AuthRetryableFetchError" }));
  });

  it("logs a rejected or missing session at debug only", async () => {
    const warn = vi.spyOn(log, "warn").mockImplementation(() => {});
    const debug = vi.spyOn(log, "debug").mockImplementation(() => {});
    getClaims.mockResolvedValue({ data: null, error: { name: "AuthApiError", status: 403, code: "bad_jwt", message: "invalid JWT" } });

    expect(await getSessionUserId()).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    expect(debug).toHaveBeenCalledWith(expect.objectContaining({ event: "auth.session.check_failed", cause: "bad_jwt" }));
  });
});

describe("getProfile", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("returns the profile row", async () => {
    maybeSingle.mockResolvedValue({ data: { display_name: "Fan 1a2b3c", favorite_team_id: null }, error: null });
    expect(await getProfile("u1")).toEqual({ display_name: "Fan 1a2b3c", favorite_team_id: null });
  });

  // Diagnostics: a failed read is logged once, with its cause and the request id, and the
  // caller gets null (the header falls back to "Your account", /account shows an alert).
  it("logs a failed read once with the cause and request id, and returns null", async () => {
    const error = vi.spyOn(log, "error").mockImplementation(() => {});
    maybeSingle.mockResolvedValue({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } });

    expect(await getProfile("u1")).toBeNull();
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ event: "profile.load_failed", requestId: RID, userId: "u1", cause: "57014" }));
  });

  it("treats a missing row as a failure, since the signup trigger always creates one", async () => {
    const error = vi.spyOn(log, "error").mockImplementation(() => {});
    maybeSingle.mockResolvedValue({ data: null, error: null });

    expect(await getProfile("u1")).toBeNull();
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ event: "profile.load_failed", cause: "missing_row", requestId: RID }));
  });
});
