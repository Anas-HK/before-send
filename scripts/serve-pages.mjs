// Serve the browser build (.tmp/pages) the way GitHub Pages does, under the
// repository's path (/before-send/), for the browser-build page tests.
import express from "express";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const port = Number(process.argv[2] ?? 8813);
const dir = join(dirname(fileURLToPath(import.meta.url)), "..", ".tmp", "pages");
const app = express();
app.use("/before-send", express.static(dir));
app.listen(port, "127.0.0.1", () => console.log(`Browser build: http://127.0.0.1:${port}/before-send/`));
