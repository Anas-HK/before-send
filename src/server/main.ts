// npm start: copy the committed store to a working copy (the committed files
// are never opened for writing), then serve the page, the JSON API and MCP on
// http://127.0.0.1:8787. BEFORE_SEND_PORT and BEFORE_SEND_HOST override the
// address (deliberately not the generic PORT and HOST, which many machines
// already export for other tools).
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { openStore, type Store } from "../graph/db.ts";
import { storeSha } from "../graph/dump.ts";
import { checkQuote } from "../engine/check.ts";
import { COMMITTED_STORE, DATA, TMP } from "../paths.ts";
import { createApp, type StoreHolder } from "./app.ts";

const major = Number(process.versions.node.split(".")[0]);
if (major < 22) {
  console.error(`before-send needs Node.js 22 or newer; this is ${process.versions.node}. Install it from https://nodejs.org`);
  process.exit(1);
}

const port = Number(process.env.BEFORE_SEND_PORT ?? 8787);
const host = process.env.BEFORE_SEND_HOST ?? "127.0.0.1";
const RECORDED_SHA = readFileSync(resolve(DATA, "STORE_SHA"), "utf8").trim();

/** A fresh working copy for this port: .tmp/demo-<port>-xxxx */
function fresh(): Store {
  mkdirSync(TMP, { recursive: true });
  const dir = mkdtempSync(join(TMP, `demo-${port}-`));
  cpSync(COMMITTED_STORE, dir, { recursive: true });
  return openStore(dir);
}

/** Remove working copies an earlier server on this same port left behind. */
function cleanOldCopies(keep: string): void {
  try {
    for (const name of readdirSync(TMP)) {
      const dir = resolve(TMP, name);
      if (name.startsWith(`demo-${port}-`) && dir !== keep) {
        try {
          rmSync(dir, { recursive: true, force: true });
        } catch {
          /* still in use (Windows): leave it */
        }
      }
    }
  } catch {
    /* no .tmp yet */
  }
}

const holder: StoreHolder = {
  current: fresh(),
  reset() {
    // What-ifs always roll back, so the graph is normally unchanged and there
    // is nothing to reset. Only copy again if it really differs: 1.5.0 cannot
    // close a store, so every new copy is held until the process exits.
    if (storeSha(holder.current) === RECORDED_SHA) return holder.current;
    holder.current = fresh();
    return holder.current;
  },
};

const extraHosts = ["127.0.0.1", "localhost", "::1"].includes(host) ? [] : [host];
const app = createApp(holder, { extraHosts });
// Express 5 also calls this callback when listening fails; the error handler below reports it.
const server = app.listen(port, host, (err?: Error) => {
  if (err) return;
  // Only now is this port ours, so only now is it safe to tidy up after it.
  cleanOldCopies(holder.current.dir);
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
        `Start on another port: BEFORE_SEND_PORT=8788 npm start   (PowerShell: $env:BEFORE_SEND_PORT=8788; npm start)`,
    );
  } else {
    console.error(e.message);
  }
  process.exit(1);
});
process.on("SIGINT", () => {
  process.exit(0);
});
