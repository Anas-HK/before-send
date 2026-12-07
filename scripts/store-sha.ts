// Print the canonical dump hash of a store, opened read-only.
// First: refuse an unsupported machine before Relate's native library loads.
import "../src/preflight.ts";
import { parseArgs } from "node:util";
import { isAbsolute, resolve } from "node:path";
import { openStore } from "../src/graph/db.ts";
import { storeSha } from "../src/graph/dump.ts";
import { COMMITTED_STORE, ROOT } from "../src/paths.ts";

const { values } = parseArgs({ options: { store: { type: "string" } } });
const dir = values.store ? (isAbsolute(values.store) ? values.store : resolve(ROOT, values.store)) : COMMITTED_STORE;
console.log(storeSha(openStore(dir, { readOnly: true })));
