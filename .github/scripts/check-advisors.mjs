// Runs Supabase's security advisors (the Splinter linter) on the local database and fails on
// any WARN or ERROR finding, with one narrow exception, shown as a CI warning:
// "extension_versions_outdated" for extensions that ship inside Supabase's Docker image. Those
// versions come from the image, not from our migrations, and hosted Supabase upgrades them
// itself, so failing every PR on them would teach us to ignore red builds.
// Usage: node .github/scripts/check-advisors.mjs
import { execSync } from "node:child_process";

const SUPABASE_MANAGED_EXTENSIONS = new Set(["supabase_vault", "pg_graphql", "pgsodium", "pg_net", "pg_cron", "pgjwt", "pg_stat_statements"]);

let output;
try {
  // A fixed command string (no user input), run through the shell so npx resolves on Windows too.
  output = execSync("npx supabase db advisors --type security --level warn", {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
} catch (error) {
  console.error("::error::supabase db advisors did not run", error);
  process.exit(1);
}

// With zero findings the CLI prints "No issues found" to stderr and nothing to stdout
// (seen on CI's fresh database, 2026-12-23), so empty stdout means a clean result.
const json = output.trim() === "" ? '{"results":[]}' : output.match(/\{"results"[\s\S]*\}/)?.[0];
if (!json) {
  console.error("::error::Could not read the advisors' JSON output:\n" + output);
  process.exit(1);
}

const { results } = JSON.parse(json);
// Exact match on the extension's name, and never above WARN: an ERROR always fails the build.
const isAllowed = (r) =>
  r.name === "extension_versions_outdated" && r.level === "WARN" && SUPABASE_MANAGED_EXTENSIONS.has(r.metadata?.extension_name);

const allowed = results.filter(isAllowed);
const blocking = results.filter((r) => !isAllowed(r));
for (const r of allowed) console.log(`::warning::${r.name}: ${r.detail}`);
for (const r of blocking) console.log(`::error::${r.level} ${r.name}: ${r.detail} (${r.remediation})`);

if (blocking.length > 0) process.exit(1);
console.log(`Security advisors OK (${allowed.length} image-managed warning${allowed.length === 1 ? "" : "s"} allowed)`);
