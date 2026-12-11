before-send: the text for the Devpost submission form, kept in the repo so it stays in step with
the code. Plain text: each section below goes into the form field of the same name.


TITLE

before-send


TAGLINE

Check every line of a quote against what you already promised the client, before you send it.


LINKS

Try it in your browser (nothing to install): https://anas-hk.github.io/before-send/
Code: https://github.com/Anas-HK/before-send
Demo video (1:50): https://www.youtube.com/watch?v=xLWKWEl8Wxk


INSPIRATION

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
time.


WHAT IT DOES

before-send keeps a project's messages, the names each piece of work has had, the agreement's
clauses, the conditions on promises and the client's price approvals in a Relate graph. For each
line of a draft quote it follows the links from the line's words to the item they name, to every
commitment about that item, to the message or clause each was quoted from, and answers:

- CHARGE or NO CHARGE, with the exact sentence that decides it, or
- ASK, with one question that would settle the line.

Missing evidence is never a reason to charge. A CHARGE needs something the client accepted and a
price approval the checker matches to the line: the work the client named, the approved price, used
once. The checker compares each line with the recorded approval using word and price rules. It flags
the mismatches shown in the demo. Unusual price formats and lines combining several tasks can still
be misclassified.

The demo is a fictional project: a small studio (Northlane Studio) about to send its October quote
to a dental clinic (Brightsmile Dental), with 88 messages from June to October. The quote has three
lines, one of each answer:

1. "Apply the new dashboard design": NO CHARGE. The item has had four names. "new dashboard"
   (September) leads to the same item as "Design v4" (July), and the July email says "Once it's
   live, tweaks to the final design are on us". The studio's 5 August email says the dashboard is
   live, which meets that condition.
2. "Let staff publish edits to the Google listing": CHARGE. Clause 4 of the signed agreement says
   "Editing the listing is not included." and the client then approved USD 250 for it. An unsent
   draft offering it free is outranked: it promises nothing.
3. "WhatsApp reminder template tweak": ASK. It was promised free only "if you approve the SMS quote
   (Q-3)", and Q-3 is still pending.

What a judge can do on the page:

- Click a line to see the deciding sentence highlighted in the original message or clause, what it
  outranked and why, and the graph path from the line to that evidence.
- Choose a listed evidence link to remove and watch the whole quote re-checked: line 1 turns to ASK
  without the "new dashboard" name link, with a sentence saying why. Restore puts it back.
- Replay the project: pick a moment on the timeline and the quote is checked with only what had
  been said by then (on 14 Aug, line 1 is ASK: the name "new dashboard" was not in use yet).
- Try a line of your own. "Spacing fixes on the Design v4 screens" reaches the July promise through
  another name. "Online booking page" names nothing, so the checker asks. Other work on the listing,
  another price, or a second line on the same approval get ASK, with the approval shown for
  comparison. A line that
  bundles two pieces of work ("Adjust Design v4 spacing and build a new booking system") gets ASK,
  asking to split it.

The same checker runs as a terminal command and as an MCP server with five tools (check_quote,
check_line, explain_line, what_if_without, search_project), so an agent drafting a quote can ask it
instead of guessing. The video shows OpenAI Codex CLI, live, using three of them on one task.


HOW IT USES RELATE, AND WHY

Mode: embedded and in-process, in two places, with the same engine code.

- Node.js (npm start, the terminal checker, MCP): @relate/relate 1.5.0. The store is committed to
  the repo; it is a directory written with the JSON snapshot codec, so the whole graph is one JSON
  file (data/store/graph.json) a judge can open. The committed files are only opened read-only;
  npm start works on a copy.
- The browser (the GitHub Pages link): @relate/relate-wasm 1.5.0, in memory, loaded from the same
  committed graph. The page shows that the loaded graph has the committed store's hash, and a test
  checks that the browser engine gives the same answers, evidence, timeline, graphs and what-ifs as
  the Node.js engine. GitHub Pages only serves the files: the page downloads Relate compiled to
  WebAssembly and the graph, and every answer, what-if and timeline step is computed by Cypher
  queries in your tab. Nothing is precomputed and nothing is sent to a server.

Why a graph: the answer to a quote line is a path, and every hop is a fact that can be wrong. A
name leads to an item only through a dated NAMES link; a clause binds only while its agreement has
an ACCEPTED_IN link to the client's own message; a condition is met only by a real message from
the side that can confirm it; an approval counts only through the client's own message. The item's
own text is never searched, so removing a name link really removes the route.

Relate capabilities used:

- SEARCH ... FULLTEXT INDEX inside a MATCH, joined through NAMES links, with fuzzy terms
- CypherDateTime parameters and comparisons, to ignore anything said after the quote date or the
  moment picked on the timeline
