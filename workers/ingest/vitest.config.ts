import { defineConfig } from "vitest/config";

// Unit tests run in Node with fake fetch and a fake clock. Tests that need the local Supabase
// stack live in test/integration and skip themselves when it isn't reachable.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    environment: "node",
  },
});
