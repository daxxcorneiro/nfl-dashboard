import { expect, test, type APIRequestContext } from "@playwright/test";
import { contractProblems } from "../test-support/openapi";
import { adminClient } from "./support/db";

// M2c over real HTTP, with Next's real cache and a real database: what the unit tests in
// src/app/api can't prove. Season 2098 is only used here.

const db = adminClient();
const base = { season: 2098, season_type: "regular", home_team_id: "KC", away_team_id: "DEN", kickoff_at: "2098-09-14T17:00:00Z", status: "scheduled" };
const LIST = "/api/v1/games";

// Every test is its own "visitor", so they don't share the rate limit.
const as = (visitor: number, headers: Record<string, string> = {}) => ({ headers: { "x-forwarded-for": `203.0.113.${visitor}`, ...headers } });

async function getJson(request: APIRequestContext, path: string, spec: string, options: ReturnType<typeof as>) {
  const response = await request.get(path, options);
  const body = await response.text();
  expect(contractProblems(spec, { status: response.status(), contentType: response.headers()["content-type"] ?? null, body })).toEqual([]);
  return { response, headers: response.headers(), body: body === "" ? null : JSON.parse(body) };
}

let ids: number[] = [];
test.beforeAll(async () => {
  await db.from("games").delete().eq("season", 2098);
  // Seven games, five of them at the same moment: ties are where paging usually breaks.
  const rows = Array.from({ length: 7 }, (_, i) => ({ ...base, week: 1, provider_id: `e2e-api-${i}`, ...(i > 4 ? { kickoff_at: `2098-09-1${i}T17:00:00Z` } : {}) }));
  const { data, error } = await db.from("games").insert(rows).select("id");
  expect(error).toBeNull();
  ids = data!.map((game) => game.id);
});
test.afterAll(async () => {
  await db.from("games").delete().eq("season", 2098);
});

test("API1, API2: following nextCursor returns every game exactly once, in order", async ({ request }) => {
  const seen: number[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const { body } = await getJson(request, `${LIST}?season=2098&week=1&limit=2${cursor ? `&cursor=${cursor}` : ""}`, LIST, as(1));
    seen.push(...body.data.map((game: { id: number }) => game.id));
    cursor = body.meta.nextCursor;
    pages += 1;
  } while (cursor && pages < 10);
  expect(seen).toEqual(ids);
  expect(pages).toBe(4);

  const team = await getJson(request, `${LIST}?season=2098&team=GB`, LIST, as(1));
  expect(team.body.data).toEqual([]);
});

test("API5, A16: an unchanged game is a 304; after the worker's call the new score is there at once", async ({ request }) => {
  const path = `${LIST}/${ids[0]}`;
  const spec = `${LIST}/{id}`;
  const first = await getJson(request, path, spec, as(2));
  expect(first.headers["cache-control"]).toContain("public");
  const again = await getJson(request, path, spec, as(2, { "if-none-match": first.headers.etag! }));
  expect(again.response.status()).toBe(304);

  expect((await db.from("games").update({ home_score: 7, away_score: 0, status: "in_progress" }).eq("id", ids[0]!)).error).toBeNull();
  // Proof that the answer really comes from the cache: the database changed, the API hasn't noticed.
  expect((await getJson(request, path, spec, as(2))).body.data.homeScore).toBeNull();

  const tell = (secret: string) => request.post("/api/internal/revalidate", { headers: { authorization: `Bearer ${secret}` }, data: { gameIds: [ids[0]] } });
  expect((await tell("wrong")).status()).toBe(401);
  expect((await tell(process.env.E2E_REVALIDATE_SECRET!)).status()).toBe(204);

  const changed = await getJson(request, path, spec, as(2, { "if-none-match": first.headers.etag! }));
  expect(changed.response.status()).toBe(200);
  expect(changed.body.data).toMatchObject({ homeScore: 7, awayScore: 0, status: "in_progress" });
  // The list this game is in was cached too, and carries the same tag.
  const list = await getJson(request, `${LIST}?season=2098&week=1&limit=2`, LIST, as(2));
  expect(list.body.data[0].homeScore).toBe(7);
});

test("API3, API4, API6: bad input, unknown games and writes get the documented errors", async ({ request }) => {
  expect((await getJson(request, `${LIST}?week=99`, LIST, as(3))).response.status()).toBe(400);
  expect((await getJson(request, `${LIST}/999999999`, `${LIST}/{id}`, as(3))).response.status()).toBe(404);
  const write = await request.post(LIST, as(3));
  expect(write.status()).toBe(405);
  expect(write.headers().allow).toBe("GET, OPTIONS");
});

test("API7: the 61st request in a minute is a 429, and another visitor is unaffected", async ({ request }) => {
  for (let i = 0; i < 60; i += 1) expect((await request.get(`${LIST}?week=0`, as(4))).status()).toBe(400);
  const blocked = await getJson(request, `${LIST}?week=0`, LIST, as(4));
  expect(blocked.response.status()).toBe(429);
  expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
  expect((await request.get(`${LIST}?week=0`, as(5))).status()).toBe(400);
});

test("one request id per response, no cookies, and other websites may read it", async ({ request }) => {
  const { headers } = await getJson(request, `${LIST}?season=2098`, LIST, as(6, { "x-request-id": "rid-e2e-0000001", cookie: "sb-test=1" }));
  expect(headers["x-request-id"]).toBe("rid-e2e-0000001");
  expect(headers["set-cookie"]).toBeUndefined();
  expect(headers["access-control-allow-origin"]).toBe("*");
  const preflight = await request.fetch(LIST, { method: "OPTIONS", ...as(6) });
  expect(preflight.status()).toBe(204);
  expect(preflight.headers()["access-control-allow-methods"]).toBe("GET, OPTIONS");
});

test("A14: health answers without being cached", async ({ request }) => {
  const { headers, body } = await getJson(request, "/api/health", "/api/health", as(7));
  expect(body.database).toBe("ok");
  expect(headers["cache-control"]).toBe("no-store");
});
