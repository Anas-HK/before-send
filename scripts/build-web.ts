// npm run build:web: build the page into web/dist (committed, so a judge's
// npm start never builds anything) and record the hash of its sources.
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "../src/paths.ts";
import { webSourceHash } from "./web-source-hash.ts";

const vite = resolve(ROOT, "node_modules", "vite", "bin", "vite.js");
const r = spawnSync(process.execPath, [vite, "build", "--config", "web/vite.config.ts"], { cwd: ROOT, stdio: "inherit" });
if (r.status !== 0) process.exit(r.status ?? 1);
writeFileSync(resolve(ROOT, "web", "dist", "source-hash.txt"), `${webSourceHash()}\n`);

// The SIL Open Font License travels with the font files it covers.
const licences = resolve(ROOT, "web", "dist", "licenses");
mkdirSync(licences, { recursive: true });
const FONTS: [string, string][] = [
  ["atkinson-hyperlegible", "Atkinson-Hyperlegible-OFL.txt"],
  ["source-serif-4", "Source-Serif-4-OFL.txt"],
];
for (const [pkg, name] of FONTS) {
  copyFileSync(resolve(ROOT, "node_modules", "@fontsource", pkg, "LICENSE"), resolve(licences, name));
}
console.log("Recorded web/dist/source-hash.txt and copied the font licences to web/dist/licenses");
