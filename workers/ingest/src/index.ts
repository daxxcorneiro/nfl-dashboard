import { SupabaseIngestDb } from "./db";
import { parseEnv } from "./env";
import { FORCE_CRON, runTick } from "./ingest";
import { createLogger } from "./log";
import { BalldontlieProvider } from "./providers/balldontlie";
import { FixtureProvider } from "./providers/fixture";
import { createRevalidator } from "./revalidate";

// Cloudflare calls scheduled() on the cron in wrangler.jsonc. There is deliberately no way to
// trigger a run over HTTP in production: fetch() answers 404 to everyone.
// Only handlers may be exported from this file (workerd rejects other exports at startup).

export default {
  async fetch(): Promise<Response> {
    return new Response("Not found", { status: 404 });
  },

  async scheduled(controller: ScheduledController, rawEnv: Record<string, unknown>, ctx: ExecutionContext): Promise<void> {
    const log = createLogger((rawEnv.LOG_LEVEL as "debug" | "info" | "warn" | "error" | undefined) ?? "info");
    let env;
    try {
      env = parseEnv(rawEnv);
    } catch (error) {
      log.error({ event: "ingest.config_invalid", err: error });
      return;
    }
    const provider = env.SPORTS_PROVIDER === "balldontlie" ? new BalldontlieProvider(env.BALLDONTLIE_API_KEY!) : new FixtureProvider();
    const db = new SupabaseIngestDb(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY);
    // "force" is never a configured cron, so only a local test trigger (scripts/tick.mjs) can send it.
    const force = controller.cron === FORCE_CRON;
    const revalidate = env.WEB_URL && env.REVALIDATE_SECRET ? createRevalidator(env.WEB_URL, env.REVALIDATE_SECRET) : undefined;
    ctx.waitUntil(runTick({ now: new Date(controller.scheduledTime), provider, db, log, force, revalidate }));
  },
};
