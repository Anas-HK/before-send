import { defineConfig } from "vitest/config";

// Core tests only. Page tests (e2e/) run under Playwright; optional features
// have their own suite (npm run test:optional).
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts", "spike/**/*.test.ts"],
    exclude: ["test/optional/**", "node_modules/**"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
