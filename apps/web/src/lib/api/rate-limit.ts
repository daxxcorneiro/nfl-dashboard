// A fixed-window limit per IP, in this server's memory. Good enough for one server; on
// Cloudflare each instance would count alone, so launch (M7) adds a Cloudflare rate-limit rule.

const WINDOW_MS = 60_000;
export const LIMIT_PER_WINDOW = 60;
const MAX_TRACKED_IPS = 10_000; // so a flood of made-up addresses can't fill the memory

export type RateLimiter = (ip: string, now: number) => { allowed: true } | { allowed: false; retryAfterSeconds: number };

export function createRateLimiter(limit = LIMIT_PER_WINDOW, maxTracked = MAX_TRACKED_IPS): RateLimiter {
  const windows = new Map<string, { startedAt: number; count: number }>();
  return (ip, now) => {
    const current = windows.get(ip);
    if (!current || now - current.startedAt >= WINDOW_MS) {
      windows.delete(ip); // re-inserting moves it to the end: the Map stays ordered oldest first
      if (windows.size >= maxTracked) windows.delete(windows.keys().next().value!);
      windows.set(ip, { startedAt: now, count: 1 });
      return { allowed: true };
    }
    current.count += 1;
    if (current.count <= limit) return { allowed: true };
    return { allowed: false, retryAfterSeconds: Math.ceil((current.startedAt + WINDOW_MS - now) / 1000) };
  };
}

/** The caller's address. A caller can fake this header until Cloudflare sets its own (M7). */
export const clientIp = (headers: Headers): string => headers.get("x-forwarded-for")?.split(",")[0]?.trim().slice(0, 64) || "unknown";
