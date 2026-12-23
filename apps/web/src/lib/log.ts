import pino, { type DestinationStream, type Logger } from "pino";

// The app's one logger. It always writes JSON lines to stdout; `npm run dev` pipes them through
// pino-pretty for readable output. (Pretty-printing in-process would need a worker thread,
// which bundlers and Workers runtimes handle badly.) Every call site goes through this file,
// so swapping the logger later (risk R-M1-2) touches one place.
//
// Usage: log.info({ event: "auth.callback.ok", requestId, userId }, "signed in")
// Turn on detail with LOG_LEVEL=debug.

const LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;
type Level = (typeof LEVELS)[number];

export function resolveLevel(raw: string | undefined, nodeEnv: string | undefined): Level {
  const wanted = raw?.trim().toLowerCase();
  if (wanted && (LEVELS as readonly string[]).includes(wanted)) return wanted as Level;
  return nodeEnv === "test" ? "silent" : "info";
}

// Never log credentials or personal data. Paths cover top-level fields and one level of nesting.
// The magic-link/OAuth `code` is a one-time credential, so the field carrying it is named
// auth_code and redacted; plain `code` stays loggable because error codes live there.
const SECRET_KEYS = [
  "email",
  "password",
  "token",
  "access_token",
  "refresh_token",
  "auth_code",
  "cookie",
  "authorization",
  "apikey",
] as const;
export const REDACT_PATHS = SECRET_KEYS.flatMap((key) => [key, `*.${key}`]);

export function createLogger(destination?: DestinationStream, level?: Level): Logger {
  return pino(
    {
      level: level ?? resolveLevel(process.env.LOG_LEVEL, process.env.NODE_ENV),
      base: { app: "web" },
      messageKey: "msg",
      timestamp: () => `,"ts":"${new Date().toISOString()}"`,
      formatters: { level: (label) => ({ level: label }) },
      redact: { paths: REDACT_PATHS, censor: "[redacted]" },
      serializers: { err: pino.stdSerializers.errWithCause },
    },
    destination,
  );
}

export const log = createLogger();
