import { useCallback, useEffect, useState } from "react";
import { api, type QuoteCheck, type Timeline as TimelineData, type WhatIf } from "./api.ts";
import { EvidencePane } from "./EvidencePane.tsx";
import { QuoteSheet } from "./QuoteSheet.tsx";
import { Timeline } from "./Timeline.tsx";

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

  const pickMoment = (at: string | null) => {
    setAsOf(at);
    setWhatIf(null);
    load(at);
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
    api
      .reset()
      .then(() => {
        load(null);
        loadTimeline();
      })
      .catch((e: Error) => setError(e.message));
  };

  const v = check?.verdicts.find((x) => x.n === selected) ?? null;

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
      {!check && !error && <p className="loading">Checking the quote against the project history.</p>}
      {timeline && <Timeline timeline={timeline} asOf={asOf} onPick={pickMoment} />}
      {check && v && (
        <main className="desk">
          <QuoteSheet check={check} selected={selected} onSelect={select} whatIf={whatIf} />
          <EvidencePane v={v} whatIf={whatIf} busyLink={busyLink} onRemove={remove} onRestore={() => setWhatIf(null)} />
        </main>
      )}
      {check && (
        <footer className="foot">
          Fictional project: Brightsmile Dental and Northlane Studio. Store {check.storeSha.slice(0, 12)}, engine{" "}
          {check.engineVersion}. Built on Relate, the embedded graph database by Neo4j.
        </footer>
      )}
    </div>
  );
}
