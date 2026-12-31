import { REQUEST_ID_HEADER } from "@/lib/request-id";

// API errors as RFC 9457 "problem details": every failure has the same JSON shape, so a client
// needs one error handler. Nothing here may carry a stack trace, SQL or the caller's own input.

export type FieldError = { field: string; message: string };

const TITLES = {
  400: "Bad request",
  401: "Unauthorized",
  404: "Not found",
  405: "Method not allowed",
  429: "Too many requests",
  500: "Internal error",
  503: "Service unavailable",
} as const;
export type ProblemStatus = keyof typeof TITLES;

/** Throw this from a handler to answer with a problem response. `cause` is logged, never sent. */
export class ApiProblem extends Error {
  constructor(
    readonly status: ProblemStatus,
    readonly detail: string,
    readonly options: { errors?: FieldError[]; headers?: Record<string, string>; cause?: unknown } = {},
  ) {
    super(detail, { cause: options.cause });
    this.name = "ApiProblem";
  }
}

export function problemResponse(problem: ApiProblem, requestId: string): Response {
  const { status, detail, options } = problem;
  const body = { type: "about:blank", title: TITLES[status], status, detail, requestId, ...(options.errors ? { errors: options.errors } : {}) };
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...options.headers, "Content-Type": "application/problem+json", "Cache-Control": "no-store", [REQUEST_ID_HEADER]: requestId },
  });
}
