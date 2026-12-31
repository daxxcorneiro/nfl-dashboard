import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Ajv2020 } from "ajv/dist/2020";
import addFormats from "ajv-formats";
import { parse } from "yaml";

// The contract test's judge: is this response exactly what docs/api/openapi.yaml promises?
// Stricter than the spec on purpose: a field the spec doesn't mention fails, so nothing
// undocumented (or internal, like provider_id) can slip into the API (API9, API10).

type Json = Record<string, unknown>;
type Media = { schema: Json };
type SpecResponse = { $ref?: string; content?: Record<string, Media> };
type Spec = { paths: Record<string, { get: { responses: Record<string, SpecResponse> } }>; components: { responses: Record<string, SpecResponse> } };

function forbidExtraFields(node: unknown): void {
  if (typeof node !== "object" || node === null) return;
  if (!Array.isArray(node) && "properties" in node && (node as Json).type === "object") (node as Json).additionalProperties = false;
  Object.values(node).forEach(forbidExtraFields);
}

// Vitest and Playwright both run from apps/web. (import.meta.url would only work in Vitest.)
const spec = parse(readFileSync(resolve("../../docs/api/openapi.yaml"), "utf8")) as Spec;
forbidExtraFields(spec);
// strictSchema off: the document around the schemas has OpenAPI's own keywords (paths, info…).
const ajv = new Ajv2020({ allErrors: true, strictSchema: false });
addFormats.default(ajv);
ajv.addSchema({ $id: "spec", ...spec });

export type Received = { status: number; contentType: string | null; body: string };

/** Everything wrong with a response, or [] when it matches the spec. */
export function contractProblems(path: string, { status, contentType, body }: Received): string[] {
  let documented = spec.paths[path]?.get.responses[status];
  if (documented?.$ref) documented = spec.components.responses[documented.$ref.split("/").at(-1)!];
  if (!documented) return [`${path} doesn't document status ${status}`];
  if (!documented.content) return body === "" ? [] : [`status ${status} must have no body`];
  const media = documented.content[contentType ?? ""];
  if (!media) return [`${path} ${status} doesn't document content type ${contentType}`];
  const pointer = media.schema.$ref as string;
  const validate = ajv.compile({ $ref: `spec${pointer}` });
  return validate(JSON.parse(body)) ? [] : (validate.errors ?? []).map((e) => `${e.instancePath} ${e.message} ${JSON.stringify(e.params)}`);
}
