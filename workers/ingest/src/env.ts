import { z } from "zod";

// The worker's settings, checked once per run. A missing or malformed value stops the run with
// a clear message instead of failing halfway through. Names only here; values come from
// wrangler.jsonc vars (non-secret) and .dev.vars / `wrangler secret put` (secret).

/** A setting left empty in .dev.vars ("NAME=") counts as not set. */
const optional = <S extends z.ZodType>(schema: S) => z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

const Env = z
  .object({
    SPORTS_PROVIDER: z.enum(["fixture", "balldontlie"]).default("fixture"),
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
    SUPABASE_URL: z.url(),
    SUPABASE_SECRET_KEY: z.string().min(20),
    BALLDONTLIE_API_KEY: z.string().min(10).optional(),
    // Where to report changed games, and the secret that proves it's us. Without both, scores
    // still flow; the web app's API copies just live up to a minute or so longer.
    WEB_URL: optional(z.url()),
    REVALIDATE_SECRET: optional(z.string().min(32)),
  })
  .refine((env) => env.SPORTS_PROVIDER !== "balldontlie" || env.BALLDONTLIE_API_KEY, {
    error: "BALLDONTLIE_API_KEY is required when SPORTS_PROVIDER=balldontlie (put it in workers/ingest/.dev.vars)",
    path: ["BALLDONTLIE_API_KEY"],
  });
export type Env = z.infer<typeof Env>;

export function parseEnv(raw: Record<string, unknown>): Env {
  const result = Env.safeParse(raw);
  if (!result.success) {
    // Field names and rules only: zod's messages never include the values.
    const problems = result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
    throw new Error(`Invalid worker settings. ${problems}. See workers/ingest/.dev.vars.example.`);
  }
  return result.data;
}
