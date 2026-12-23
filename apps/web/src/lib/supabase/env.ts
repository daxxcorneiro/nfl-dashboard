// The two public Supabase settings, read in one place. Both are safe in the browser:
// the URL is public and the publishable key can only do what Row Level Security allows.

export function requireEnv(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(
      `Missing ${name}. Copy apps/web/.env.example to apps/web/.env.local, fill it in, then restart \`npm run dev\`.`,
    );
  }
  return value;
}

// NEXT_PUBLIC_ variables must be read with their full literal names so Next.js can inline them.
export function supabaseUrl(): string {
  return requireEnv("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);
}

export function supabasePublishableKey(): string {
  return requireEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
}

// A slow or unreachable Supabase must fail the render (or build) quickly instead of holding it open.
export const REQUEST_TIMEOUT_MS = 10_000;

export function fetchWithTimeout(timeoutMs: number): typeof fetch {
  return (input, init) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    return fetch(input, { ...init, signal });
  };
}

// Auth cookies: HttpOnly so page scripts can never read the session (@supabase/ssr defaults to
// httpOnly: false because it supports browser-side auth, which this app doesn't use).
// Secure everywhere except plain-http localhost development.
export const AUTH_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
} as const;
