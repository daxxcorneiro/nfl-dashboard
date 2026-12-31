import { z } from "zod";
import { FIRST_WEEK, LAST_WEEK } from "./game";

// ?season=&week= come from the address bar, so they can be anything. Server-only (zod stays out
// of the browser bundle).
const WeekParams = z.object({
  season: z.coerce.number().int().min(2000).max(2100),
  week: z.coerce.number().int().min(FIRST_WEEK).max(LAST_WEEK),
});
export type Week = z.infer<typeof WeekParams>;

/** null = no week asked for (show the current one); "invalid" = asked for one that can't exist. */
export function parseWeekParams(params: Record<string, string | string[] | undefined>): Week | null | "invalid" {
  if (params.season === undefined && params.week === undefined) return null;
  // Repeated params (?week=1&week=2) arrive as arrays; coerce would turn ["5"] into 5.
  if (typeof params.season !== "string" || typeof params.week !== "string") return "invalid";
  const parsed = WeekParams.safeParse(params);
  return parsed.success ? parsed.data : "invalid";
}
