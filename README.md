# before-send

[![ci](https://github.com/Anas-HK/before-send/actions/workflows/ci.yml/badge.svg)](https://github.com/Anas-HK/before-send/actions/workflows/ci.yml)

Check every line of a quote against what you already promised the client, before you send it.

**Try it in your browser: https://anas-hk.github.io/before-send/** (nothing to install: the same
checker runs in the tab, on Relate compiled to WebAssembly).

**Demo video (1:50):** https://www.youtube.com/watch?v=xLWKWEl8Wxk

A small studio is about to send its October quote. Line 1 charges six hours for "the new dashboard
design". Back in July, when the same dashboard was still called "Design v4", the owner wrote to the
client: "tweaks to the final design are on us". Nobody is lying; the promise is three months back,
in another thread, under another name. The client will remember it.

This keeps happening in my own client work. This year alone:

- A draft quote priced a new layout that I had promised the client in writing a month earlier. The
  promise sat in an older message under the work's earlier name, so searching for its current name
  did not find it.
- A draft quote included a charge for adding audit logging and input checks, while the handover
  documents we had delivered nine months earlier told the client both were already in place.
- A line asking for extra hours was about to go into a client document, for work that our own
  architecture document, already sent, had placed inside the agreed hours. The client had also
  written that the overall price was not to be reopened.
- A client asked for more styles in an app's library. I nearly quoted the expansion as extra work.
  When I checked an earlier version of the project notes, I found that we still owed part of the
  original library.

In each case, we caught the issue before sending a quote or asking the client for more hours. That
took going back to the original messages and documents. before-send is the check I wanted each
time. (The project in this repository is fictional; no client data is used.)

before-send keeps the project's messages, names, agreement clauses, conditions and price approvals
in a [Relate](https://relatedb.ai/) graph. For each quote line it follows the links from the line's
words to the item they name, to every commitment about that item, to the message each was quoted
from, and answers **CHARGE** or **NO CHARGE** with the exact sentence that decides it, or **ASK**
with one question that would settle the line. Missing evidence is never a reason to charge.

**Why not just ask an AI?** On this small, clean history, Claude alone was right on all three lines
in every run, and cited the deciding messages (see [Agent comparison](#agent-comparison)). What
before-send adds is different in kind. Its answer is worked out from facts in a graph by fixed rules,
so you can see which facts each answer stands on and test what happens without any one of them (the
what-if). A CHARGE needs something the client accepted and a price approval the checker matches to
the line: the work the client named, the approved price, used once. A property test checks that over
2,000 random cases. The matching itself uses word and price rules, which catch the mismatches shown
in the demo but can still misread unusual wording ([Limits](#limits)). On the demo store, removing any one of the 42 links behind the three
answers never produced a new confident answer, only ASK, and a test checks that no other fact in
the store changes an answer ([What depended on the graph](#what-depended-on-the-graph)). The
quote can be checked as of any day in the project (in the browser, at any of the moments marked on the timeline).
And the same graph is served to agents over MCP, so an agent drafting a quote can ask the checker
instead of guessing.

![The draft quote with a verdict on each line, the hours at stake, and the timeline of the project above it](docs/screenshot-quote.png)

## Try it

**In your browser:** https://anas-hk.github.io/before-send/. The page loads Relate compiled to
WebAssembly and the committed graph, and its footer confirms the loaded graph has the committed
store's hash. Nothing leaves the tab.

**On your machine,** for the Node.js engine, the terminal checker and the MCP endpoint. You need
Node.js 22 or newer and git. No account, no API key, no internet service.

```
git clone https://github.com/Anas-HK/before-send.git
npm --prefix before-send ci
npm --prefix before-send start
```

Then open http://127.0.0.1:8787. The terminal shows:

```
before-send is running: http://127.0.0.1:8787
Quote Q-DEMO: line 1 NO CHARGE, line 2 CHARGE, line 3 ASK
MCP endpoint: http://127.0.0.1:8787/mcp   (Ctrl+C to stop)
```

The checker, the page, the what-if and the offline scoring of the agent comparison all run without
credentials.

**Platforms.** The CI judge job runs these three commands word for word from a fresh clone on
GitHub's macOS 26 (arm64), Ubuntu 26.04 and Windows Server 2025 runners with Node.js 22, and checks
the server and the checker's answers. They were also run by hand from a fresh clone on Windows 11 x64
(Node.js 24) and Ubuntu 24.04 x64 (Node.js 22). On Linux, the pinned Relate 1.5.0 x64 library needs
glibc 2.39 or newer: Ubuntu 24.04 and later work, while Ubuntu 22.04 and Debian 12 install but cannot
start.

## What to look at (three minutes)

1. **Three answers.** The fictional quote Q-DEMO has three lines, one of each kind. The quote says
   what is at stake: of 19 hours, 6 were promised free, 10 can be charged, 3 need an answer first.

   | Line | Answer | Why |
   | --- | --- | --- |
   | 1. Apply the new dashboard design | NO CHARGE | The item has had four names. "new dashboard" (September) leads to the same item as "Design v4" (July), and the July email says "Once it's live, tweaks to the final design are on us". The studio's 5 August email says the dashboard is live, which meets that condition. The promise outranks a later internal note, "quote the new dashboard changes", which the client never saw. |
   | 2. Let staff publish edits to the Google listing | CHARGE | Clause 4 of the agreement the client signed says "Editing the listing is not included." The client then approved USD 250 for it. An unsent draft offering it free is outranked: it promises nothing. |
   | 3. WhatsApp reminder template tweak | ASK | It was promised free only "if you approve the SMS quote (Q-3)", and Q-3 is still pending. The question: "Has the client approved the SMS quote (Q-3)?" |

2. **The evidence.** Click a line. The right side shows the sentence that decides it, highlighted
   inside the original message or clause, what it outranked and why, and a graph of the path from
   the line to that evidence. For a question, it also shows where the conversation stands: line 3's
   promise was followed by "We'll look at Q-3 after the summer", "Still thinking about Q-3" and the
   studio's "Just checking in on Q-3", which the client has not answered.

3. **Remove one link.** Under "What if a link were missing?", remove a link the answer depends on,
   for example `"new dashboard" names Clinic dashboard`. The whole quote is checked again inside a
   Relate transaction that is then rolled back (the browser build has no transactions, so there the
   link is put back and the graph's hash is checked). Line 1's stamp is struck through, ASK is pressed
   beside it, the evidence on the right shows the line as it stands without the link, and a
   sentence says why. Restore puts it back; nothing is saved.

4. **Replay the project.** The strip above the quote has one dot per moment a fact took effect,
   at its real date, and a band per line coloured by its answer. Pick 14 Aug: the quote is checked
   with only what had been said by then, and line 1 is ASK, because the name "new dashboard" was not
   in use yet. Pick 20 Sep, the day the client started calling it that: line 1 becomes NO CHARGE,
   and the July promise is its evidence. Pick 2 Oct: the client approves USD 250 and line 2 becomes
   CHARGE.

5. **Try a line of your own.** Under the quote, type any line, or pick an example. "Spacing fixes
   on the Design v4 screens" reaches the same July promise through another name (NO CHARGE). "Online
   booking page" matches no name in the history, so the checker asks which item it is instead of
   guessing. The client's USD 250 approval is only for "listing editing", and one approval pays
   once: "Permanently delete the Google listing", listing edits "for USD 2500", and even "Let staff
   edit the Google listing hours" (line 2 already charges against that approval) all get ASK, with
   the approval shown for comparison, never CHARGE. A line that bundles two pieces of work, such as
   "Adjust Design v4 spacing and build a new booking system", gets ASK, asking you to split it: the
   July promise covers only the first. The kind of change you pick is part of the check, because a
   promise covers only the kinds of change it names.

![Removing the "new dashboard" name link turns line 1 into ASK, with the reason](docs/screenshot-what-if.png)

The same from the terminal, without a browser:

```
npm --prefix before-send run check -- Q-DEMO
npm --prefix before-send run check -- Q-DEMO --line 1 --without NAMES-new-dashboard
npm --prefix before-send run check -- Q-DEMO --as-of 2026-09-19
```

```
What if this link were removed?  NAMES-new-dashboard: "new dashboard" names Clinic dashboard

Line 1  Apply the new dashboard design
  With the link:     NO CHARGE
  Without the link:  ASK  (asks: Is "new dashboard" the same item as Clinic dashboard?)
  After rollback:    NO CHARGE
  Why: NO CHARGE becomes ASK. Without this link, "new dashboard" no longer leads to Clinic dashboard,
  so the 2026-07-12 message "Once it's live, tweaks to the final design are on us" no longer applies to this line.
  Missing evidence is never a reason to charge. The checker now asks: Is "new dashboard" the same
  item as Clinic dashboard?

The change was rolled back; the graph is identical to before (same store hash).
```

## What depended on the graph

For each line, `npm run experiment:edges` removes every link around the line's item, one at a time
(names, commitments, the messages they were quoted from and who wrote them, the agreement and its
acceptance, the condition, the price approval), re-checks inside a rolled-back transaction, and
records what happened. Same facts, same rules, no model: only the graph changes.

<!-- results:edge-removal -->
| Line | Links removed | Answer changed | To ASK | To NO CHARGE | To CHARGE | Same answer, new question |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 17 | 7 | 7 | 0 | 0 | 0 |
| 2 | 17 | 11 | 11 | 0 | 0 | 0 |
| 3 | 8 | 0 | 0 | 0 | 0 | 4 |
<!-- /results:edge-removal -->

On this store, losing any one link never produced a new confident answer: every change was to ASK.
A test also removes every other link in the store, one at a time (apart from the three that put the
lines on the quote), and fails if any of them changes an answer or a question, so no deciding link
is missing from this table.
Line 2's CHARGE stands on four separate facts, and losing any one of them (the name, the clause,
the client's acceptance, the price approval) turns it into a question. Line 3 keeps its answer
whatever is removed: the 14 August email says "If you approve the SMS quote (Q-3)", so even
without the link that records that condition, the checker will not treat the work as free; only
its question changes. (That is measured on this demo store, not a general law: removing
conflicting evidence elsewhere could legitimately settle a line. And across a quote, one approval
pays once, so if two lines both fit one approval and the first loses a fact, the approval goes to
the second.) Every row, with its reason, is in [results/edge-removal.md](results/edge-removal.md).

## Agent comparison

Claude Code checked the same three lines with the same written rules and the same project files
(the messages month by month, the agreement and the quote). In arm C it could also call the
before-send checker over MCP. Three runs per arm, nine answers per arm.

<!-- results:agent-comparison -->
| | Files alone (arm A) | Files plus the checker (arm C) |
| --- | --- | --- |
| Valid runs | 3 of 3 | 3 of 3 |
| Wrong charges | 0 of 9 | 0 of 9 |
| Correct answers | 9 of 9 | 9 of 9 |
| Wrongly free | 0 of 9 | 0 of 9 |
| Unnecessary ASK | 0 of 9 | 0 of 9 |
| Cited the deciding evidence | 9 of 9 | 9 of 9 |
| Asked the right question (line 3) | 3 of 3 | 3 of 3 |
| Lines answered the same in every run | 3 of 3 | 3 of 3 |
| Time, all runs | 66 s | 48 s |
| Turns, all runs | 33 | 36 |
| Input tokens, all runs | 80,017 | 94,762 |
| Output tokens, all runs | 8,958 | 6,410 |
| Checker calls | 0 | 3 |
<!-- /results:agent-comparison -->

What this shows, plainly: with clear rules and a history this size, the agent alone was already
right on all three lines, every time. The checker did not make it more accurate here. What the
checker adds is what the agent's answer does not have: the same answer every time from the same
graph, the exact path behind it, and the what-if above, which shows what each answer depends on.
Six runs are too few to claim the time difference. The raw transcripts stay private; the
sanitized answers and usage figures are in [eval/runs](eval/runs), and `npm run eval:score`
reproduces the table offline. The runs were made on 7 December against an earlier version of the
store; later fixes (stricter checks on who approved, signed or settled a condition, the full
conditional sentences of lines 1 and 3, and approvals that must fit the line) change none of the
three answers.

## How it uses Relate

**Mode.** Embedded and in-process, in two places, with the same engine code:

- **Node.js** (`npm start`, the terminal checker, MCP): `@relate/relate` 1.5.0. The store is a
  directory created with the JSON snapshot codec, so the whole graph is one JSON file:
  [data/store/graph.json](data/store/graph.json). `npm start` copies the committed store to a working
  copy; the committed files are only ever opened read-only.
- **The browser** (the GitHub Pages link): `@relate/relate-wasm` 1.5.0, in memory. The committed
  store ships as JSON with its hash and is loaded with `UNWIND` batches; the page shows that the
  loaded graph has the committed store's hash. The engine sees one small store interface
  ([src/graph/store.ts](src/graph/store.ts)) with two implementations.
  [test/browser-parity.test.ts](test/browser-parity.test.ts) loads the committed store into the
  WebAssembly engine and checks that the store hash, the three answers and their evidence, the
  timeline, the evidence graphs, and the what-if for every link around every line are identical to
  the Node.js engine's.

**Why a graph.** The answer to a quote line is a path, and every hop is a fact that can be wrong:

```
(QuoteLine) words match (Alias "new dashboard") -[NAMES since 20 Sep]-> (Deliverable "Clinic dashboard")
(Commitment "Once it's live, tweaks to the final design are on us") -[ABOUT]-> (Deliverable)
(Commitment) -[FROM]-> (Message M-0712) -[BY]-> (Party "Sam Ortiz", agency)
(Commitment "Editing the listing is not included.") -[FROM]-> (Clause 4) -[PART_OF]-> (Document)
(Document) -[ACCEPTED_IN]-> (Message M-0610)        authority comes from this link
(Commitment) -[REQUIRES]-> (Condition "the client approved the SMS quote (Q-3)")
(PriceApproval USD 250) -[FOR]-> (Deliverable "Listing panel")
```

Names change over time, so `NAMES` carries the date a name came into use. Authority is derived
from links at check time: a clause counts as client-accepted only while its document has an
`ACCEPTED_IN` link to a message dated on or before the quote. A line resolves to an item only
through a name linked to it; the item's own text is never searched, so a fuzzy match on "dashboard"
cannot slip past a removed link.

**Relate capabilities used:**

- The `SEARCH ... FULLTEXT INDEX` clause inside a `MATCH`, joined through `NAMES` links, with fuzzy
  terms; the line text is turned into plain terms first, since Relate rejects quoted phrases and
  operators it does not implement.
- `CypherDateTime` parameters and comparisons, to ignore anything said after the quote date or the
  moment picked on the timeline. (WebAssembly: JSON parameters carry no datetime type, so the store
  sends the text and the statement reads it through `datetime()`.)
- Explicit transactions (`begin`, `rollback`) for every what-if: delete one link, re-check, roll back.
  (WebAssembly has no explicit transactions: the store deletes the link, re-checks, creates the
  identical link again, and fails unless the store hash is back to what it was.)
- `result.graph()` on one `UNION ALL` statement, which collects every node and link around an item;
  the page draws that graph with Cytoscape.js.
- A variable-length path, `(:Message {id: $id})<-[:REPLY_TO*1..20]-(reply)`, to follow the replies
  after the message a question rests on ("Where it stands"); context for the person asking, never
  read by the decision rules.
- `UNWIND $rows` batch ingest, uniqueness constraints, the JSON snapshot codec, read-only opens.

**The graph model.**

| Node | What it is |
| --- | --- |
| `Message` | an email, chat, internal note or unsent draft, with its status and date |
| `Party` | who wrote it, client or agency side |
| `Deliverable` | an item of work |
| `Alias` | a name for an item; linked by `NAMES {validFrom}` |
| `Commitment` | a quoted promise, exclusion or charge intent, with the kinds of change it covers |
| `Document`, `Clause` | the agreement and its clauses |
| `Condition` | what a promise depends on; `SATISFIED_BY` or `FAILED_BY` a message |
| `PriceApproval` | the client approving a price for an item |
| `Quote`, `QuoteLine` | the draft being checked |

Links: `NAMES`, `ABOUT`, `FROM`, `BY`, `PART_OF`, `SENT_IN`, `ACCEPTED_IN`, `REQUIRES`,
`SATISFIED_BY`, `FAILED_BY`, `FOR`, `HAS_LINE`, `REPLY_TO`, `MENTIONS`. Every node and link has a
stable `id` property; the decision rules are in [docs/design.md](docs/design.md).

## Where the data lives

| What | Where |
| --- | --- |
| The 88 messages of the fictional project | [data/story/messages.jsonl](data/story/messages.jsonl) |
| Names, commitments, the agreement, conditions, approvals, the quote | [data/story/facts.json](data/story/facts.json) |
| The Relate store built from them (committed) | [data/store](data/store), graph in `graph.json`; hash `cb6c58f6b70a` in [data/STORE_SHA](data/STORE_SHA) |
| The working copy `npm start` uses | `.tmp/demo-*` (created on start, not committed) |
| Edge-removal and agent-comparison results | [results](results) |
| The agent runs, sanitized | [eval/runs](eval/runs) |

`npm run seed` rebuilds the store from `data/story` and checks the story first: messages in time
order, every quote appearing exactly once in its source, no name used before it came into use.

## Explore the graph yourself

Any read query against the committed store:

```
npm --prefix before-send run query -- "MATCH (a:Alias)-[n:NAMES]->(d:Deliverable) RETURN a.text AS name, d.name AS item, n.validFrom AS since ORDER BY since"
```

While `npm start` is running, the same graph is available to any MCP client at
http://127.0.0.1:8787/mcp, with five tools: `check_quote` (every line of a quote), `check_line` (a
line you are thinking of adding, before it goes on the quote), `explain_line`, `what_if_without` and
`search_project`. Claude Code picks it up from the committed `.mcp.json` when started inside the
folder, or add it with `claude mcp add --transport http before-send http://127.0.0.1:8787/mcp`.

## AI use and keys

- **Nothing a judge needs to run uses AI or a key:** the checker is deterministic code over the graph.
- **The optional agent comparison re-run** (`npm run eval:run`) calls Claude Code. Tested with
  Claude Code 2.1.337 and the model `claude-sonnet-5-5` from Anthropic, logged in with
  `claude auth login`. To use an Anthropic API key instead, set `ANTHROPIC_API_KEY` and pass
  `--allow-api-key` (the runner refuses a key otherwise, so nobody is billed by accident).
- **Building it:** the code was written with Claude Code. The ordinary messages of the story were
  written with Claude. Codex was used for independent code review and regression testing. All
  people and companies in the data are fictional.
- **The demo video** was scripted and recorded by an AI agent (Kiro) using Playwright on the live
  demo, following my shot list. The narration is an AI voice, Ming-3.0-tts (inclusionAI, MIT), run
  locally with audio.cpp. The agent shown is OpenAI Codex CLI, recorded live, calling the
  before-send MCP tools `check_quote`, `search_project` and `check_line`.

## Third-party tools

| Tool | Used for | Licence |
| --- | --- | --- |
| [@relate/relate](https://www.npmjs.com/package/@relate/relate) 1.5.0 | the graph database, in Node.js | Apache-2.0 |
| [@relate/relate-wasm](https://www.npmjs.com/package/@relate/relate-wasm) 1.5.0 | the graph database, in the browser build | Apache-2.0 |
| [Express](https://expressjs.com/) | the HTTP server | MIT |
| [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) | the MCP endpoint | MIT |
| [zod](https://zod.dev/) | MCP tool inputs | MIT |
| [tsx](https://tsx.is/) | running TypeScript | MIT |
| [React](https://react.dev/), [Vite](https://vite.dev/) | the page | MIT |
| [Cytoscape.js](https://js.cytoscape.org/) | the evidence graph | MIT |
| [Atkinson Hyperlegible](https://www.brailleinstitute.org/freefont/), [Source Serif 4](https://github.com/adobe-fonts/source-serif) | type, bundled through Fontsource | OFL-1.1, licence texts shipped in [web/dist/licenses](web/dist/licenses) |
| [Vitest](https://vitest.dev/), [Playwright](https://playwright.dev/), [TypeScript](https://www.typescriptlang.org/) | tests and type checking | MIT, Apache-2.0, Apache-2.0 |
| [Ming-3.0-tts](https://github.com/inclusionAI/Ming-3.0-tts), [audio.cpp](https://github.com/0xShug0/audio.cpp), [xterm.js](https://xtermjs.org/), [FFmpeg](https://ffmpeg.org/) | the demo video only (narration, terminal, encoding) | MIT, Apache-2.0, MIT, LGPL-2.1 |

## Troubleshooting

| You see | Do this |
| --- | --- |
| `before-send needs Node.js 22 or newer` | Install Node.js 22 or newer from https://nodejs.org |
| `Port 8787 is already in use` | Another copy is running, or the port is taken. Start on another port: `BEFORE_SEND_PORT=8788 npm --prefix before-send start` (PowerShell: `$env:BEFORE_SEND_PORT=8788; npm --prefix before-send start`) |
| `Could not open the store ... internal error` | The store's `.relate.lock` files are missing (some copy tools skip dotfiles). Restore them: `git -C before-send checkout -- data/store` |
| npm warns about install scripts for `koffi` or `esbuild` | Harmless: the native builds arrive as platform packages, no script needs to run |
| `before-send cannot start on this Linux: ... needs glibc 2.39 or newer` (or ``version `GLIBC_2.39' not found`` from another entry point) | The pinned Relate 1.5.0 Linux library needs glibc 2.39: Ubuntu 24.04 or newer, Debian 13 or newer. Ubuntu 22.04 and Debian 12 are too old. Use a newer Linux, macOS or Windows |
| An unsupported platform | Relate ships prebuilt for macOS (arm64, x64), Linux (x64, arm64) and Windows (x64) |

## Limits

- The data is synthetic: one fictional project, 88 messages, written to contain these three cases.
  The builder wrote the cases; there is no blind test set.
- The agent comparison covers one agent on three lines, and the agent alone was already right.
- The facts behind each message (which item it is about, what it promises) are confirmed by hand in
  `facts.json`. A form for confirming new messages is not part of this version.
- Two rules are implemented and tested in the engine but not yet fed from the store: an accepted
  change order replacing an earlier promise, and standing no-charge policies. The demo store has
  neither, so they never fire there (see [docs/design.md](docs/design.md)). A priced change the
  client accepted is charged like any other new work: only with a price approval that fits the line.
- `@relate/relate` 1.5.0 exposes no `close()`, so a store is released only when its process exits.
- The browser build has no MCP endpoint or terminal checker (those need `npm start`), and its what-if
  restores the link instead of rolling back a transaction, as described above.
- A price approval counts only for the work the client named ("listing editing") and, when a line
  states a price, only for the approved price. Matching the work is a word check (every word of the
  approved work must appear in the line, in any form), so a line that describes the same work in
  quite different words gets ASK. An amount fits only when the line states exactly the approved
  price with its currency (a currency written out wins over a dollar sign: "$250 CAD" and "$250
  Canadian dollars" are Canadian): another currency, an amount with no currency or written in
  words, a scaled amount ("$250 thousand"), more than one amount, or terms such as "per visit", "a
  month", "twice", "+VAT", "fees", "plus commission" or "from USD 250" give ASK. A line that
  reverses the approved work ("Disable editing of the Google listing" against an approval for
  listing editing) gets ASK through a list of reversing words, not an understanding of negation.
  These are word and price rules: an unusual price format or a line that combines several tasks
  can still be misread, in either direction.
- Splitting a line into pieces of work is a word rule too: a verb such as "build" or "add" after
  "and", "plus", "then", ";" or a comma starts a second piece, and so does a new sentence or
  whatever follows "including" or "along with". A line with more than one piece gets ASK, asking to split it, even
  when both pieces are about the same item; so does a line it splits that is really one piece. It
  can miss a second piece written as a bare noun after "and" ("... and the booking system"), and
  then checks the line as one.
- The server answers only requests addressed to `127.0.0.1` or `localhost`, and Reset needs a
  header the page sends, so another website open in the same browser cannot drive it.

## Tests

```
npm test                                  # engine, decision table, store, story, API, MCP, experiment,
                                          # timeline, browser-engine parity, README numbers
npm run test:e2e                          # the page, in Chromium
npm run build:pages && npm run test:pages # the browser build, served as GitHub Pages serves it
```

## For judges: where each criterion is answered

| Criterion | Where to look |
| --- | --- |
| Relate and connected context | [How it uses Relate](#how-it-uses-relate) (both modes, the capabilities, the graph model); [What depended on the graph](#what-depended-on-the-graph); the evidence graph and the what-if on the page |
| Functionality and completeness | [Try it](#try-it) (browser link, three commands); [What to look at](#what-to-look-at-three-minutes); five MCP tools |
| Usefulness | the story at the top; the hours at stake on the quote; "Try a line of your own" |
| Documentation and reproducibility | the committed store and its hash; `npm run experiment:edges` and `npm run eval:score` reproduce every table here; CI runs the three commands on Linux, macOS and Windows |
| Creativity | removing one link and watching the answer change; replaying the project on the timeline |

MIT licence.
