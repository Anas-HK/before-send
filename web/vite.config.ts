import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig(({ mode }) => {
  // `--mode pages` is the browser build published to GitHub Pages: the same
  // page and engine, with the engine running in the tab on Relate compiled to
  // WebAssembly (@relate/relate-wasm) instead of calling the Node.js server.
  const pages = mode === "pages";
  return {
    root,
    base: pages ? "./" : "/",
    plugins: [react()],
    define: { "import.meta.env.VITE_IN_BROWSER": JSON.stringify(pages ? "1" : "0") },
    resolve: pages
      ? {
          alias: [
            { find: /^@relate\/relate$/, replacement: at("src/static/relate-shim.ts") },
            { find: /^node:crypto$/, replacement: at("src/static/crypto-shim.ts") },
            { find: /^(\.\.\/)+paths\.ts$/, replacement: at("src/static/paths-shim.ts") },
          ],
        }
      : {},
    publicDir: pages ? at("../.tmp/pages-public") : false,
    build: {
      outDir: pages ? at("../.tmp/pages") : "dist",
      emptyOutDir: true,
      chunkSizeWarningLimit: pages ? 9000 : 1200,
    },
    server: { proxy: { "/api": "http://127.0.0.1:8787", "/mcp": "http://127.0.0.1:8787" } },
  };
});
