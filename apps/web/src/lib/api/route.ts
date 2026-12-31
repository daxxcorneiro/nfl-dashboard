import { createHash } from "node:crypto";
import { log } from "@/lib/log";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/request-id";
import { ApiProblem, problemResponse } from "./problem";
import { clientIp, createRateLimiter, type RateLimiter } from "./rate-limit";

// Every public API endpoint is built with publicRoute(), so they all share the same errors,
// headers, rate limit and log line. An endpoint only says what its data is.

export type ApiResult = {
  body: unknown;
  /** Seconds a CDN may keep this response. null = never store it. */
  sharedMaxAge: number | null;
  /** Did our own data cache answer? Only for the log. */
  cache: "hit" | "miss" | "none";
  status?: 200 | 503;
};
type Context<Params> = { params: Promise<Params> };
type Handle<Params> = (request: Request, params: Params, requestId: string) => Promise<ApiResult>;

const ALLOW = "GET, OPTIONS";
// Any website may read this API: it uses no cookies and holds only public data.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Expose-Headers": "ETag, Retry-After, X-Request-Id",
};

const etagOf = (json: string): string => `W/"${createHash("sha256").update(json).digest("base64url").slice(0, 27)}"`;

/** If-None-Match may list several tags. Weak comparison: the W/ prefix doesn't matter. */
export function etagMatches(header: string | null, etag: string): boolean {
  if (!header) return false;
  const bare = (tag: string) => tag.trim().replace(/^W\//, "");
  return header.trim() === "*" || header.split(",").some((tag) => bare(tag) === bare(etag));
}

function successResponse(result: ApiResult, request: Request, requestId: string): Response {
  const json = JSON.stringify(result.body);
  const headers: Record<string, string> = { ...CORS, [REQUEST_ID_HEADER]: requestId };
  if (result.sharedMaxAge === null) {
    headers["Cache-Control"] = "no-store";
  } else {
    headers["Cache-Control"] = `public, s-maxage=${result.sharedMaxAge}, stale-while-revalidate=${result.sharedMaxAge}`;
    headers.ETag = etagOf(json);
    if (etagMatches(request.headers.get("if-none-match"), headers.ETag)) return new Response(null, { status: 304, headers });
  }
  return new Response(json, { status: result.status ?? 200, headers: { ...headers, "Content-Type": "application/json" } });
}

function failureResponse(error: unknown, route: string, requestId: string): Response {
  let problem: ApiProblem;
  if (error instanceof ApiProblem) {
    problem = error;
    if (problem.status === 503) log.error({ event: "api.unavailable", requestId, route, cause: String(problem.cause), err: problem });
  } else {
    problem = new ApiProblem(500, "Something went wrong on our side");
    log.error({ event: "api.unhandled", requestId, route, err: error });
  }
  const response = problemResponse(problem, requestId);
  for (const [name, value] of Object.entries(CORS)) response.headers.set(name, value);
  return response;
}

const sharedLimiter = createRateLimiter();

export function publicRoute<Params>(route: string, handle: Handle<Params>, limiter: RateLimiter = sharedLimiter) {
  const answer = async (request: Request, respond: (requestId: string) => Promise<{ response: Response; cache: ApiResult["cache"] }>): Promise<Response> => {
    // Read the request before the try block: during `next build`, this line is where Next.js
    // stops prerendering, by throwing something only Next.js may catch.
    const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));
    const startedAt = performance.now();
    let response: Response;
    let cache: ApiResult["cache"] = "none";
    try {
      const verdict = limiter(clientIp(request.headers), Date.now());
      if (!verdict.allowed) {
        throw new ApiProblem(429, "Too many requests. Try again after the number of seconds in Retry-After.", { headers: { "Retry-After": String(verdict.retryAfterSeconds) } });
      }
      ({ response, cache } = await respond(requestId));
    } catch (error) {
      response = failureResponse(error, route, requestId);
    }
    log.info({ event: "api.request", requestId, route, method: request.method, status: response.status, cache, duration_ms: Math.round(performance.now() - startedAt) });
    return response;
  };

  const GET = (request: Request, context: Context<Params>) =>
    answer(request, async (requestId) => {
      const result = await handle(request, await context.params, requestId);
      return { response: successResponse(result, request, requestId), cache: result.cache };
    });

  // Browsers ask with OPTIONS first when another site's script sends a header like If-None-Match.
  const OPTIONS = async () =>
    new Response(null, {
      status: 204,
      headers: { ...CORS, Allow: ALLOW, "Access-Control-Allow-Methods": ALLOW, "Access-Control-Allow-Headers": "If-None-Match, X-Request-Id", "Access-Control-Max-Age": "86400" },
    });

  const refuse = (request: Request) =>
    answer(request, async () => {
      throw new ApiProblem(405, "This API is read-only: use GET", { headers: { Allow: ALLOW } });
    });

  return { GET, OPTIONS, POST: refuse, PUT: refuse, PATCH: refuse, DELETE: refuse };
}
