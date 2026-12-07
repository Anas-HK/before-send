// The hash of everything the built page is made from. build-web writes it
// next to the build; a test fails if web/dist is older than its sources.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { ROOT } from "../src/paths.ts";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

export function webSourceHash(): string {
  const web = resolve(ROOT, "web");
  const inputs = [
    ...files(join(web, "src")),
    join(web, "index.html"),
    join(web, "vite.config.ts"),
    resolve(ROOT, "src", "engine", "types.ts"),
  ].sort();
  const h = createHash("sha256");
  for (const f of inputs) {
    h.update(relative(ROOT, f).replace(/\\/g, "/"));
    h.update("\0");
    h.update(readFileSync(f, "utf8").replace(/\r\n/g, "\n"));
    h.update("\0");
  }
  return h.digest("hex");
}
