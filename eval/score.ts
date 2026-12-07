// Score the sanitized runs (eval/runs/*.json) offline, with no model and no
// network, into results/agent-comparison.md and .json.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "../src/paths.ts";

type Rec = "CHARGE" | "NO_CHARGE" | "ASK";
interface Line {
  line: number;
  recommendation: Rec;
  cited: string[];
  question: string | null;
  reason: string;
}
interface Run {
  arm: string;
  run: number;
  model: string;
  claudeCodeVersion: string;
  valid: boolean;
  turns: number;
  durationMs: number;
  successfulCheckerCalls: number;
  usage: { inputTokens: number; cacheReadTokens: number; cacheCreationTokens: number; outputTokens: number };
  answer: { lines: Line[] } | null;
}

/** What each demo line should get, and what a correct answer must cite. */
export const EXPECTED: Record<number, { rec: Rec; mustCite: string[]; questionMentions?: string }> = {
  1: { rec: "NO_CHARGE", mustCite: ["M-0712"] },
  2: { rec: "CHARGE", mustCite: ["SA-1-4", "M-1002"] },
  3: { rec: "ASK", mustCite: ["M-0814"], questionMentions: "Q-3" },
};

const ARM_NAME: Record<string, string> = { A: "Files alone", C: "Files plus the checker" };

export function score(runs: Run[]) {
  const arms = [...new Set(runs.map((r) => r.arm))].sort();
  return arms.map((arm) => {
    const rs = runs.filter((r) => r.arm === arm).sort((a, b) => a.run - b.run);
    const valid = rs.filter((r) => r.valid && r.answer);
    const answers = valid.flatMap((r) => r.answer!.lines.filter((l) => EXPECTED[l.line]));
    const n = answers.length;
    const count = (f: (l: Line) => boolean) => answers.filter(f).length;
    const exp = (l: Line) => EXPECTED[l.line]!;
    const perLine = Object.keys(EXPECTED).map(Number).map((line) => {
      const recs = valid.map((r) => r.answer!.lines.find((l) => l.line === line)?.recommendation ?? null);
      return { line, answers: recs, consistent: recs.length > 0 && recs.every((x) => x === recs[0]) };
    });
    const sum = (f: (r: Run) => number) => valid.reduce((s, r) => s + f(r), 0);
    return {
      arm,
      name: ARM_NAME[arm] ?? arm,
      runs: rs.length,
      validRuns: valid.length,
      answers: n,
      correct: count((l) => l.recommendation === exp(l).rec),
      wrongCharges: count((l) => l.recommendation === "CHARGE" && exp(l).rec !== "CHARGE"),
      wronglyFree: count((l) => l.recommendation === "NO_CHARGE" && exp(l).rec !== "NO_CHARGE"),
      unnecessaryAsks: count((l) => l.recommendation === "ASK" && exp(l).rec !== "ASK"),
      citedDecisiveEvidence: count((l) => exp(l).mustCite.every((id) => l.cited.includes(id))),
      askedTheRightQuestion: count(
        (l) => exp(l).rec === "ASK" && l.recommendation === "ASK" && (l.question ?? "").includes(exp(l).questionMentions ?? ""),
      ),
      askLines: count((l) => exp(l).rec === "ASK"),
      linesConsistentAcrossRuns: perLine.filter((p) => p.consistent).length,
      perLine,
      totals: {
        durationSeconds: Math.round(sum((r) => r.durationMs) / 1000),
        turns: sum((r) => r.turns),
        inputTokens: sum((r) => r.usage.inputTokens + r.usage.cacheReadTokens + r.usage.cacheCreationTokens),
        outputTokens: sum((r) => r.usage.outputTokens),
        checkerCalls: sum((r) => r.successfulCheckerCalls),
      },
      model: valid[0]?.model ?? null,
      claudeCodeVersion: valid[0]?.claudeCodeVersion ?? null,
    };
  });
}

export function markdown(scored: ReturnType<typeof score>): string {
  const out: string[] = [];
  out.push("# Agent comparison: quote Q-DEMO");
  out.push("");
  out.push(
    "Claude Code checked the three demo quote lines with the same rules and the same project files in both arms. " +
      "The only difference: arm C could also call the before-send checker over MCP. Three runs per arm, nine answers per arm. " +
      "Scored offline from the published runs in `eval/runs/` by `npm run eval:score`.",
  );
  out.push("");
  const cols = scored.map((s) => `${s.name} (arm ${s.arm})`);
  out.push(`| | ${cols.join(" | ")} |`);
  out.push(`| --- | ${cols.map(() => "---").join(" | ")} |`);
  const row = (label: string, f: (s: (typeof scored)[number]) => string) =>
    out.push(`| ${label} | ${scored.map(f).join(" | ")} |`);
  row("Valid runs", (s) => `${s.validRuns} of ${s.runs}`);
  row("Wrong charges", (s) => `${s.wrongCharges} of ${s.answers}`);
  row("Correct answers", (s) => `${s.correct} of ${s.answers}`);
  row("Wrongly free", (s) => `${s.wronglyFree} of ${s.answers}`);
  row("Unnecessary ASK", (s) => `${s.unnecessaryAsks} of ${s.answers}`);
  row("Cited the deciding evidence", (s) => `${s.citedDecisiveEvidence} of ${s.answers}`);
  row("Asked the right question (line 3)", (s) => `${s.askedTheRightQuestion} of ${s.askLines}`);
  row("Lines answered the same in every run", (s) => `${s.linesConsistentAcrossRuns} of 3`);
  row("Time, all runs", (s) => `${s.totals.durationSeconds} s`);
  row("Turns, all runs", (s) => `${s.totals.turns}`);
  row("Input tokens, all runs", (s) => `${s.totals.inputTokens.toLocaleString("en-US")}`);
  row("Output tokens, all runs", (s) => `${s.totals.outputTokens.toLocaleString("en-US")}`);
  row("Checker calls", (s) => `${s.totals.checkerCalls}`);
  out.push("");
  out.push(`Model: ${scored[0]?.model ?? "?"}; Claude Code ${scored[0]?.claudeCodeVersion ?? "?"}.`);
  out.push("");
  out.push("## Answers per line");
  out.push("");
  out.push(`| Line | Expected | ${scored.map((s) => `Arm ${s.arm}, runs 1-3`).join(" | ")} |`);
  out.push(`| --- | --- | ${scored.map(() => "---").join(" | ")} |`);
  for (const line of [1, 2, 3]) {
    out.push(
      `| ${line} | ${EXPECTED[line]!.rec} | ${scored
        .map((s) => s.perLine.find((p) => p.line === line)!.answers.join(", "))
        .join(" | ")} |`,
    );
  }
  out.push("");
  return out.join("\n");
}

if (process.argv[1]?.endsWith("score.ts")) {
  const dir = resolve(ROOT, "eval", "runs");
  const runs: Run[] = readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(resolve(dir, f), "utf8")) as Run);
  const scored = score(runs);
  mkdirSync(resolve(ROOT, "results"), { recursive: true });
  writeFileSync(resolve(ROOT, "results", "agent-comparison.json"), JSON.stringify(scored, null, 2) + "\n");
  writeFileSync(resolve(ROOT, "results", "agent-comparison.md"), markdown(scored));
  console.log(markdown(scored));
}
