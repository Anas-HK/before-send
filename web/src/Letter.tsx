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