- explicit transactions (begin, rollback) for every what-if in Node.js; in the browser, which has
  no explicit transactions, the link is put back and the graph's hash is checked
- result.graph() on one UNION ALL statement, which the page draws as the evidence graph
- a variable-length REPLY_TO path, to show where a question's conversation stands
- UNWIND batch loading, uniqueness constraints, the JSON snapshot codec and read-only opens

What depended on the graph: for each line, every link around its item was removed one at a time
and the quote re-checked (42 links). 18 removals changed an answer, every one of them to ASK; none
produced a new CHARGE or NO CHARGE. A test also removes every other link in the store (apart from
the three that put the lines on the quote) and fails if any of them changes an answer, so no
deciding link is missing from that table.


HOW I BUILT IT

TypeScript on Node.js 22+, Express for the local server, the MCP TypeScript SDK for the agent
tools, React and Vite for the page, Cytoscape.js for the evidence graph. The decision rules are a
small, pure function with one test per rule and a property test over 2,000 random cases. CI runs
the three setup commands word for word from a fresh clone on macOS, Ubuntu and Windows, plus the
page and the browser build in Chromium.


CHALLENGES

- Relate's full-text parser rejects quoted phrases and operators, so line text is turned into plain
  search terms first, and a name counts only when every word of it appears in the line, so a fuzzy
  hit on "dashboard" cannot slip past a removed link.
- Making "missing evidence is never a reason to charge" hold everywhere: every link that gives
  authority is checked at its far end (who wrote the approval, whether the agreement was really
  sent and accepted, who reported that a condition was met).
- The WebAssembly build has no explicit transactions and no typed datetime parameters, so the
  browser store restores removed links and verifies the hash, and dates are passed as text through
  datetime().


WHAT I LEARNED

On a small, clean history, an AI agent alone does well: in our comparison, Claude Code was right on
all three lines in every run, with or without the checker. What the graph adds is different in
kind: the same answer every time from the same facts, the exact path behind it, and a way to test
what each answer depends on.


LIMITS, STATED PLAINLY

- The data is synthetic: one fictional project, 88 messages, written to contain these cases. There
  is no blind test set.
- The facts behind each message (which item it is about, what it promises) are entered and
  confirmed by hand in data/story/facts.json; this version has no form for confirming new messages.
- Matching an approval's work and price, and splitting a line into pieces of work, are word and
  price rules. They flag the mismatches shown in the demo, but unusual price formats and lines
  combining several tasks can still be misclassified, in either direction.
- The agent comparison is one agent on three lines, three runs per arm.


WHAT'S NEXT

A form for confirming the facts in new messages as they arrive, and a larger history.


SETUP INSTRUCTIONS

In the browser: https://anas-hk.github.io/before-send/ (nothing to install).

On your machine, with Node.js 22 or newer and git (no account, no API key):

git clone https://github.com/Anas-HK/before-send.git
npm --prefix before-send ci
npm --prefix before-send start

Then open http://127.0.0.1:8787. The MCP endpoint is http://127.0.0.1:8787/mcp. On Linux, the
pinned Relate 1.5.0 library needs glibc 2.39 or newer (Ubuntu 24.04 or later).


AI TOOLS USED

- Nothing a judge needs to run uses AI or a key: the checker is deterministic code over the graph.
- The code was written with Claude Code. The ordinary messages of the fictional story were written
  with Claude. Codex was used for independent code review and regression testing. All people and
  companies in the data are fictional.
- The optional agent comparison re-run (npm run eval:run) calls Claude Code with the model
  claude-sonnet-5-5 from Anthropic. A judge logs in with claude auth login, or sets
  ANTHROPIC_API_KEY and passes --allow-api-key. The saved runs are in eval/runs, and npm run
  eval:score reproduces the results offline.
- The demo video was scripted and recorded by an AI agent (Kiro) using Playwright on the live demo,
  following my shot list. The narration is an AI voice, Ming-3.0-tts (inclusionAI, MIT), run
  locally with audio.cpp. The agent shown is OpenAI Codex CLI, recorded live, calling the
  before-send MCP tools check_quote, search_project and check_line.


THIRD-PARTY TOOLS

@relate/relate 1.5.0 and @relate/relate-wasm 1.5.0 (Apache-2.0), Express, the MCP TypeScript SDK,
zod, tsx, React, Vite, Cytoscape.js (all MIT), Atkinson Hyperlegible and Source Serif 4 fonts
(OFL-1.1), Vitest, Playwright and TypeScript for tests and type checking. Demo video: Ming-3.0-tts
(MIT), audio.cpp (Apache-2.0), xterm.js (MIT), FFmpeg.
