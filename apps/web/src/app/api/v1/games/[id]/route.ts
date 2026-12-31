import { z } from "zod";
import { parseInput, parseQuery, wholeNumber } from "@/lib/api/input";
import { readCached } from "@/lib/api/loaded";
import { ApiProblem } from "@/lib/api/problem";
import { publicRoute } from "@/lib/api/route";
import { loadGame, sharedMaxAge } from "@/lib/data/games";

// GET /api/v1/games/{id}: one game with its teams and score.

const Path = z.object({ id: wholeNumber(1, 999_999_999_999_999) });
const NoQuery = z.strictObject({});

export const { GET, OPTIONS, POST, PUT, PATCH, DELETE } = publicRoute<{ id: string }>("/api/v1/games/{id}", async (request, params) => {
  const { id } = parseInput(Path, params);
  parseQuery(NoQuery, new URL(request.url).searchParams);
  const { value: game, cache } = await readCached(() => loadGame(id));
  if (!game) throw new ApiProblem(404, "There is no game with that id");
  return { body: { data: game }, sharedMaxAge: sharedMaxAge([game], true), cache };
});
