// A judge on macOS or Linux installs from a lockfile made on Windows. Every
// native package must have its platform builds recorded in the lockfile, or
// `npm ci` installs nothing for that platform and the first start fails.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const lock = JSON.parse(
  readFileSync(fileURLToPath(new URL("../package-lock.json", import.meta.url)), "utf8"),
) as { packages: Record<string, unknown> };
const entries = Object.keys(lock.packages);

const PLATFORMS = ["darwin-arm64", "darwin-x64", "linux-x64", "win32-x64"];
const NATIVE = [
  (p: string) => `node_modules/@relate/relate-${p}`,
  (p: string) => `node_modules/@koromix/koffi-${p}`,
  (p: string) => `node_modules/@esbuild/${p}`,
];

describe("lockfile carries native builds for judges' platforms", () => {
  for (const platform of PLATFORMS) {
    for (const name of NATIVE) {
      const entry = name(platform);
      it(entry, () => {
        expect(entries).toContain(entry);
      });
    }
  }
});
