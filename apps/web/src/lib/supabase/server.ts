import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { io } from "next/cache";
import { cookies } from "next/headers";
import type { Database } from "./database.types";
import { AUTH_COOKIE_OPTIONS, fetchWithTimeout, REQUEST_TIMEOUT_MS, supabasePublishableKey, supabaseUrl } from "./env";

// A per-request client that acts as the signed-in user: it reads and writes the auth cookies,
// so RLS sees that user's id. Create a new one per request, never share it between requests,
// or one user's session could leak into another's.
export async function createSupabaseServerClient(): Promise<SupabaseClient<Database>> {
  const cookieStore = await cookies();
  // Supabase reads the clock (Date.now) to check token expiry. With Partial Prefetching,
  // cookies() can resolve while Next.js prerenders a prefetch, where reading the clock is an
  // error. io() keeps everything after it out of prerenders (it resolves at once in requests,
  // actions and route handlers).
  await io();
  return createServerClient<Database>(supabaseUrl(), supabasePublishableKey(), {
    cookieOptions: AUTH_COOKIE_OPTIONS,
    global: { fetch: fetchWithTimeout(REQUEST_TIMEOUT_MS) },
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Server Components can't set cookies (only actions and route handlers can). That's
          // safe to ignore here because proxy.ts refreshes the session on every request.
        }
      },
    },
  });
}
