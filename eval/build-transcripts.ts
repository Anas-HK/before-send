// Render the story as the plain files an agent without the checker reads:
// one markdown file per month of messages, the agreement, and the quote.
// Every fact the graph holds is stated in these files. Deterministic output,
// committed under eval/transcripts.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { readSource } from "../src/graph/seed.ts";
import { ROOT } from "../src/paths.ts";

const { messages, facts } = readSource(resolve(ROOT, "data", "story"));
const out = resolve(ROOT, "eval", "transcripts");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const party = new Map(facts.parties.map((p) => [p.id, p]));
const months = new Map<string, string[]>();
for (const m of messages) {
  const p = party.get(m.from)!;
  const when = `${m.at.slice(0, 10)} ${m.at.slice(11, 16)} UTC`;
  const status =
    m.status === "DRAFT"
      ? "DRAFT (never sent)"
      : m.status === "INTERNAL"
        ? "INTERNAL NOTE (not sent to the client)"
        : m.status === "SENT"
          ? "SENT to the client"
          : "from the client";
  const block = [`### ${m.id} | ${when} | ${m.channel} | ${status}`, `From: ${p.name} (${p.org}, ${p.side})`, "", m.text, ""];
  const key = m.at.slice(0, 7);
  months.set(key, [...(months.get(key) ?? []), ...block]);
}
for (const [month, lines] of months) {
  writeFileSync(resolve(out, `messages-${month}.md`), [`# Messages, ${month}`, "", ...lines].join("\n"));
}

for (const d of facts.documents ?? []) {
  const lines = [
    `# ${d.title} (${d.id})`,
    "",
    `Sent to the client in message ${d.sentIn}.` + (d.acceptedIn ? ` Signed by the client in message ${d.acceptedIn}.` : " Not signed."),
    "",
    ...d.clauses.flatMap((c) => [`## ${c.label} (${c.id})`, "", c.text, ""]),
  ];
  writeFileSync(resolve(out, `agreement-${d.id}.md`), lines.join("\n"));
}

const KIND: Record<string, string> = {
  design_tweak: "design tweak",
  new_feature: "new feature",
  backend: "backend work",
  revision: "revision",
};
for (const q of facts.quotes) {
  const lines = [
    `# Draft quote ${q.id}: ${q.title}`,
    "",
    `Quote date: ${q.at.slice(0, 10)}. Not sent yet.`,
    "",
    ...q.lines.flatMap((l) => [
      `${l.n}. ${l.text}`,
      `   Kind of change: ${KIND[l.changeKind] ?? l.changeKind}. Estimate: ${l.hours} hours.` +
        ((l.touches ?? []).includes("write_external") ? " Writes changes to an outside system (Google)." : ""),
    ]),
    "",
  ];
  writeFileSync(resolve(out, `quote-${q.id}.md`), lines.join("\n"));
}
console.log(`Wrote ${months.size} month files, the agreement and the quote to eval/transcripts`);
