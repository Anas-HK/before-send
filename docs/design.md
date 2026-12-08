# How before-send decides

This is the reasoning the checker applies to each quote line. The code is in
[src/engine/decide.ts](../src/engine/decide.ts); every rule below has a test in
[test/engine/decide.test.ts](../test/engine/decide.test.ts).

## 1. Which item is the line about?

The line's words are turned into plain search terms (lowercase letters and digits only; fuzzy
matching on words of five letters or more) and searched against the names in the graph with
Relate's `SEARCH ... FULLTEXT INDEX` clause, joined through `NAMES` links valid on the quote date.

A name counts only if **every** significant word of the name appears in the line, allowing one typo
in long words. "Apply the new dashboard design" is covered by the name "new dashboard", but not by
"Clinic dashboard" (no "clinic"), "Design v4" (no "v4") or "Proposal 19" (no "19"). Then:

- names leading to exactly one item: the line is about that item;
- names leading to two items: ASK which one is meant;
- a matching name with no link to an item (or not yet in use on that date): ASK whether it is the
  closest item;
- nothing: ASK which item the line means.

The item's own text is never searched, so removing a name link really removes the route to it.

A line can hold more than one piece of work. A verb that starts a piece of work ("build", "add",
"create" and so on) after "and", "plus", "then", ";" or a comma begins a second piece; any other
word continues the piece before it ("spacing and alignment on Design v4" is one piece), and
a new sentence or whatever follows "including" or "along with" is always a further piece. A confident answer is given
only for one piece of work: a line with more than one is ASK, naming each piece and its item, even
when every piece is about the same item, because a promise or an approval for one piece says nothing
about the others ("Adjust Design v4 spacing and build a new booking system" and "Adjust Design v4
spacing and rebuild the Design v4 backend" are not covered by the July design-tweak promise).

## 2. What counts as evidence?

Every commitment `ABOUT` the item, with the message or agreement clause it was quoted `FROM`. Its
authority comes from the graph at check time, highest first:

1. client-accepted: a clause of a document with an `ACCEPTED_IN` link to a message dated on or
   before the quote;
2. agency-sent: a message the agency sent;
3. client request or claim;
4. agency draft that was never sent;
5. internal agency note.

Only the first two bind. A link that confers authority is checked at its far end, not trusted for
existing:

- an `ACCEPTED_IN` link counts only if it points to the client's own message (status CLIENT, from
  the client side), and only for an agreement the agency really sent (its `SENT_IN` message is a
  sent agency message, not a draft);
- a price approval counts only if it is quoted from the client's own message, and only for the
  work it names in the client's words (`work: "listing editing"`, which must appear in the quoted
  approval) at the price it names;
- a condition is met or ruled out only by a real message from the side that can settle it, recorded
  on the condition (`by: client` for "the client approved the SMS quote (Q-3)"); drafts and internal notes never
  settle anything;
- a promise whose own words state a condition (`conditionText`, which must be part of the quoted
  sentence) stays conditional even if the link recording the condition is missing.

The story validator rejects data that breaks these rules before it is seeded, and the engine
refuses it anyway if it gets in.

Before ranking, evidence is filtered in this order: dated after the quote;
does not cover this kind of change (a design tweak, a new feature, backend work); depends on a
condition that failed (a pending condition makes the promise conditional); superseded by an
accepted change on or before the quote date.

## 3. The decision table (first match wins)

| Rule | Remaining evidence | Committed | Answer |
| --- | --- | --- | --- |
| T1 | an accepted, priced change for this work | priced | CHARGE only with an approved price that fits the line |
| T3 | a binding free promise and an accepted limit the line crosses | conflict | ASK which stands |
| T4 | two binding messages of the same rank with opposite effects | conflict | ASK which stands |
| T2 | a binding promise that the work is free or included | included | NO CHARGE |
| T5 | a free promise whose condition is still pending | conditional | ASK whether the condition is met |
| T6 | an accepted limit the line crosses (for example, read-only scope and a line that writes to Google) | new work | CHARGE only with an approved price |
| T8 | only drafts, internal notes or client claims | none found | ASK, with a question that names what was found |
| T9 | nothing | none found | ASK |

Then authorisation, only for new work or nothing found: a standing policy that covers the line
(small design tweaks under a time limit, for example), an approved price that fits the line, an
approval for the same item that does not fit it (A5), a pending price, or an owner ruling.

An approval fits a line when every word of the approved work appears in every piece of work on the
line, in some form ("listing editing" fits "publish edits to the Google listing", but not "publish
edits to the Google listing and delete the Google listing"); if the line states any amount, it
states exactly one, with the approved currency and amount (an amount with no currency, another
currency such as "2500 CAD", "$250k" or a range all fail; numbers that count something else, such
as "6 hours" or "3 listings", are not amounts); the line adds no terms ("per month", "per visit",
"twice", "plus tax"); and no earlier line of the same quote already charges against it (one
approval pays once). A currency written out beats a dollar sign ("$250 Canadian dollars" is not
USD), scaled amounts ("$250 thousand") are read as such, shares such as "plus commission" count as
terms, and a line that reverses the approved work ("disable editing") does not fit an approval for
that work (a list of reversing words, not an understanding of negation). These are word and price
rules: an unusual format can still be misread. A priced change the client accepted goes through the
same check: it is charged only with a price approval that fits, never on the change order alone. An approval that does not fit is never used to charge: the answer is ASK,
the question names the approval, and the page shows it for comparison ("Permanently delete the
Google listing" against "listing editing"; "for USD 2500" against USD 250).

**CHARGE** needs priced or affirmed new work, an approved price that fits the line, and a found
status. A property test runs 2,000 random cases, including approvals for other work and lines that
state another price, another currency, two prices or a monthly price, and checks that every CHARGE
has something the client accepted behind it and an approval that fits the line. It checks single
decisions; what removing a fact does is measured separately, by the edge-removal experiment.

## 4. What-if

`what_if_without` and `--without <link id>` begin a Relate transaction, delete one link by its
stable `id`, run the full check, and roll back. The page, the CLI and the MCP tool all use the same
function. The explanation is built from the two results and the kind of link removed.

## 5. What this version does not exercise

- **Supersession and standing policies** are implemented and unit-tested in the engine (filter F4 and
  authorisation by policy above), but the demo store holds no superseding change orders and no
  policies, so the step that reads evidence from the graph does not look for them yet. On the demo
  store they never fire.
- **Matching an approval's work is a word check**, not an understanding of the work: a line that
  describes the approved work in quite different words gets ASK (never CHARGE), and a quote line
  with no stated price takes the approved price as its price.

## 6. Store rules

- The committed store (`data/store`) is only ever opened read-only. Anything that writes, even a
  rolled-back what-if, works on a copy.
- `@relate/relate` 1.5.0 has no `close()`: a writable store is released when its process exits, so
  each process opens a store for writing at most once.
- A Relate store will not open without its two `.relate.lock` files, so they are committed; only
  the `.relate.writer` lease files are ignored.
- The store hash in `data/STORE_SHA` is computed from a sorted dump of every node and link, not from
  file bytes, so it is the same on every operating system.
