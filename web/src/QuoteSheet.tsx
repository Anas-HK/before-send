import type { ReactNode } from "react";
import type { QuoteCheck, Verdict, WhatIf } from "./api.ts";
import { SAY, date, kind, reason, stakes, stampClass } from "./words.ts";

interface Props {
  check: QuoteCheck;
  selected: number;
  onSelect: (line: number) => void;
  whatIf: WhatIf | null;
  /** Shown under the quote's lines: the box for trying a line of your own. */
  children?: ReactNode;
}

function Stamp({ rec, extra = "" }: { rec: Verdict["recommendation"]; extra?: string }) {
  return <span className={`${stampClass(rec)} ${extra}`}>{SAY[rec]}</span>;
}

export function QuoteSheet({ check, selected, onSelect, whatIf, children }: Props) {
  return (
    <section className="sheet" aria-label={`Draft quote ${check.quoteId}`}>
      <header className="sheet__head">
        <p className="sheet__kicker">
          Draft quote {check.quoteId}, dated {date(check.quoteAt)}, not sent yet
        </p>
        <h1 className="sheet__title">{check.title}</h1>
        <p className={`sheet__meta ${check.asOf === check.quoteAt ? "" : "sheet__meta--past"}`} data-testid="as-of">
          {check.asOf === check.quoteAt
            ? `Checked as of ${date(check.asOf)}, with everything said up to that day.`
            : `Checked as of ${date(check.asOf)}, with only what had been said by then.`}
        </p>
        <p className="sheet__stakes" data-testid="stakes">
          {stakes(check.verdicts.map((v, i) => whatIf?.without.verdicts[i] ?? v))}
        </p>
      </header>
      <ol className="lines">
        {check.verdicts.map((v, i) => {
          const without = whatIf?.without.verdicts[i];
          const changed = without && without.recommendation !== v.recommendation;
          const shown = without ?? v;
          return (
            <li key={v.lineId} className={`line ${selected === v.n ? "line--selected" : ""}`}>
              <button
                type="button"
                className="line__button"
                aria-pressed={selected === v.n}
                onClick={() => onSelect(v.n)}
                data-testid={`line-${v.n}`}
              >
                <span className="line__n" aria-hidden="true">
                  {v.n}
                </span>
                <span className="line__body">
                  <span className="line__text">{v.text}</span>
                  <span className="line__meta">
                    {kind(v.changeKind)}, {v.hours} hours
                  </span>
                  {shown.recommendation === "ASK" ? (
                    <span className="sticky">{shown.question}</span>
                  ) : (
                    <span className="line__reason">{reason(shown)}</span>
                  )}
                </span>
                <span className="line__marks" data-testid={`verdict-${v.n}`}>
                  {changed ? (
                    <>
                      <span className="visually-hidden">
                        With every link: {SAY[v.recommendation]}. Without the removed link:{" "}
                      </span>
                      <span aria-hidden="true">
                        <Stamp rec={v.recommendation} extra="stamp--void" />
                      </span>
                      <Stamp rec={without.recommendation} extra="stamp--pressed" />
                    </>
                  ) : (
                    <Stamp rec={shown.recommendation} />
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {children}
    </section>
  );
}
