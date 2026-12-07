// npm start: copy the committed store to a fresh working copy (the committed
// files are never opened for writing), then serve the page, the JSON API and
// MCP on http://127.0.0.1:8787 (PORT overrides).
import { readdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { copyStoreToTemp, openStore, type Store } from "../graph/db.ts";
import { checkQuote } from "../engine/check.ts";
import { COMMITTED_STORE, TMP } from "../paths.ts";
import { createApp, type StoreHolder } from "./app.ts";

const major = Number(process.versions.node.split(".")[0]);
if (major < 22) {
  console.error(`before-send needs Node.js 22 or newer; this is ${process.versions.node}. Install it from https://nodejs.org`);
  process.exit(1);
}

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? "127.0.0.1";

// Remove working copies left by earlier runs. A copy still held by another
// running server cannot be deleted on Windows; that is fine, skip it.
try {
  for (const name of readdirSync(TMP)) {
    if (name.startsWith("demo-")) {
      try {
        rmSync(resolve(TMP, name), { recursive: true, force: true });
      } catch {
        /* in use */
      }
    }
  }
} catch {
  /* no .tmp yet */
}

function fresh(): Store {
  return openStore(copyStoreToTemp(COMMITTED_STORE, "demo"));
}

const holder: StoreHolder = {
  current: fresh(),
  reset() {
    // 1.5.0 cannot close a store; the old copy is released when the process exits.
    holder.current = fresh();
    return holder.current;
  },
};

const app = createApp(holder);
// Express 5 also calls this callback when listening fails; the error handler below reports it.
const server = app.listen(port, host, (err?: Error) => {
  if (err) return;
  const c = checkQuote(holder.current, "Q-DEMO");
  const say = { CHARGE: "CHARGE", NO_CHARGE: "NO CHARGE", ASK: "ASK" } as const;
  console.log(`before-send is running: http://${host}:${port}`);
  console.log(`Quote Q-DEMO: ${c.verdicts.map((v) => `line ${v.n} ${say[v.recommendation]}`).join(", ")}`);
  console.log(`MCP endpoint: http://${host}:${port}/mcp   (Ctrl+C to stop)`);
});
server.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code === "EADDRINUSE") {
    console.error(
      `Port ${port} is already in use (is before-send already running?).\n` +
        `Start on another port: PORT=8788 npm start   (PowerShell: $env:PORT=8788; npm start)`,
    );
  } else {
    console.error(e.message);
  }
  process.exit(1);
});
process.on("SIGINT", () => {
  holder.current.checkpoint();
  process.exit(0);
});
