import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

// End-to-end tests: a real browser against the production build (`next start`) and the local
// Supabase stack, with sign-in emails read from Mailpit.
// Run: npm run build, then npm run e2e (Supabase must be running: npm run db:start).
// Port 3000 is required: Supabase's redirect allow-list (supabase/config.toml) names it.

// A throwaway secret for this run, shared by the server and the tests (test processes inherit it).
process.env.E2E_REVALIDATE_SECRET ??= randomBytes(32).toString("hex");

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false, // the tests share one Mailpit inbox and Supabase's per-IP auth limits
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0, // a flaky auth test is a bug to fix, not to retry
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npx --no-install next start -p 3000",
    url: "http://localhost:3000",
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    env: { REVALIDATE_SECRET: process.env.E2E_REVALIDATE_SECRET },
    stdout: "pipe", // server logs show in the report when a test fails
  },
});
