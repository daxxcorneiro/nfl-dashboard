// Runs a command with SUPABASE_URL and SUPABASE_SECRET_KEY taken from the local Supabase stack
// (`supabase status -o env`), without printing them. Works the same on Windows, macOS and Linux.
//   node scripts/with-local-supabase.mjs vitest run test/integration
import { execSync, spawnSync } from "node:child_process";

let status;
try {
  status = execSync("npx --no-install supabase status -o env", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
} catch {
  console.error("Local Supabase isn't running. Start it with: npm run db:start");
  process.exit(1);
}

const values = Object.fromEntries(
  status
    .split(/\r?\n/)
    .map((line) => line.match(/^([A-Z_]+)="?(.*?)"?$/))
    .filter(Boolean)
    .map((match) => [match[1], match[2]]),
);
if (!values.API_URL || !values.SECRET_KEY) {
  console.error("supabase status didn't report API_URL and SECRET_KEY");
  process.exit(1);
}

const [command, ...args] = process.argv.slice(2);
const result = spawnSync(`npx --no-install ${command} ${args.join(" ")}`, {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, SUPABASE_URL: values.API_URL, SUPABASE_SECRET_KEY: values.SECRET_KEY },
});
process.exit(result.status ?? 1);
