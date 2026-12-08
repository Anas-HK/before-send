// A quoted message or agreement clause, shown exactly as written, with the
// sentence that decides the line highlighted.
import type { Ev, Verdict } from "./api.ts";
import { provenance } from "./words.ts";

interface Props {
  e: Ev;
  tone: Verdict["recommendation"] | "muted";
  note?: string;
}

export function Letter({ e, tone, note }: Props) {
  const { text, quoteStart, quoteEnd } = e.source;
  return (
    <figure className={`letter letter--${tone}`}>
      <figcaption className="letter__from">
        <span className="letter__id">{e.source.messageId}</span> {provenance(e)}
      </figcaption>
      <blockquote className="letter__text">
        {text.slice(0, quoteStart)}
        <mark>{text.slice(quoteStart, quoteEnd)}</mark>
        {text.slice(quoteEnd)}
      </blockquote>
      {note ? <p className="letter__note">{note}</p> : null}
    </figure>
  );
}

export function ApprovalLetter({ v }: { v: Verdict }) {
  const a = v.authorised.approval;
  if (!a) return null;
  const quote = a.quote ?? "";
  return (
    <figure className="letter letter--CHARGE">
      <figcaption className="letter__from">
        <span className="letter__id">{a.messageId}</span> {a.speaker}, price approved on{" "}
        {new Date(a.at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}
      </figcaption>
      <blockquote className="letter__text">
        <mark>{quote}</mark>
      </blockquote>
    </figure>
  );
}

const money = (p: { currency: string; amount: number }) =>
  p.currency ? `${p.currency} ${p.amount}` : `${p.amount} (no currency given)`;

/** An approval for the same item that does not fit the line: shown so the reader can compare, never used to charge. */
export function MisfitLetter({ v }: { v: Verdict }) {
  const m = v.authorised.misfit;
  if (!m) return null;
  const a = m.approval;
  return (
    <figure className="letter letter--ASK" data-testid="approval-misfit">
      <figcaption className="letter__from">
        <span className="letter__id">{a.messageId}</span> {a.speaker}, price approved on{" "}
        {new Date(a.at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}
      </figcaption>
      <blockquote className="letter__text">
        <mark>{a.quote}</mark>
      </blockquote>
      <p className="letter__note">
        {m.kind === "used"
          ? `This approval already covers line ${m.usedBy} of this quote; one approval pays once.`
          : m.kind === "price" && m.stated
            ? `This line says ${money(m.stated)}; the client approved ${a.currency} ${a.amount}.`
            : m.kind === "prices" && m.prices
              ? `This line states more than one price (${m.prices.map(money).join(", ")}); the client approved ${a.currency} ${a.amount}.`
              : m.kind === "recurring" && m.terms
                ? `This line charges it "${m.terms}"; the client approved ${a.currency} ${a.amount}, with no such terms.`
                : `This approval is for "${a.work}", not for this line's work.`}
      </p>
    </figure>
  );
}
