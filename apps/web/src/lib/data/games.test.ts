import { afterEach, describe, expect, it, vi } from "vitest";
import { log } from "@/lib/log";

const RID = "rid-games-000001";
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-request-id": RID }) }));
vi.mock("next/cache", () => ({ io: async () => {} }));

// Every query-builder method returns the builder; awaiting it gives the next queued result.
const results: { data: unknown; error: unknown }[] = [];
const builder: Record<string, unknown> = new Proxy({}, {
  get: (_target, key) => (key === "then" ? (resolve: (value: unknown) => void) => resolve(results.shift()) : () => builder),
});
vi.mock("@/lib/supabase/public-client", () => ({ getPublicSupabase: () => builder }));

const { getCurrentWeek, getWeekGames } = await import("./games");

describe("games data", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    results.length = 0;
  });

  it("logs a failed read once, with its cause and request id, then throws", async () => {
    const error = vi.spyOn(log, "error").mockImplementation(() => {});
    results.push({ data: null, error: { code: "57014", message: "statement timeout" } });
    await expect(getWeekGames({ season: 2026, week: 17 })).rejects.toThrow("Loading games failed (week)");
    expect(error).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ event: "games.load_failed", requestId: RID, cause: "57014", query: "week" }));
  });

  it("falls back to the last week played when nothing is coming up", async () => {
    results.push({ data: null, error: null }, { data: { season: 2026, week: 22 }, error: null });
    expect(await getCurrentWeek()).toEqual({ season: 2026, week: 22 });
  });

  it("returns null when there are no games at all", async () => {
    results.push({ data: null, error: null }, { data: null, error: null });
    expect(await getCurrentWeek()).toBeNull();
  });
});
