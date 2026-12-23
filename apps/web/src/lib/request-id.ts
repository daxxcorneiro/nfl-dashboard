import { headers } from "next/headers";

// One id per request: proxy.ts sets it, server code reads it, logs carry it, and error pages
// show it, so a user's "it broke, id 3f2a…" leads straight to the log lines.
export const REQUEST_ID_HEADER = "x-request-id";

// A client may send its own id (e.g. a retry keeping the same id). Accept only a short, plain
// token so nobody can inject log lines or huge values through the header.
const VALID_REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;

export function resolveRequestId(incoming: string | null | undefined, makeId: () => string = () => crypto.randomUUID()): string {
  return incoming && VALID_REQUEST_ID.test(incoming) ? incoming : makeId();
}

// For server components, server actions and route handlers. Falls back to a fresh id if the
// proxy didn't run (it skips static files), so callers always get a usable value.
export async function getRequestId(): Promise<string> {
  return resolveRequestId((await headers()).get(REQUEST_ID_HEADER));
}
