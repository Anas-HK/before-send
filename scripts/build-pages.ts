// npm run build:pages: the browser build, published to GitHub Pages by CI.
// The page runs the engine in the tab on Relate compiled to WebAssembly and
// loads the committed store from store.json, which carries the committed
// store hash so the page can show that the graph it loaded is the same.
// Output: .tmp/pages (never committed).
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { openStore } from "../src/graph/db.ts";
import { storeSha } from "../src/graph/dump.ts";
import { exportSnapshot } from "../src/graph/snapshot.ts";
import { COMMITTED_STORE, ROOT, TMP } from "../src/paths.ts";

const store = openStore(COMMITTED_STORE, { readOnly: true });
const pub = resolve(TMP, "pages-public");
rmSync(pub, { recursive: true, force: true });
mkdirSync(resolve(pub, "licenses"), { recursive: true });
writeFileSync(resolve(pub, "store.json"), JSON.stringify({ storeSha: storeSha(store), ...exportSnapshot(store) }));
// The SIL Open Font License travels with the font files it covers.
for (const [pkg, name] of [
  ["atkinson-hyperlegible", "Atkinson-Hyperlegible-OFL.txt"],
  ["source-serif-4", "Source-Serif-4-OFL.txt"],
] as const) {
  copyFileSync(resolve(ROOT, "node_modules", "@fontsource", pkg, "LICENSE"), resolve(pub, "licenses", name));
}

const vite = resolve(ROOT, "node_modules", "vite", "bin", "vite.js");
const r = spawnSync(process.execPath, [vite, "build", "--config", "web/vite.config.ts", "--mode", "pages"], {
  cwd: ROOT,
  stdio: "inherit",
});
if (r.status === 0) console.log(`Browser build written to ${resolve(TMP, "pages")}`);
process.exit(r.status ?? 1);
