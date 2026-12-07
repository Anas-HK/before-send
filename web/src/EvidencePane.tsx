import type { LineVerdict, WhatIf } from "./api.ts";
import { EvidenceGraph } from "./EvidenceGraph.tsx";
import { ApprovalLetter, Letter } from "./Letter.tsx";
import { SAY, stampClass, whyOutranked } from "./words.ts";

interface Props {
  v: LineVerdict;
  whatIf: WhatIf | null;
  busyLink: string | null;
  onRemove: (linkId: string) => void;
  onRestore: () => void;
}

function matchSentence(v: LineVerdict): string {
  const r = v.resolution;
  if (r.kind === "one") {
    const names = r.via.map((x) => `"${x.aliasText}"`);
    return `The line uses ${names.length > 1 ? `the names ${names.join(" and ")}` : `the name ${names[0]}`}, which the project history links to ${r.deliverableName}.`;
  }
  if (r.kind === "unlinked") return `The line uses the name "${r.phrase}", but nothing links that name to a deliverable.`;
  if (r.kind === "ambiguous") return `The line could mean ${r.candidates.map((c) => c.deliverableName).join(" or ")}.`;
  return "No name in the project history matches this line.";
}

export function EvidencePane({ v, whatIf, busyLink, onRemove, onRestore }: Props) {
  const lineIndex = v.n;
  const without = whatIf?.without.verdicts.find((x) => x.n === lineIndex) ?? null;
  const explanation = whatIf ? whatIf.explanations[whatIf.before.verdicts.findIndex((x) => x.n === lineIndex)] : null;

  return (
    <section className="pane" aria-label={`Evidence for line ${v.n}`} data-testid="evidence">
      <header className="pane__head">
        <h2 className="pane__title">
          Line {v.n}: {v.text}
        </h2>
        <p className="pane__match">{matchSentence(v)}</p>
      </header>

      {v.committed.supporting.length > 0 && (
        <div className="pane__block">
          <h3>{v.recommendation === "CHARGE" ? "What the client accepted" : "What decides it"}</h3>
          {v.committed.supporting.map((e) => (
            <Letter key={e.commitmentId} e={e} tone={v.recommendation} />
          ))}
          <ApprovalLetter v={v} />
        </div>
      )}

      {v.committed.conflicting.length > 0 && (
        <div className="pane__block">
          <h3>What it conflicts with</h3>
          {v.committed.conflicting.map((e) => (
            <Letter key={e.commitmentId} e={e} tone="ASK" />
          ))}
        </div>
      )}

      {v.question && v.recommendation === "ASK" && (
        <div className="pane__block">
          <h3>Ask before sending</h3>
          <p className="sticky sticky--large">{v.question}</p>
        </div>
      )}

      {v.committed.overridden.length > 0 && (
        <div className="pane__block pane__block--quiet">
          <h3>Outranked</h3>
          {v.committed.overridden.map((e) => (
            <Letter key={e.commitmentId} e={e} tone="muted" note={whyOutranked(e)} />
          ))}
        </div>
      )}

      {v.graph && (
        <div className="pane__block">
          <h3>How the line reaches its evidence</h3>
          <EvidenceGraph graph={v.graph} verdict={v} removedLinkId={whatIf?.link.id ?? null} />
        </div>
      )}

      {v.decisiveLinks.length > 0 && (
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
            <div className="whatif" role="status" data-testid="what-if-result">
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
