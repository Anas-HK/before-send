import { useCallback, useEffect, useRef, useState } from "react";
import { api, IN_BROWSER, type CustomLine, type LineVerdict, type QuoteCheck, type Timeline as TimelineData, type WhatIf } from "./api.ts";
import { EvidencePane } from "./EvidencePane.tsx";
import { QuoteSheet } from "./QuoteSheet.tsx";
import { Timeline } from "./Timeline.tsx";
import { TryLine } from "./TryLine.tsx";

const QUOTE = "Q-DEMO";

export function App() {
  const [check, setCheck] = useState<QuoteCheck | null>(null);
  const [timeline, setTimeline] = useState<TimelineData | null>(null);
  /** The moment the quote is checked as of; null means the quote's own date. */
  const [asOf, setAsOf] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(1);
  const [whatIf, setWhatIf] = useState<WhatIf | null>(null);
  const [busyLink, setBusyLink] = useState<string | null>(null);
  // A line of your own (shown as line 0 when selected).
  const [customLine, setCustomLine] = useState<CustomLine | null>(null);
  const [custom, setCustom] = useState<LineVerdict | null>(null);
  const [customBusy, setCustomBusy] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);

  // Answers can arrive out of order (a slow check, then a quick one): only the
  // latest request of each kind may update the page.
  const latest = useRef({ check: 0, whatIf: 0, custom: 0 });
  const [resets, setResets] = useState(0);
  const failed = (e: Error) =>
    IN_BROWSER ? `Could not run the checker in this tab: ${e.message}` : `${e.message} Is npm start still running?`;

  const load = useCallback((at: string | null) => {
    setError(null);
    const token = ++latest.current.check;
    api
      .check(QUOTE, at)
      .then((c) => {
        if (token === latest.current.check) setCheck(c);
      })
      .catch((e: Error) => {
        if (token === latest.current.check) setError(failed(e));
      });
  }, []);

  const loadTimeline = useCallback(() => {
    api
      .timeline(QUOTE)
      .then(setTimeline)
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    load(null);
    loadTimeline();
  }, [load, loadTimeline]);

  const select = (n: number) => {
    setSelected(n);
    setWhatIf(null);
  };

  const runCustom = (line: CustomLine, at: string | null) => {
    setCustomBusy(true);
    setCustomError(null);
    const token = ++latest.current.custom;
    api
      .checkLine(QUOTE, line, at)
      .then((v) => {
        if (token === latest.current.custom) setCustom(v);
      })
      .catch((e: Error) => {
        if (token !== latest.current.custom) return;
        setCustom(null);
        setCustomError(e.message);
      })
      .finally(() => {
        if (token === latest.current.custom) setCustomBusy(false);
      });
  };

  const checkCustom = (line: CustomLine) => {
    setCustomLine(line);
    runCustom(line, asOf);
  };

  const pickMoment = (at: string | null) => {
    setAsOf(at);
    latest.current.whatIf++; // a what-if still on its way belongs to the old moment
    setWhatIf(null);
    setBusyLink(null);
    load(at);
    if (customLine) runCustom(customLine, at);
  };

  const remove = (linkId: string) => {
    setBusyLink(linkId);
    const token = ++latest.current.whatIf;
    api
      .whatIf(QUOTE, linkId, asOf)
      .then((w) => {
        if (token === latest.current.whatIf) setWhatIf(w);
      })
      .catch((e: Error) => {
        if (token === latest.current.whatIf) setError(e.message);
      })
      .finally(() => {
        if (token === latest.current.whatIf) setBusyLink(null);
      });
  };

  const reset = () => {
    latest.current.whatIf++;
    latest.current.custom++;
    setWhatIf(null);
    setAsOf(null);
    setCustomLine(null);
    setCustom(null);
    setCustomError(null);
    setResets((n) => n + 1); // a fresh, empty "Try a line" box
    setSelected((n) => (n === 0 ? 1 : n));
    api
      .reset()
      .then(() => {
        load(null);
        loadTimeline();
      })
      .catch((e: Error) => setError(e.message));
  };

  const v =
    selected === 0 && custom ? custom : (check?.verdicts.find((x) => x.n === (selected === 0 ? 1 : selected)) ?? null);

  return (
    <div className="app">
      <header className="masthead">
        <p className="brand">before-send</p>
        <p className="tagline">Every line of a quote, checked against what you already promised the client.</p>
        <button type="button" className="button button--quiet" onClick={reset} data-testid="reset">
          Reset demo
        </button>
      </header>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!check && !error && (
        <p className="loading">
          {IN_BROWSER
            ? "Starting Relate in this tab (WebAssembly) and loading the project graph."
            : "Checking the quote against the project history."}
        </p>
      )}
      {timeline && <Timeline timeline={timeline} asOf={asOf} onPick={pickMoment} />}
      {check && v && (
        <main className="desk">
          <QuoteSheet check={check} selected={selected} onSelect={select} whatIf={whatIf}>
            <TryLine
              key={resets}
              result={custom}
              selected={selected === 0}
              busy={customBusy}
              error={customError}
              onCheck={(line) => {
                checkCustom(line);
                select(0);
              }}
              onSelect={() => select(0)}
            />
          </QuoteSheet>
          <EvidencePane
            v={v}
            whatIf={v.n === 0 ? null : whatIf}
            busyLink={busyLink}
            onRemove={remove}
            onRestore={() => setWhatIf(null)}
          />
        </main>
      )}
      {check && (
        <footer className="foot" data-testid="footer">
          Fictional project: Brightsmile Dental and Northlane Studio. Store {check.storeSha.slice(0, 12)}, engine{" "}
          {check.engineVersion}.{" "}
          {IN_BROWSER
            ? check.shippedStoreSha === check.storeSha
              ? "Running in this tab on Relate compiled to WebAssembly; the graph it loaded has the committed store's hash."
              : "Running in this tab on Relate compiled to WebAssembly. Warning: the loaded graph's hash differs from the committed store's."
            : "Built on Relate, the embedded graph database by Neo4j."}
        </footer>
      )}
    </div>
  );
}
