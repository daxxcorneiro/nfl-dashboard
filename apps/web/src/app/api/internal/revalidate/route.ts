import { createHash, timingSafeEqual } from "node:crypto";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import { parseInput } from "@/lib/api/input";
import { ApiProblem, problemResponse } from "@/lib/api/problem";
import { gameTag } from "@/lib/data/games";
import { log } from "@/lib/log";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/request-id";

// POST /api/internal/revalidate: the ingest worker says which games changed and we drop their
// cached copies. Not part of the public API, so it isn't in openapi.yaml and sends no CORS headers.

const Body = z.strictObject({ gameIds: z.array(z.number().int().positive()).min(1).max(500) });
const MIN_SECRET_LENGTH = 32;

/** Comparing hashes in constant time: how long it takes says nothing about how close a guess was. */
function isAuthorized(header: string | null, secret: string): boolean {
  const hash = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(header ?? ""), hash(`Bearer ${secret}`));
}

export async function POST(request: Request): Promise<Response> {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));
  try {
    const secret = process.env.REVALIDATE_SECRET;
    if (!secret || secret.length < MIN_SECRET_LENGTH) {
      log.error({ event: "revalidate.not_configured", requestId }, `REVALIDATE_SECRET must be set to ${MIN_SECRET_LENGTH} characters or more`);
      throw new ApiProblem(503, "This endpoint isn't set up");
    }
    if (!isAuthorized(request.headers.get("authorization"), secret)) {
      log.warn({ event: "revalidate.unauthorized", requestId });
      throw new ApiProblem(401, "Missing or wrong credentials", { headers: { "WWW-Authenticate": "Bearer" } });
    }
    const { gameIds } = parseInput(Body, await request.json().catch(() => null));
    // expire: 0 means "never serve the old copy again", not "serve it once more while refreshing".
    for (const id of gameIds) revalidateTag(gameTag(id), { expire: 0 });
    log.info({ event: "revalidate.ok", requestId, games: gameIds.length });
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store", [REQUEST_ID_HEADER]: requestId } });
  } catch (error) {
    if (error instanceof ApiProblem) return problemResponse(error, requestId);
    log.error({ event: "revalidate.failed", requestId, err: error });
    return problemResponse(new ApiProblem(500, "Something went wrong on our side"), requestId);
  }
}
