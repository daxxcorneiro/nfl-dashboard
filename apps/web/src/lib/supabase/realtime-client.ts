import { RealtimeClient } from "@supabase/supabase-js";
import { supabasePublishableKey, supabaseUrl } from "./env";

// The browser's only Supabase connection: live changes to public tables. Just the Realtime part,
// not createClient(), which would also ship the auth, storage and query code (about 50 KB) that
// the browser never uses here. It's always anonymous: the session lives in HttpOnly cookies that
// page scripts can't read. Load it with import() so it arrives after the page is usable.

let client: RealtimeClient | undefined;

export function getRealtimeClient(): RealtimeClient {
  const apikey = supabasePublishableKey();
  client ??= new RealtimeClient(new URL("/realtime/v1", supabaseUrl()).href.replace(/^http/, "ws"), {
    params: { apikey },
    accessToken: async () => apikey, // what createClient() sends when nobody is signed in
  });
  return client;
}
