import { Writable } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLogger, log } from "@/lib/log";

// What pino would actually print for these log arguments (serializers and redaction applied).
function printed(args: unknown[]): string {
  let out = "";
  const stream = new Writable({ write: (chunk, _encoding, done) => { out += chunk.toString(); done(); } });
  (createLogger(stream, "debug").warn as (...a: unknown[]) => void)(...args);
  return out;
}

// Next's request APIs and the Supabase call are faked; validation, error mapping and logging
// are the real code.
const RID = "rid-signin-0001";
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-request-id": RID, origin: "http://localhost:3000" }),
}));

const signInWithOtp = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth: { signInWithOtp } }) }));

const { signInWithEmail } = await import("./actions");

function submit(email: string, next?: string) {
  const data = new FormData();
  data.set("email", email);
  if (next) data.set("next", next);
  return signInWithEmail({ status: "idle" }, data);
}

describe("signInWithEmail", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    signInWithOtp.mockReset();
  });

  it("sends the link with our callback and a vetted next", async () => {
    signInWithOtp.mockResolvedValue({ error: null });
    expect(await submit(" fan@example.com ", "/picks")).toEqual({ status: "sent" });
    expect(signInWithOtp).toHaveBeenCalledWith({
      email: "fan@example.com",
      options: { emailRedirectTo: "http://localhost:3000/auth/callback?next=%2Fpicks", shouldCreateUser: true },
    });
  });

  it("rejects an invalid email without calling Supabase", async () => {
    expect(await submit("fan@")).toMatchObject({ status: "error", error: "invalid_email", requestId: RID });
    expect(signInWithOtp).not.toHaveBeenCalled();
  });

  // Diagnostics: logs once with cause and request id, and never the address, even when
  // Supabase's message quotes it.
  it("logs a failed send once, without the email", async () => {
    const warn = vi.spyOn(log, "warn");
    signInWithOtp.mockResolvedValue({
      error: Object.assign(new Error('Email address "fan@example.com" is invalid'), {
        name: "AuthApiError",
        code: "email_address_invalid",
        status: 400,
      }),
    });
    expect(await submit("fan@example.com")).toMatchObject({ status: "error", error: "unavailable", requestId: RID });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toMatchObject({ event: "auth.otp.failed", requestId: RID, cause: "email_address_invalid" });
    expect(printed(warn.mock.calls[0] ?? [])).not.toContain("fan@example.com");
  });

  it("tells a rate-limited user to wait", async () => {
    signInWithOtp.mockResolvedValue({ error: { name: "AuthApiError", code: "over_email_send_rate_limit", status: 429 } });
    expect(await submit("fan@example.com")).toMatchObject({ status: "error", error: "rate_limited" });
  });
});
