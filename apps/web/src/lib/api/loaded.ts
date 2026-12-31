import type { Loaded } from "@/lib/data/games";
import { ApiProblem } from "./problem";

/**
 * Runs a cached read: says whether the cache answered, and turns a failed read into a 503 whose
 * cause goes to the log only. It takes the function, not its result, so the clock is always read
 * before the load starts.
 */
export async function readCached<T>(load: () => Promise<Loaded<T>>): Promise<{ value: T; cache: "hit" | "miss" }> {
  const startedAt = Date.now();
  const result = await load();
  if (!result.ok) {
    throw new ApiProblem(503, "The database didn't answer. Try again in a moment.", { cause: new Error(`${result.code}: ${result.detail}`) });
  }
  return { value: result.value, cache: result.loadedAt < startedAt ? "hit" : "miss" };
}
