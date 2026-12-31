import { publicRoute } from "@/lib/api/route";
import { readHealth } from "@/lib/data/health";
import { log } from "@/lib/log";

// GET /api/health: is the app up, does the database answer, are scores fresh? Never cached.

export const { GET, OPTIONS, POST, PUT, PATCH, DELETE } = publicRoute("/api/health", async (_request, _params, requestId) => {
  const { health, error } = await readHealth(Date.now());
  if (error) log.error({ event: "health.database_unreachable", requestId, cause: error.code || "no_code", detail: error.message });
  if (health.status === "degraded") log.warn({ event: "health.ingest_stale", requestId, lastIngestAt: health.lastIngestAt });
  return { body: health, sharedMaxAge: null, cache: "none", status: health.status === "down" ? 503 : 200 };
});
