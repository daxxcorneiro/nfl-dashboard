import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchWithTimeout } from "./public-client";

// The client is a module-level singleton, so each test imports a fresh copy of the module.
async function loadGetPublicSupabase() {
  vi.resetModules();
  return (await import("./public-client")).getPublicSupabase;
}

describe("getPublicSupabase", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"])(
    "names %s and the fix when it is missing",
    async (name) => {
      vi.stubEnv(name, "");
      const getPublicSupabase = await loadGetPublicSupabase();
      expect(() => getPublicSupabase()).toThrow(`Missing ${name}.`);
      expect(() => getPublicSupabase()).toThrow(/apps\/web\/\.env\.example to apps\/web\/\.env\.local/);
    },
  );

  it("creates one client and reuses it", async () => {
    const getPublicSupabase = await loadGetPublicSupabase();
    expect(getPublicSupabase()).toBe(getPublicSupabase());
  });
});

describe("fetchWithTimeout", () => {
  // A fetch that never answers, like a hung connection; it only settles when aborted.
  const hangingFetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
    }),
  );
  beforeEach(() => {
    vi.stubGlobal("fetch", hangingFetch);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("aborts a request that takes longer than the timeout", async () => {
    await expect(fetchWithTimeout(20)("http://127.0.0.1:54321/rest/v1/teams")).rejects.toMatchObject({
      name: "TimeoutError",
    });
  });

  it("still honours the caller's own abort signal", async () => {
    const caller = new AbortController();
    const pending = fetchWithTimeout(60_000)("http://127.0.0.1:54321/rest/v1/teams", { signal: caller.signal });
    caller.abort(new Error("caller gave up"));
    await expect(pending).rejects.toThrow("caller gave up");
  });
});
