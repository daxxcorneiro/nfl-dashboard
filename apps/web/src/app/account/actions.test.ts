import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { log } from "@/lib/log";

// Next's request APIs and the Supabase call are faked; the schema, error mapping and logging
// are the real code.
const RID = "rid-profile-0001";
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-request-id": RID }) }));
const refresh = vi.fn();
vi.mock("next/cache", () => ({ refresh }));

const getClaims = vi.fn();
const single = vi.fn();
const update = vi.fn(() => ({ eq: () => ({ select: () => ({ single }) }) }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ auth: { getClaims }, from: () => ({ update }) }),
}));

const { updateProfile } = await import("./actions");

function form(displayName: string, favoriteTeamId = "") {
  const data = new FormData();
  data.set("displayName", displayName);
  data.set("favoriteTeamId", favoriteTeamId);
  return updateProfile({ status: "idle" }, data);
}

describe("updateProfile", () => {
  beforeEach(() => {
    getClaims.mockResolvedValue({ data: { claims: { sub: "u1" } }, error: null });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("saves the trimmed name and re-renders the page", async () => {
    single.mockResolvedValue({ data: { display_name: "Bills Mafia", favorite_team_id: "BUF" }, error: null });
    expect(await form("  Bills Mafia ", "BUF")).toEqual({ status: "saved", displayName: "Bills Mafia", favoriteTeamId: "BUF" });
    expect(update).toHaveBeenCalledWith({ display_name: "Bills Mafia", favorite_team_id: "BUF" });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  // A10: a session check that fails because Supabase is unreachable is logged once, with its
  // cause and the request id, and isn't shown to the user as "your session ended".
  it("reports a failed session check as a failure, not as signed out", async () => {
    const warn = vi.spyOn(log, "warn");
    const info = vi.spyOn(log, "info");
    const timeout = Object.assign(new Error("fetch failed"), { name: "AuthRetryableFetchError", status: 0 });
    getClaims.mockResolvedValue({ data: null, error: timeout });
    expect(await form("Fan Name")).toEqual({ status: "error", message: "Saving failed. Try again.", requestId: RID });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toMatchObject({ event: "profile.update_failed", requestId: RID, cause: "AuthRetryableFetchError" });
    expect(info).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("treats a missing session as signed out", async () => {
    const warn = vi.spyOn(log, "warn");
    getClaims.mockResolvedValue({ data: null, error: Object.assign(new Error("Auth session missing!"), { name: "AuthSessionMissingError", status: 400 }) });
    expect(await form("Fan Name")).toMatchObject({ status: "error", message: "Your session ended. Sign in again." });
    expect(warn).not.toHaveBeenCalled();
  });

  // A8: invalid input writes nothing.
  it("returns field errors and never calls the database for invalid input", async () => {
    expect(await form("x", "kc")).toMatchObject({
      status: "invalid",
      fieldErrors: { displayName: expect.stringContaining("at least 2"), favoriteTeamId: "Pick a team from the list." },
      requestId: RID,
    });
    expect(update).not.toHaveBeenCalled();
  });

  it.each([
    ["23503", { favoriteTeamId: "Pick a team from the list." }],
    ["23514", { displayName: "That display name isn't allowed." }],
  ])("maps database error %s to a field error", async (code, fieldErrors) => {
    single.mockResolvedValue({ data: null, error: { code, message: "violates constraint" } });
    expect(await form("Fan Name", "ZZ")).toEqual({ status: "invalid", fieldErrors, requestId: RID });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("asks a signed-out user to sign in again", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    expect(await form("Fan Name")).toMatchObject({ status: "error", requestId: RID });
    expect(update).not.toHaveBeenCalled();
  });

  // Diagnostics: an unexpected failure logs once at error, with the cause and the request id.
  it("logs an unexpected database failure once with cause and request id", async () => {
    const error = vi.spyOn(log, "error");
    single.mockResolvedValue({ data: null, error: { code: "PGRST301", message: "JWT expired" } });
    expect(await form("Fan Name")).toEqual({ status: "error", message: "Saving failed. Try again.", requestId: RID });
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]?.[0]).toMatchObject({ event: "profile.update_failed", requestId: RID, cause: "PGRST301" });
  });
});
