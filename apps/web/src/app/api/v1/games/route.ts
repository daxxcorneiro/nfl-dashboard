import { z } from "zod";
import { CursorParam, encodeCursor } from "@/lib/api/cursor";
import { parseQuery, wholeNumber } from "@/lib/api/input";
import { readCached } from "@/lib/api/loaded";
import { publicRoute } from "@/lib/api/route";
import { loadCurrentSeason, loadGames, sharedMaxAge } from "@/lib/data/games";
import { FIRST_WEEK, GAME_STATUSES, LAST_WEEK } from "@/lib/games/game";

// GET /api/v1/games: a season's games in kickoff order, filtered and paginated.

const Query = z.strictObject({
  season: wholeNumber(2000, 2100).optional(),
  week: wholeNumber(FIRST_WEEK, LAST_WEEK).optional(),
  team: z.string().regex(/^[A-Z]{2,3}$/, "must be a team id in capitals, like KC").optional(),
  status: z.enum(GAME_STATUSES, `must be one of: ${GAME_STATUSES.join(", ")}`).optional(),
  limit: wholeNumber(1, 100).default(25),
  cursor: CursorParam.optional(),
});

export const { GET, OPTIONS, POST, PUT, PATCH, DELETE } = publicRoute("/api/v1/games", async (request) => {
  const { cursor, season: asked, limit, ...filter } = parseQuery(Query, new URL(request.url).searchParams);
  const season = asked ?? (await readCached(loadCurrentSeason)).value;
  if (season === null) return { body: { data: [], meta: { season: null, limit, nextCursor: null } }, sharedMaxAge: 60, cache: "none" };

  const { value, cache } = await readCached(() => loadGames({ ...filter, season, limit, after: cursor }));
  return {
    body: { data: value.games, meta: { season, limit, nextCursor: value.next && encodeCursor(value.next) } },
    sharedMaxAge: sharedMaxAge(value.games),
    cache,
  };
});
