import { z } from "zod";
import { ApiProblem, type FieldError } from "./problem";

// Everything in a URL is text from a stranger. These helpers turn it into typed values or a 400
// that names each bad field (and never repeats the value that was sent).

/** A whole number written in plain digits. (z.coerce would also accept "", " 5" and "1e1".) */
export const wholeNumber = (min: number, max: number) => {
  const message = `must be a whole number from ${min} to ${max}`;
  return z
    .string()
    .regex(/^\d{1,15}$/, message)
    .transform(Number)
    .pipe(z.number().min(min, message).max(max, message));
};

function badRequest(errors: FieldError[]): ApiProblem {
  return new ApiProblem(400, `Invalid: ${errors.map((error) => error.field).join(", ")}`, { errors });
}

export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw badRequest(
    result.error.issues.flatMap((issue) =>
      issue.code === "unrecognized_keys"
        ? issue.keys.map((key) => ({ field: key.slice(0, 40), message: "is not a parameter of this endpoint" }))
        : [{ field: issue.path.join(".") || "body", message: issue.message }],
    ),
  );
}

export function parseQuery<S extends z.ZodType>(schema: S, params: URLSearchParams): z.output<S> {
  const repeated = [...new Set(params.keys())].filter((key) => params.getAll(key).length > 1);
  if (repeated.length > 0) throw badRequest(repeated.map((key) => ({ field: key.slice(0, 40), message: "may appear only once" })));
  return parseInput(schema, Object.fromEntries(params));
}
