import { defineConfig } from "@playwright/test";

// The page tests start their own server on a separate port, with its own
// working copy of the committed store. One worker: the server is shared.
const PORT = 8811;

export default defineConfig({
  testDir: "e2e",
  testIgnore: process.env.OPTIONAL ? [] : ["**/optional/**"],
  workers: 1,
  timeout: 30_000,
  use: { baseURL: `http://127.0.0.1:${PORT}`, viewport: { width: 1440, height: 900 } },
  webServer: {
    command: "node --import tsx src/server/main.ts",
    env: { BEFORE_SEND_PORT: String(PORT) },
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
