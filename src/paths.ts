// Every path is resolved from this file's location, never from process.cwd(),
// so `npm --prefix before-send start` works from the parent folder.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DATA = resolve(ROOT, "data");
export const COMMITTED_STORE = resolve(DATA, "store");
export const TMP = resolve(ROOT, ".tmp");

export const ENGINE_VERSION: string = (
  JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")) as { version: string }
).version;
