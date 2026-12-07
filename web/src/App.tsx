import { useCallback, useEffect, useState } from "react";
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

  const load = useCallback((at: string | null) => {
    setError(null);
    api
      .check(QUOTE, at)
      .then(setCheck)
      .catch((e: Error) => setError(`${e.message} Is npm start still running?`));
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
    api
      .checkLine(QUOTE, line, at)
      .then(setCustom)
      .catch((e: Error) => {
        setCustom(null);
        setCustomError(e.message);
      })
      .finally(() => setCustomBusy(false));
  };

  const checkCustom = (line: CustomLine) => {
    setCustomLine(line);
    runCustom(line, asOf);
  };

  const pickMoment = (at: string | null) => {
    setAsOf(at);
    setWhatIf(null);
    load(at);
    if (customLine) runCustom(customLine, at);
  };

  const remove = (linkId: string) => {
    setBusyLink(linkId);
    api
      .whatIf(QUOTE, linkId, asOf)
      .then(setWhatIf)
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusyLink(null));
  };

  const reset = () => {
    setWhatIf(null);
    setAsOf(null);
    setCustomLine(null);
    setCustom(null);
    setCustomError(null);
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
