import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import { fetchWithTimeout, REQUEST_TIMEOUT_MS, supabasePublishableKey, supabaseUrl } from "./env";

// A cookie-less client with the publishable key, for public sports data in cached server code
// ("use cache" can't read cookies). RLS decides what it can read; it can never write sports data.
// Server-only keys (secret / service_role) must never be used here.

let client: SupabaseClient<Database> | undefined;

export function getPublicSupabase(): SupabaseClient<Database> {
  client ??= createClient<Database>(supabaseUrl(), supabasePublishableKey(), {
    auth: { persistSession: false },
    global: { fetch: fetchWithTimeout(REQUEST_TIMEOUT_MS) },
  });
  return client;
}
