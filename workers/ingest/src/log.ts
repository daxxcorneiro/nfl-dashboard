// The worker's logger: one JSON line per event on stdout (Cloudflare collects console output
// as Workers Logs; locally wrangler prints it). Same shape as the web app's pino lines
// (ts, level, msg, event, …) so both can be searched the same way. A tiny logger instead of
// pino because pino relies on Node streams and worker threads.

type Level = "debug" | "info" | "warn" | "error";
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

// Never log credentials. The worker holds three: the provider key, the Supabase secret key and
// the revalidate secret. Redaction by field name covers top level and one level down.
const SECRET_KEYS = new Set(["authorization", "apikey", "api_key", "token", "secret", "password", "cookie"]);

function redact(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== "object" || depth > 1) return value;
  if (value instanceof Error) return { name: value.name, message: value.message, cause: redact(value.cause, depth + 1) };
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, SECRET_KEYS.has(key.toLowerCase()) ? "[redacted]" : redact(inner, depth + 1)]),
  );
}

export type Logger = Record<Level, (fields: Record<string, unknown>, msg?: string) => void>;

export function createLogger(minLevel: Level = "info", write: (line: string) => void = (line) => console.log(line)): Logger {
  const at = (level: Level) => (fields: Record<string, unknown>, msg?: string) => {
    if (ORDER[level] < ORDER[minLevel]) return;
    write(JSON.stringify({ ts: new Date().toISOString(), level, app: "ingest", ...(msg ? { msg } : {}), ...(redact(fields) as object) }));
  };
  return { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") };
}
