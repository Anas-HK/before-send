import { defineConfig } from "@playwright/test";

// The browser build (npm run build:pages), served as GitHub Pages serves it:
// static files under the repository's path, and no server API at all.
const PORT = 8813;

export default defineConfig({
  testDir: "e2e-pages",
  workers: 1,
  timeout: 60_000,
  use: { baseURL: `http://127.0.0.1:${PORT}/before-send/`, viewport: { width: 1440, height: 900 } },
  webServer: {
    command: `node scripts/serve-pages.mjs ${PORT}`,
    url: `http://127.0.0.1:${PORT}/before-send/`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
