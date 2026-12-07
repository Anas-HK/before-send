// npm run build:web: build the page into web/dist (committed, so a judge's
// npm start never builds anything) and record the hash of its sources.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "../src/paths.ts";
import { webSourceHash } from "./web-source-hash.ts";

const vite = resolve(ROOT, "node_modules", "vite", "bin", "vite.js");
const r = spawnSync(process.execPath, [vite, "build", "--config", "web/vite.config.ts"], { cwd: ROOT, stdio: "inherit" });
if (r.status !== 0) process.exit(r.status ?? 1);
writeFileSync(resolve(ROOT, "web", "dist", "source-hash.txt"), `${webSourceHash()}\n`);
console.log("Recorded web/dist/source-hash.txt");
