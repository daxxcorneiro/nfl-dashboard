import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// A client with the publishable key only. That key is safe in the browser because
// Row Level Security decides what it can read; it can never write sports data.
// Server-only keys (secret / service_role) must never be used here.

function requireEnv(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(
      `Missing ${name}. Copy apps/web/.env.example to apps/web/.env.local, fill it in, then restart \`npm run dev\`.`,
    );
  }
  return value;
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

let client: SupabaseClient | undefined;

export function getPublicSupabase(): SupabaseClient {
  // NEXT_PUBLIC_ variables must be read with their full literal names so Next.js can inline them.
  client ??= createClient(
    requireEnv("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL),
    requireEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
    { auth: { persistSession: false }, global: { fetch: fetchWithTimeout(REQUEST_TIMEOUT_MS) } },
  );
  return client;
}
