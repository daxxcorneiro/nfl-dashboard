// Next.js tags errors thrown by server code with a `digest`: a short hash that also appears next
// to the error in the server log. Anything else thrown (strings, plain objects) has none.
export function digestOf(error: unknown): string | null {
  return error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;
}
