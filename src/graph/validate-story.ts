// Checks that the hand-written story is internally consistent before it is
// seeded: chronology, ids, who said what, quotes that appear exactly once,
// names never used before the date they came into use, and no tell-tale
// words that would make the data read as made up for a demo.
import { aliasCovers } from "../engine/text.ts";
import type { FactsIn, MessageIn } from "./seed.ts";

const META_WORDS = /\b(fixture|demo|tests?|beat|synthetic|lorem|ipsum|placeholder|todo)\b/i;

/** messageCount: the size the demo story must have (checked for data/story only). */
export function validateStory(
  messages: MessageIn[],
  facts: FactsIn,
  opts: { messageCount?: [number, number] } = {},
): string[] {
  const problems: string[] = [];
  const parties = new Map(facts.parties.map((p) => [p.id, p]));

  const [min, max] = opts.messageCount ?? [0, Infinity];
  if (messages.length < min || messages.length > max) {
    problems.push(`The story has ${messages.length} messages; it must have ${min}-${max}.`);
  }

  const ids = new Set<string>();
  for (const m of messages) {
    if (ids.has(m.id)) problems.push(`Duplicate message id ${m.id}`);
    ids.add(m.id);
    const p = parties.get(m.from);
    if (!p) {
      problems.push(`${m.id} is from unknown party ${m.from}`);
      continue;
    }
    if (m.status === "CLIENT" && p.side !== "client") problems.push(`${m.id} is CLIENT but ${p.name} is agency-side`);
    if (m.status !== "CLIENT" && p.side !== "agency") problems.push(`${m.id} is ${m.status} but ${p.name} is client-side`);
    if (META_WORDS.test(m.text)) problems.push(`${m.id} contains a meta word: ${META_WORDS.exec(m.text)![0]}`);
    if (/[–—‘’“”]/.test(m.text)) problems.push(`${m.id} contains curly quotes or long dashes`);
  }

  for (let i = 1; i < messages.length; i++) {
    if (messages[i]!.at < messages[i - 1]!.at) {
      problems.push(`${messages[i]!.id} is dated before ${messages[i - 1]!.id}; keep messages.jsonl in time order`);
    }
  }

  const byId = new Map(messages.map((m) => [m.id, m]));
  for (const m of messages) {
    if (!m.sentVersionOf) continue;
    const draft = byId.get(m.sentVersionOf);
    if (!draft) problems.push(`${m.id} is the sent version of unknown draft ${m.sentVersionOf}`);
    else if (draft.at >= m.at) problems.push(`Draft ${draft.id} must come before its sent version ${m.id}`);
  }

  // Every quoted sentence appears exactly once, in its own source.
  const quoted = [
    ...facts.commitments.filter((c) => c.source).map((c) => ({ id: c.id, quote: c.quote, source: c.source! })),
    ...(facts.approvals ?? []).map((a) => ({ id: a.id, quote: a.quote, source: a.source })),
  ];
  for (const q of quoted) {
    const hits = messages.filter((m) => m.text.includes(q.quote)).map((m) => m.id);
    if (hits.length !== 1 || hits[0] !== q.source) {
      problems.push(`The quote of ${q.id} must appear exactly once, in ${q.source}; found in [${hits.join(", ")}]`);
    }
  }
  for (const c of facts.commitments.filter((k) => k.sourceClause)) {
    const hits = messages.filter((m) => m.text.includes(c.quote)).map((m) => m.id);
    if (hits.length) problems.push(`The clause quote of ${c.id} also appears in messages [${hits.join(", ")}]`);
  }

  // Facts that confer authority must come from the party that can give it.
  const party = (id: string) => parties.get(byId.get(id)?.from ?? "");
  const isClientMessage = (id: string) => byId.get(id)?.status === "CLIENT" && party(id)?.side === "client";
  const isAgencySent = (id: string) => byId.get(id)?.status === "SENT" && party(id)?.side === "agency";
  for (const a of facts.approvals ?? []) {
    if (!isClientMessage(a.source)) {
      problems.push(`Price approval ${a.id} must come from the client's own message; ${a.source} does not`);
    }
    if (!a.work || !a.quote.toLowerCase().includes(a.work.toLowerCase())) {
      problems.push(`Price approval ${a.id} must name the work it approves in the client's own words (its work must appear in its quote)`);
    }
  }
  for (const d of facts.documents ?? []) {
    if (!isAgencySent(d.sentIn)) problems.push(`Agreement ${d.id} must be sent in a SENT agency message; ${d.sentIn} is not`);
    if (d.acceptedIn && !isClientMessage(d.acceptedIn)) {
      problems.push(`Agreement ${d.id} must be accepted in the client's own message; ${d.acceptedIn} is not`);
    }
    if (d.acceptedIn && (byId.get(d.acceptedIn)?.at ?? "") < (byId.get(d.sentIn)?.at ?? "")) {
      problems.push(`Agreement ${d.id} is accepted before it was sent`);
    }
  }
  for (const c of facts.conditions ?? []) {
    if (c.by !== "client" && c.by !== "agency") problems.push(`Condition ${c.id} must say who can settle it (by: client or agency)`);
    for (const settledIn of [c.satisfiedBy, c.failedBy]) {
      if (!settledIn) continue;
      const ok = c.by === "client" ? isClientMessage(settledIn) : isAgencySent(settledIn);
      if (!ok) problems.push(`Condition ${c.id} can only be settled by a real message from the ${c.by}; ${settledIn} is not`);
    }
  }
  for (const k of facts.commitments) {
    if (k.conditions.length && !k.conditionText) {
      problems.push(`Commitment ${k.id} has a condition but no conditionText (the words that state it)`);
    }
    if (k.conditionText && !k.quote.includes(k.conditionText)) {
      problems.push(`Commitment ${k.id}: its quote must include the words that state its condition`);
    }
  }

  // A name is never used before the date it came into use.
  for (const a of facts.aliases) {
    for (const m of messages) {
      if (m.at < a.validFrom && aliasCovers(a.text, m.text)) {
        problems.push(`${m.id} (${m.at}) uses the name "${a.text}" before it came into use on ${a.validFrom}`);
      }
    }
    const src = byId.get(a.source);
    if (src && src.at > a.validFrom) problems.push(`Alias ${a.id} is valid before its source message ${a.source}`);
  }

  // Every quote line resolves through a name, by the same rule the checker uses.
  for (const q of facts.quotes) {
    for (const l of q.lines) {
      const names = facts.aliases.filter((a) => a.validFrom <= q.at && aliasCovers(a.text, l.text));
      const items = new Set(names.map((a) => a.deliverable));
      if (items.size !== 1) {
        problems.push(`${l.id} "${l.text}" matches ${items.size} deliverables by name; expected exactly 1`);
      }
    }
  }

  return problems;
}
