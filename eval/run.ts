// The agent comparison. Two arms, identical except for one thing:
//   A "files alone":            the transcripts, the agreement, the quote and the rules.
//   C "files plus the checker": the same, plus the before-send MCP tools.
// Each run starts in a fresh temp folder outside the repository, with
// Claude Code isolated from any personal settings (--restricted
// --strict-mcp-config). Raw output goes to .private/eval-raw/ (gitignored)
// and is reviewed before anything is published; sanitize-runs.ts then
// writes the publishable eval/runs/*.json.
//
//   npx tsx eval/run.ts [--runs 3] [--arms A,C] [--model claude-sonnet-5-5] [--allow-api-key]
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { cpSync, createWriteStream, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { ROOT } from "../src/paths.ts";

const { values } = parseArgs({
  options: {
    runs: { type: "string", default: "3" },
    start: { type: "string", default: "1" },
    arms: { type: "string", default: "A,C" },
    model: { type: "string", default: "claude-sonnet-5-5" },
    port: { type: "string", default: "8799" },
    "timeout-min": { type: "string", default: "10" },
    "allow-api-key": { type: "boolean", default: false },
  },
});

if (process.env.ANTHROPIC_API_KEY && !values["allow-api-key"]) {
  console.error(
    "ANTHROPIC_API_KEY is set, so these runs would be billed to that key. Unset it to use a Claude login, " +
      "or pass --allow-api-key to run on the key deliberately.",
  );
  process.exit(2);
}

const RAW = resolve(ROOT, ".private", "eval-raw");
mkdirSync(RAW, { recursive: true });
const prompt = readFileSync(resolve(ROOT, "eval", "prompt.md"), "utf8").trim();
const schema = readFileSync(resolve(ROOT, "eval", "answer.schema.json"), "utf8");
const port = Number(values.port);
const timeoutMs = Number(values["timeout-min"]) * 60_000;

function killTree(p: ChildProcess) {
  if (!p.pid) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(p.pid), "/T", "/F"]);
  else p.kill("SIGKILL");
}

async function startServer(): Promise<ChildProcess> {
  const server = spawn(process.execPath, ["--import", "tsx", "src/server/main.ts"], {
    cwd: ROOT,
    env: { ...process.env, BEFORE_SEND_PORT: String(port) },
    stdio: "ignore",
  });
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (r.ok) return server;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  killTree(server);
  throw new Error(`The checker did not start on port ${port}.`);
}

function workFolder(arm: string, n: number): { dir: string; mcpConfig: string } {
  const parent = mkdtempSync(join(tmpdir(), `bs-eval-${arm}${n}-`));
  const dir = join(parent, "project");
  mkdirSync(dir);
  cpSync(resolve(ROOT, "eval", "transcripts"), dir, { recursive: true });
  cpSync(resolve(ROOT, "eval", "rules.md"), join(dir, "rules.md"));
  const mcpConfig = join(parent, "mcp.json");
  writeFileSync(
    mcpConfig,
    JSON.stringify({ mcpServers: { "before-send": { type: "http", url: `http://127.0.0.1:${port}/mcp` } } }),
  );
  return { dir, mcpConfig };
}

function runOnce(arm: string, n: number): Promise<{ file: string; code: number | null; timedOut: boolean }> {
  const { dir, mcpConfig } = workFolder(arm, n);
  const args = [
    "-p", prompt,
    "--output-format", "stream-json", "--verbose",
    "--model", values.model!,
    "--tools", "Read,Glob,Grep",
    "--permission-mode", "dontAsk", "--permission-prompts", "none",
    "--no-session-persistence",
    "--restricted", "--strict-mcp-config",
    "--json-schema", schema,
    ...(arm === "C" ? ["--mcp-config", mcpConfig, "--allowedTools", "mcp__before-send"] : []),
  ];
  const file = join(RAW, `${arm}-${n}.jsonl`);
  const out = createWriteStream(file);
  return new Promise((done) => {
    const p = spawn("claude", args, { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
    p.stdout.pipe(out);
    p.stderr.on("data", (d) => out.write(JSON.stringify({ type: "stderr", text: String(d) }) + "\n"));
    let timedOut = false;
    const t = setTimeout(() => {
      timedOut = true;
      killTree(p);
    }, timeoutMs);
    p.on("close", (code) => {
      clearTimeout(t);
      out.end(() => done({ file, code, timedOut }));
    });
  });
}

const arms = values.arms!.split(",").map((a) => a.trim());
const runs = Number(values.runs);
let server: ChildProcess | null = null;
try {
  if (arms.includes("C")) server = await startServer();
  for (let n = Number(values.start); n <= runs; n++) {
    for (const arm of arms) {
      const started = Date.now();
      const r = await runOnce(arm, n);
      console.log(
        `arm ${arm} run ${n}: exit ${r.code}${r.timedOut ? " (timed out)" : ""}, ${Math.round((Date.now() - started) / 1000)} s -> ${r.file}`,
      );
    }
  }
} finally {
  if (server) killTree(server);
}
console.log("Raw runs are in .private/eval-raw (not committed). Review them, then: npx tsx eval/sanitize-runs.ts");
