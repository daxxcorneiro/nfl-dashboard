import { execSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";

// Writes to the LOCAL database as the ingest worker would. The local secret key is read from
// the running stack and never printed.
export function adminClient() {
  const status = execSync("npx --no-install supabase status -o env", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const value = (name: string) => status.match(new RegExp(`^${name}="?(.*?)"?\\r?$`, "m"))?.[1];
  const [url, key] = [value("API_URL"), value("SECRET_KEY")];
  if (!url || !key) throw new Error("local Supabase isn't running (npm run db:start)");
  if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname)) throw new Error("e2e tests only write to a local database");
  return createClient(url, key, { auth: { persistSession: false } });
}
