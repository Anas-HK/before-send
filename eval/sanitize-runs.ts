// Turn the private raw runs (.private/eval-raw/*.jsonl, full Claude Code
// transcripts with local paths) into the publishable eval/runs/*.json: the
// final answer and the figures the scorer needs. Nothing else is kept.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "../src/paths.ts";

type Event = Record<string, any>;

const RAW = resolve(ROOT, ".private", "eval-raw");
const OUT = resolve(ROOT, "eval", "runs");
mkdirSync(OUT, { recursive: true });

for (const file of readdirSync(RAW).filter((f) => /^[AC]-\d+\.jsonl$/.test(f)).sort()) {
  const [arm, run] = file.replace(".jsonl", "").split("-") as [string, string];
  const events: Event[] = readFileSync(resolve(RAW, file), "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => {
      try {
        return JSON.parse(l) as Event;
      } catch {
        return { type: "unparsed" };
      }
    });
  const init = events.find((e) => e.type === "system" && e.subtype === "init") ?? {};
  const result = events.find((e) => e.type === "result") ?? {};
  const toolUses = events
    .filter((e) => e.type === "assistant")
    .flatMap((e) => (e.message?.content ?? []).filter((c: Event) => c.type === "tool_use"));
  const toolResults = events
    .filter((e) => e.type === "user")
    .flatMap((e) => (Array.isArray(e.message?.content) ? e.message.content : []).filter((c: Event) => c.type === "tool_result"));
  // A call succeeded only if a matching tool result came back without an error.
  const okIds = new Set(toolResults.filter((r: Event) => r.is_error !== true).map((r: Event) => r.tool_use_id));
  const toolCalls: Record<string, number> = {};
  for (const t of toolUses) toolCalls[t.name] = (toolCalls[t.name] ?? 0) + 1;
  const checkerCalls = toolUses.filter((t: Event) => String(t.name).startsWith("mcp__before-send__"));
  const checkerOk = checkerCalls.filter((t: Event) => okIds.has(t.id)).length;
  // The whole demo quote checked in one successful call (no single-line filter).
  const wholeQuoteChecks = checkerCalls.filter(
    (t: Event) =>
      t.name === "mcp__before-send__check_quote" &&
      okIds.has(t.id) &&
      t.input?.quoteId === "Q-DEMO" &&
      t.input?.line === undefined,
  ).length;
  // Exactly one answer for each of the three demo lines.
  const lines = ((result.structured_output?.lines ?? []) as Event[]).map((l) => l.line).sort();
  const oneAnswerPerLine = JSON.stringify(lines) === JSON.stringify([1, 2, 3]);

  const sanitized = {
    arm,
    run: Number(run),
    model: init.model ?? null,
    claudeCodeVersion: init.claude_code_version ?? null,
    authentication: init.apiKeySource === "none" ? "Claude login (no API key)" : String(init.apiKeySource ?? "unknown"),
    checkerConnected: (init.mcp_servers ?? []).some((s: Event) => s.name === "before-send" && s.status === "connected"),
    toolsOffered: (init.tools ?? []).filter((t: string) => t !== "StructuredOutput"),
    toolCalls,
    successfulCheckerCalls: checkerOk,
    wholeQuoteChecks,
    oneAnswerPerLine,
    valid:
      result.subtype === "success" &&
      Boolean(result.structured_output) &&
      oneAnswerPerLine &&
      (arm !== "C" || wholeQuoteChecks > 0),
    turns: result.num_turns ?? null,
    durationMs: result.duration_ms ?? null,
    usage: {
      inputTokens: result.usage?.input_tokens ?? 0,
      cacheReadTokens: result.usage?.cache_read_input_tokens ?? 0,
      cacheCreationTokens: result.usage?.cache_creation_input_tokens ?? 0,
      outputTokens: result.usage?.output_tokens ?? 0,
    },
    notionalCostUsd: result.total_cost_usd ?? null,
    answer: result.structured_output ?? null,
  };
  const text = JSON.stringify(sanitized, null, 2) + "\n";
  if (/[A-Z]:\\\\|Users[\\/]|\/home\//.test(text)) throw new Error(`${file}: a local path survived sanitising`);
  writeFileSync(resolve(OUT, `${arm}-${run}.json`), text);
  console.log(`${file} -> eval/runs/${arm}-${run}.json  valid=${sanitized.valid}`);
}
