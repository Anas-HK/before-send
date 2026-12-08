// "Try a line of your own": any line text, checked against the same graph and
// rules as the quote's own lines, as of the moment the page is checked at.
// The examples cover each kind of answer.
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { CustomLine, LineVerdict } from "./api.ts";
import { SAY, kind, reason, stampClass } from "./words.ts";

const EXAMPLES: CustomLine[] = [
  { text: "Spacing fixes on the Design v4 screens", changeKind: "design_tweak", touchesOutside: false },
  { text: "Let staff edit the Google listing hours", changeKind: "new_feature", touchesOutside: true },
  { text: "WhatsApp template wording", changeKind: "design_tweak", touchesOutside: false },
  { text: "Online booking page", changeKind: "new_feature", touchesOutside: false },
];

const KINDS = ["design_tweak", "new_feature", "backend", "revision"];

interface Props {
  result: LineVerdict | null;
  selected: boolean;
  busy: boolean;
  error: string | null;
  onCheck: (line: CustomLine) => void;
  onSelect: () => void;
}

export function TryLine({ result, selected, busy, error, onCheck, onSelect }: Props) {
  const [line, setLine] = useState<CustomLine>({ text: "", changeKind: "design_tweak", touchesOutside: false });
  // The quote is pinned and scrolls inside itself on most screens: bring a new answer into view.
  const answer = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (result) answer.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [result]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onCheck(line);
  };
  const example = (x: CustomLine) => {
    setLine(x);
    onCheck(x);
  };

  return (
    <section className="try" aria-label="Try a line of your own">
      <h2 className="try__title">Try a line of your own</h2>
      <p className="try__hint">
        Checked against the same project history and rules, as if it were on this quote. The kind of change is part of
        the check: a promise covers only the kinds of change it names.
      </p>
      <form className="try__form" onSubmit={submit}>
        <input
          className="try__text"
          type="text"
          value={line.text}
          maxLength={200}
          placeholder="For example: Spacing fixes on the Design v4 screens"
          aria-label="Line text"
          onChange={(e) => setLine({ ...line, text: e.target.value })}
          data-testid="try-text"
        />
        <div className="try__row">
          <select
            className="try__kind"
            value={line.changeKind}
            aria-label="Kind of change"
            onChange={(e) => setLine({ ...line, changeKind: e.target.value })}
            data-testid="try-kind"
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {kind(k)}
              </option>
            ))}
          </select>
          <label className="try__touch">
            <input
              type="checkbox"
              checked={line.touchesOutside}
              onChange={(e) => setLine({ ...line, touchesOutside: e.target.checked })}
              data-testid="try-touches"
            />{" "}
            writes to an outside system
          </label>
          <button type="submit" className="button" disabled={busy || !line.text.trim()} data-testid="try-check">
            {busy ? "Checking" : "Check"}
          </button>
        </div>
      </form>
      <p className="try__examples">
        Examples:{" "}
        {EXAMPLES.map((x) => (
          <button key={x.text} type="button" className="try__example" onClick={() => example(x)}>
            {x.text}
          </button>
        ))}
      </p>
      {error && (
        <p className="try__error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <button
          type="button"
          className={`line__button try__result ${selected ? "try__result--selected" : ""}`}
          aria-pressed={selected}
          onClick={onSelect}
          ref={answer}
          data-testid="try-result"
        >
          <span className="line__n" aria-hidden="true">
            +
          </span>
          <span className="line__body">
            <span className="line__text">{result.text}</span>
            <span className="line__meta" data-testid="try-checked-as">
              your line, checked as {kind(result.changeKind)} (as you chose)
            </span>
            {result.recommendation === "ASK" ? (
              <span className="sticky">{result.question}</span>
            ) : (
              <span className="line__reason">{reason(result)}</span>
            )}
          </span>
          <span className="line__marks">
            <span className={stampClass(result.recommendation)} data-testid="verdict-try">
              {SAY[result.recommendation]}
            </span>
          </span>
        </button>
      )}
    </section>
  );
}
