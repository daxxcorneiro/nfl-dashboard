import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createLogger, resolveLevel } from "./log";

// Captures each JSON line the logger writes.
function capture() {
  const lines: Record<string, unknown>[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      lines.push(JSON.parse(chunk.toString()));
      done();
    },
  });
  return { lines, logger: createLogger(stream, "debug") };
}

describe("log", () => {
  it("writes structured JSON with ts, level, msg and context", () => {
    const { lines, logger } = capture();
    logger.info({ event: "auth.otp.sent", requestId: "rid-12345678" }, "sent");
    expect(lines[0]).toMatchObject({ level: "info", msg: "sent", event: "auth.otp.sent", requestId: "rid-12345678", app: "web" });
    expect(lines[0]?.ts).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("redacts credentials and personal data at the top level and one level down", () => {
    const { lines, logger } = capture();
    logger.info({
      email: "fan@example.com",
      auth_code: "one-time-code",
      headers: { cookie: "sb-access-token=abc", authorization: "Bearer xyz" },
      session: { access_token: "a", refresh_token: "r" },
    });
    const line = JSON.stringify(lines[0]);
    for (const secret of ["fan@example.com", "one-time-code", "sb-access-token=abc", "Bearer xyz", '"a"', '"r"']) {
      expect(line).not.toContain(secret);
    }
    expect(lines[0]).toMatchObject({ email: "[redacted]", headers: { cookie: "[redacted]" } });
  });

  it("keeps error codes and the error's cause", () => {
    const { lines, logger } = capture();
    const err = new Error("Starting Google sign-in failed", { cause: new Error("network down") });
    logger.warn({ event: "auth.oauth.failed", code: "otp_expired", err });
    expect(lines[0]).toMatchObject({
      code: "otp_expired",
      err: { message: "Starting Google sign-in failed", cause: { message: "network down" } },
    });
  });

  it.each([
    ["debug", "production", "debug"],
    [" WARN ", "production", "warn"],
    ["loud", "production", "info"],
    [undefined, "development", "info"],
    [undefined, "test", "silent"],
  ])("LOG_LEVEL=%j with NODE_ENV=%s gives %s", (raw, nodeEnv, expected) => {
    expect(resolveLevel(raw, nodeEnv)).toBe(expected);
  });
});
