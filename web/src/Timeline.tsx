// "Replay the project": the quote checked as of each moment a fact took effect.
// Dots sit at their real dates; the bands under them show each line's answer
// from one moment to the next. Picking a dot re-checks the whole page as of
// that moment; the past is drawn solid and the future faint.
import type { Timeline as TimelineData, TimelineEvent } from "./api.ts";
import { SAY, date, shortDate } from "./words.ts";

interface Props {
  timeline: TimelineData;
  /** The selected moment, or null for the quote's own date. */
  asOf: string | null;
  onPick: (at: string | null) => void;
}

const DAY = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Smallest gap between two dots, in percent of the track. */
const MIN_GAP = 1.7;

/** Percent along the track for a date, and each moment's dot position (nudged apart so dots never overlap). */
function scale(t: TimelineData) {
  const from = Date.parse(t.start.asOf) - 4 * DAY;
  const to = Date.parse(t.quoteAt) + 2 * DAY;
  const at = (iso: string) => ((Date.parse(iso) - from) / (to - from)) * 100;
  const dots: number[] = [];
  for (const e of t.events) dots.push(dots.length > 0 ? Math.max(at(e.at), dots[dots.length - 1]! + MIN_GAP) : at(e.at));
  return { at, dots };
}

function monthTicks(t: TimelineData, at: (iso: string) => number) {
  const ticks: { label: string; x: number }[] = [];
  const first = new Date(Date.parse(t.start.asOf) - 4 * DAY);
  let d = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));
  while (d.getTime() < Date.parse(t.quoteAt)) {
    ticks.push({ label: MONTHS[d.getUTCMonth()]!, x: at(d.toISOString()) });
    d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  }
  return ticks;
}

/** "Line 1: ASK to NO CHARGE", "Line 3: new question", ... */
function changeWords(e: TimelineEvent, before: TimelineEvent["verdicts"]): string[] {
  return e.changes.map((c) => {
    if (c.from !== c.to) return `Line ${c.n}: ${SAY[c.from]} to ${SAY[c.to]}`;
    const prior = before.find((v) => v.n === c.n)?.question;
    const now = e.verdicts.find((v) => v.n === c.n)?.question;
    return prior !== now ? `Line ${c.n}: new question` : `Line ${c.n}: new evidence, same answer`;
  });
}

/** Stable test ids: one per day, with a suffix if two moments share a day. */
function testIds(events: TimelineEvent[]): string[] {
  const seen = new Map<string, number>();
  return events.map((e) => {
    const day = e.at.slice(0, 10);
    const count = (seen.get(day) ?? 0) + 1;
    seen.set(day, count);
    return count === 1 ? `moment-${day}` : `moment-${day}-${count}`;
  });
}

export function Timeline({ timeline: t, asOf, onPick }: Props) {
  const { at, dots } = scale(t);
  const n = t.events.length;
  const end = at(t.quoteAt);
  // Index of the selected moment; n means the quote's own date.
  const selected = asOf === null ? n : Math.max(0, t.events.findIndex((e) => e.at === asOf));
  const cursor = selected === n ? end : dots[selected]!;
  const stateAfter = (k: number) => (k < 0 ? t.start.verdicts : t.events[k]!.verdicts);
  const pick = (k: number) => onPick(k >= n ? null : t.events[Math.max(0, k)]!.at);
  const event = selected < n ? t.events[selected]! : null;
  const ids = testIds(t.events);

  return (
    <section className="timeline" data-testid="timeline" aria-label="Replay the project">
      <div className="timeline__head">
        <h2 className="timeline__title">Replay the project</h2>
        <p className="timeline__hint">Pick a moment to check the quote with only what had been said by then.</p>
        <div className="timeline__nav">
          <button type="button" className="button button--quiet" disabled={selected <= 0} onClick={() => pick(selected - 1)}>
            <span aria-hidden="true">‹ </span>Earlier
          </button>
          <button type="button" className="button button--quiet" disabled={selected >= n} onClick={() => pick(selected + 1)}>
            Later<span aria-hidden="true"> ›</span>
          </button>
          <button type="button" className="button" disabled={selected >= n} onClick={() => onPick(null)} data-testid="as-of-quote-date">
            Quote date, {shortDate(t.quoteAt)}
          </button>
        </div>
      </div>

      <div className="timeline__body">
        <div className="timeline__labels" aria-hidden="true">
          {t.start.verdicts.map(({ n: line }) => (
            <span key={line} className="band__n">
              Line {line}
            </span>
          ))}
        </div>
        <div className="timeline__plot">
        <div className="timeline__months" aria-hidden="true">
          {monthTicks(t, at).map((m) => (
            <span key={m.label} className="timeline__month" style={{ left: `${m.x}%` }}>
              {m.label}
            </span>
          ))}
        </div>

        <div className="timeline__dots">
          {t.events.map((e, k) => {
            const label = `${date(e.at)}: ${e.facts.map((f) => f.label).join("; ")}`;
            const moved = e.changes.some((c) => c.from !== c.to);
            return (
              <button
                key={e.at}
                type="button"
                className={["dot", moved && "dot--moved", k === selected && "dot--selected", k > selected && "dot--later"]
                  .filter(Boolean)
                  .join(" ")}
                style={{ left: `${dots[k]}%` }}
                aria-label={label}
                aria-pressed={k === selected}
                title={label}
                onClick={() => onPick(e.at)}
                data-testid={ids[k]}
              />
            );
          })}
          <span className="timeline__end" style={{ left: `${end}%` }} aria-hidden="true" />
        </div>

        {t.start.verdicts.map(({ n: line }) => (
          <div key={line} className="band" aria-hidden="true" data-testid={`band-${line}`}>
            {[-1, ...t.events.keys()].map((k) => {
              const left = k < 0 ? 0 : dots[k]!;
              const right = k + 1 < n ? dots[k + 1]! : end;
              const rec = stateAfter(k).find((v) => v.n === line)!.recommendation;
              return (
                <span
                  key={k}
                  className={`band__seg band__seg--${rec}${k > selected ? " band__seg--later" : ""}`}
                  style={{ left: `${left}%`, width: `${Math.max(0, right - left)}%` }}
                />
              );
            })}
          </div>
        ))}
        <span className="timeline__cursor" style={{ left: `${cursor}%` }} aria-hidden="true" />
        </div>
      </div>

      <p className="timeline__legend" aria-hidden="true">
        <span className="swatch swatch--ASK" /> ASK <span className="swatch swatch--NO_CHARGE" /> NO CHARGE{" "}
        <span className="swatch swatch--CHARGE" /> CHARGE <span className="legend__dot legend__dot--moved" /> a fact that
        changed an answer <span className="legend__dot" /> a fact about an item on the quote
      </p>

      <p className="timeline__fact" data-testid="moment-fact" aria-live="polite">
        {event ? (
          <>
            <strong>{date(event.at)}.</strong> {event.facts.map((f) => `${f.label} (${f.source})`).join("; ")}.{" "}
            <span className="timeline__changes">
              {changeWords(event, stateAfter(selected - 1)).join(". ") || "No answer changes yet."}
            </span>
          </>
        ) : (
          <>
            <strong>{date(t.quoteAt)}, the quote's date.</strong> Every fact up to this day counts.
          </>
        )}
      </p>
    </section>
  );
}
