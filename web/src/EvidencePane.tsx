import { useEffect, useRef } from "react";
import type { LineVerdict, Verdict, WhatIf } from "./api.ts";
import { EvidenceGraph } from "./EvidenceGraph.tsx";
import { ApprovalLetter, Letter, MisfitLetter } from "./Letter.tsx";
import { SAY, date, stampClass, whyOutranked } from "./words.ts";

interface Props {
  v: LineVerdict;
  whatIf: WhatIf | null;
  busyLink: string | null;
  onRemove: (linkId: string) => void;
  onRestore: () => void;
}

function matchSentence(v: Verdict): string {
  const r = v.resolution;
  if (r.kind === "one") {
    const names = r.via.map((x) => `"${x.aliasText}"`);
    return `The line uses ${names.length > 1 ? `the names ${names.join(" and ")}` : `the name ${names[0]}`}, which the project history links to ${r.deliverableName}.`;
  }
  if (r.kind === "unlinked") return `The line uses the name "${r.phrase}", but nothing links that name to a deliverable.`;
  if (r.kind === "several")
    return `The line holds more than one piece of work (${r.tasks.map((t) => `"${t.text}"`).join(" and ")}), and they are not all about one item.`;
  if (r.kind === "ambiguous") return `The line could mean ${r.candidates.map((c) => c.deliverableName).join(" or ")}.`;
  return "No name in the project history matches this line.";
}

export function EvidencePane({ v, whatIf, busyLink, onRemove, onRestore }: Props) {
  const lineIndex = v.n;
  const without = whatIf?.without.verdicts.find((x) => x.n === lineIndex) ?? null;
  const explanation = whatIf ? whatIf.explanations[whatIf.before.verdicts.findIndex((x) => x.n === lineIndex)] : null;
  // During a what-if, everything above the link list describes the line as it
  // stands WITHOUT the link; the list itself stays the real answer's links.
  const shown: Verdict = without ?? v;
  const result = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (whatIf) result.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [whatIf]);

  return (
    <section className="pane" aria-label={v.n === 0 ? "Evidence for your line" : `Evidence for line ${v.n}`} data-testid="evidence">
      <header className="pane__head">
        <h2 className="pane__title">
          {v.n === 0 ? "Your line" : `Line ${v.n}`}: {v.text}
        </h2>
        <p className="pane__match">{matchSentence(shown)}</p>
        {whatIf && (
          <p className="pane__whatif" data-testid="what-if-banner">
            Shown without the link: {whatIf.link.label}. Nothing is saved.
          </p>
        )}
      </header>

      {shown.committed.supporting.length > 0 && (
        <div className="pane__block">
          <h3>{shown.recommendation === "CHARGE" ? "What the client accepted" : "What decides it"}</h3>
          {shown.committed.supporting.map((e) => (
            <Letter key={e.commitmentId} e={e} tone={shown.recommendation} />
          ))}
          <ApprovalLetter v={shown} />
        </div>
      )}

      {shown.committed.conflicting.length > 0 && (
        <div className="pane__block">
          <h3>What it conflicts with</h3>
          {shown.committed.conflicting.map((e) => (
            <Letter key={e.commitmentId} e={e} tone="ASK" />
          ))}
        </div>
      )}

      {shown.question && shown.recommendation === "ASK" && (
        <div className="pane__block">
          <h3>Ask before sending</h3>
          <p className="sticky sticky--large">{shown.question}</p>
          {shown.authorised.misfit && (
            <div className="pane__compare">
              <h4 className="stands__title">The client's approval, for comparison</h4>
              <MisfitLetter v={shown} />
            </div>
          )}
          {!whatIf && v.whereItStands && (
            <div className="stands" data-testid="where-it-stands">
              <h4 className="stands__title">Where it stands</h4>
              <p className="stands__summary">{v.whereItStands.summary}</p>
              <ol className="stands__list">
                {v.whereItStands.messages.map((m) => (
                  <li key={m.id} className={`stands__msg stands__msg--${m.side}`}>
                    <span className="stands__from">
                      <span className="letter__id">{m.id}</span> {m.speaker}, {date(m.at)}
                    </span>
                    <span className="stands__text">{m.text}</span>
                  </li>
                ))}
              </ol>
              <p className="stands__how">The replies that followed {v.whereItStands.after}, through the graph's reply links.</p>
            </div>
          )}
        </div>
      )}

      {shown.committed.overridden.length > 0 && (
        <div className="pane__block pane__block--quiet">
          <h3>Outranked</h3>
          {shown.committed.overridden.map((e) => (
            <Letter key={e.commitmentId} e={e} tone="muted" note={whyOutranked(e)} />
          ))}
        </div>
      )}

      {v.graph && (
        <div className="pane__block">
          <h3>How the line reaches its evidence</h3>
          <EvidenceGraph graph={v.graph} verdict={shown} removedLinkId={whatIf?.link.id ?? null} />
        </div>
      )}

      {v.n === 0 && (
        <p className="pane__hint pane__block">What-if works on the quote's own lines; pick line 1, 2 or 3 to try it.</p>
      )}

      {v.n !== 0 && v.decisiveLinks.length > 0 && (
        <div className="pane__block">
          <h3>What if a link were missing?</h3>
          <p className="pane__hint">
            Remove one link and the whole quote is checked again. Nothing is saved: the change is rolled back at once.
          </p>
          <ul className="links">
            {v.decisiveLinks.map((l) => {
              const active = whatIf?.link.id === l.id;
              return (
                <li key={l.id} className={`link ${active ? "link--active" : ""}`}>
                  <span className="link__label">{l.label}</span>
                  {active ? (
                    <button type="button" className="button button--quiet" onClick={onRestore}>
                      Restore
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="button"
                      disabled={busyLink !== null}
                      aria-label={`Remove the link: ${l.label}`}
                      onClick={() => onRemove(l.id)}
                      data-testid={`remove-${l.id}`}
                    >
                      {busyLink === l.id ? "Checking" : "Remove"}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {whatIf && without && (
            <div className="whatif" role="status" data-testid="what-if-result" ref={result}>
              <p className="whatif__answer">
                Without that link this line is <span className={stampClass(without.recommendation)}>{SAY[without.recommendation]}</span>
              </p>
              <p className="whatif__why">{explanation}</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
