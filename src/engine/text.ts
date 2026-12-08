// Word handling shared by the full-text query builder and the coverage rule.
//
// Raw line text never reaches Relate's full-text parser: it rejects quoted
// phrases, parentheses and +/-/! modifiers, and treats uppercase AND/OR/NOT as
// operators. buildFtQuery emits only lowercase letter/digit terms.

const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "not", "of", "to", "for", "on", "in", "at", "by",
  "with", "from", "into", "as", "is", "are", "be", "it", "its", "this", "that",
  "these", "those", "our", "your", "we", "you", "please", "so", "all", "any",
]);

export function words(text: string): string[] {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w !== "");
}

/**
 * Words that carry meaning: no stopwords, 3+ characters unless they hold a
 * digit, and no more than 40 characters (nothing real is longer; a pasted
 * blob should not become one huge fuzzy search term).
 */
export function significantWords(text: string): string[] {
  return words(text).filter(
    (w) => !STOPWORDS.has(w) && (w.length >= 3 || /\p{N}/u.test(w)) && w.length <= 40,
  );
}

export function buildFtQuery(text: string): string | null {
  // Every significant word: a name near the end of a long line must still be
  // found. A line is at most 200 characters, so this stays a short query.
  const terms = [...new Set(significantWords(text))].slice(0, 40);
  if (terms.length === 0) return null;
  return terms.map((w) => (w.length >= 5 ? `${w}~1` : w)).join(" OR ");
}

/** True when a and b differ by at most one edit (insert, delete, substitute). */
function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** One typo is forgiven only in words of five or more letters. */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  return a.length >= 5 && b.length >= 5 && withinOneEdit(a, b);
}

/** How many of the alias's significant words appear in the line. */
export function overlap(aliasText: string, lineText: string): number {
  const line = words(lineText);
  return significantWords(aliasText).filter((aw) => line.some((lw) => sameWord(aw, lw))).length;
}

/**
 * The precision rule: an alias names the line's item only when EVERY one of
 * its significant words appears in the line. "Clinic dashboard" does not
 * cover "Apply the new dashboard design" (no "clinic"), so a fuzzy hit on
 * "dashboard" can never resolve the line on its own.
 */
export function aliasCovers(aliasText: string, lineText: string): boolean {
  const need = significantWords(aliasText);
  return need.length > 0 && overlap(aliasText, lineText) === need.length;
}

/**
 * A crude English stem, so "editing", "edits" and "edit" compare equal. Used
 * only to compare the work a client approved with a quote line's words.
 */
export function stem(word: string): string {
  let s = word;
  for (const suffix of ["ings", "ing", "ies", "es", "ed", "s"]) {
    if (s.length > suffix.length + 2 && s.endsWith(suffix)) {
      s = suffix === "ies" ? `${s.slice(0, -3)}y` : s.slice(0, -suffix.length);
      break;
    }
  }
  return s.length > 3 && s.endsWith("e") ? s.slice(0, -1) : s;
}

/**
 * True when the line describes the work the client approved: every word of
 * the approved work ("listing editing") appears in the line in some form
 * ("publish edits to the Google listing"). An approval that names no work
 * covers nothing.
 */
export function coversWork(work: string, lineText: string): boolean {
  const need = significantWords(work).map(stem);
  const have = significantWords(lineText).map(stem);
  return need.length > 0 && need.every((w) => have.some((h) => sameWord(w, h)));
}

// Verbs that start a piece of work. After "and", "plus", "then", ";" or ", ",
// one of these begins a second task ("... and build a booking system"); any
// other word continues the task before it ("spacing and alignment on ...").
const TASK_VERBS = new Set([
  "add", "adjust", "allow", "apply", "automate", "build", "configure", "connect", "convert", "create",
  "delete", "deploy", "develop", "enable", "implement", "improve", "install", "integrate", "launch",
  "let", "make", "migrate", "optimise", "optimize", "prepare", "publish", "rebuild", "redesign",
  "refactor", "remove", "rename", "replace", "rewrite", "send", "setup", "translate", "upgrade",
]);
// Words that are as often nouns here ("design tweaks", "the fix"): they start
// a second task only when what follows reads as an object ("fix the booking flow").
const NOUN_OR_VERB = new Set([
  "change", "design", "edit", "export", "fix", "import", "move", "polish", "review", "set", "ship",
  "test", "train", "tweak", "update", "write",
]);
const OBJECT_START = new Set(["a", "an", "the", "our", "your", "its", "their", "this", "that", "these", "those", "all", "new", "some", "up"]);

// Words that can stand before the verb of a task ("permanently delete", "also add").
const BEFORE_VERB = new Set(["also", "then", "just", "still", "please", "fully", "now", "later", "again"]);

function startsTask(piece: string): boolean {
  const all = words(piece);
  let i = 0;
  const adverb = (w: string) =>
    BEFORE_VERB.has(w) ||
    (/^[a-z]{3,}ly$/.test(w) && !TASK_VERBS.has(w) && !NOUN_OR_VERB.has(w) && !["supply", "reply", "multiply", "family"].includes(w));
  while (i < all.length - 1 && adverb(all[i]!)) i++;
  const [first, second] = [all[i], all[i + 1]];
  if (!first) return false;
  if (TASK_VERBS.has(first)) return true;
  return NOUN_OR_VERB.has(first) && second !== undefined && OBJECT_START.has(second);
}
// A full stop followed by a space ends a sentence ("Adjust the spacing. Build a
// booking system."), but not inside an amount ("USD 250.00") or after an
// abbreviation ("approx.", "e.g.", "incl.").
const JOINER =
  /(?<!\b(?:approx|incl|excl|e\.g|i\.e|etc|vs|no|est|ca|cf|hrs?|mins?|st|dr|mr|mrs|ms))\.\s+(?=\S)|\s*;\s*|\s+\+\s+|\s+&\s+|,\s+|\s+(?:and|plus|then|as well as|including|incl\.|along with|together with|in addition to|alongside)\s+/i;
// Joiners that always add a further piece of work, whatever word follows: a
// new sentence, or "including X".
const ADDING_JOINER = /^(?:\.\s+|\s*(?:including|incl\.|along with|together with|in addition to|alongside)\s+)$/i;
const ADDING = /^(?:including|incl\.|along with|together with|in addition to|alongside)\s+/i;

/**
 * The separate pieces of work in a line. "Adjust Design v4 spacing and build
 * a new booking system" is two tasks; "Adjust spacing and alignment on Design
 * v4" is one; "... including a new booking system" adds a piece. A word-level
 * rule, not an understanding of the sentence: when it splits a line that is
 * really one task, the answer is ASK; it can also miss a second task written
 * as a bare noun after "and" ("... and the booking system").
 */
export function splitTasks(text: string): string[] {
  const tasks: string[] = [];
  let rest = text.trim();
  let joiner = "";
  while (rest) {
    const m = JOINER.exec(rest);
    let piece = (m ? rest.slice(0, m.index) : rest).trim();
    // "including X", "along with X": X is a further piece of work, verb or not.
    const added = ADDING.exec(piece);
    const strong = ADDING_JOINER.test(joiner) || added !== null;
    if (added) piece = piece.slice(added[0].length).trim();
    if (piece && tasks.length > 0 && !strong && !startsTask(piece)) {
      tasks[tasks.length - 1] += `${joiner}${piece}`;
    } else if (piece) {
      tasks.push(piece);
    }
    joiner = m ? m[0] : "";
    rest = m ? rest.slice(m.index + m[0].length) : "";
  }
  return tasks;
}

const CURRENCY: Record<string, string> = { $: "USD", "€": "EUR", "£": "GBP", "¥": "JPY", "₹": "INR" };
const KNOWN_CODES = new Set(["USD", "EUR", "GBP"]);
// Every amount in the line; its currency is looked for on both sides of it.
const AMOUNTS = /\d[\d,]*(?:\.\d+)?/g;
const SYMBOL_BEFORE = /([$€£¥₹])\s*$/;
const CODE_BEFORE = /(?:^|[^A-Za-z])([A-Za-z]{3})\s*$/;
const CODE_AFTER = /^\s*([A-Za-z]{3})(?![A-Za-z])/;
// "2500 dollars", "250 Canadian dollars", "40 pounds".
const WORD_AFTER = /^\s*(?:(canadian|australian|singapore|hong kong|new zealand|us)\s+)?(dollars?|bucks?|euros?|pounds?|rupees?)\b/i;
const WORD_CURRENCY: Record<string, string> = { dollar: "USD", buck: "USD", euro: "EUR", pound: "GBP", rupee: "INR" };
const NATIONAL: Record<string, string> = { canadian: "CAD", australian: "AUD", singapore: "SGD", "hong kong": "HKD", "new zealand": "NZD", us: "USD" };
const PREFIXED_DOLLAR = /(?:^|[^A-Za-z])([A-Za-z]{1,3})\$\s*$/;
const DOLLAR_PREFIX: Record<string, string> = {
  C: "CAD", CA: "CAD", CAD: "CAD", A: "AUD", AU: "AUD", AUD: "AUD", NZ: "NZD", NZD: "NZD",
  HK: "HKD", HKD: "HKD", S: "SGD", SG: "SGD", SGD: "SGD", US: "USD", USD: "USD",
};
// "250k", "2.5m", "250 thousand", "250 grand": thousands, millions and more.
const SCALE_AFTER = /^([kKmM])(?![A-Za-z])/;
const SCALE_WORD_AFTER = /^\s*(thousand|million|billion|grand|bn)\b/i;
const SCALES: Record<string, number> = { k: 1e3, m: 1e6, thousand: 1e3, grand: 1e3, million: 1e6, billion: 1e9, bn: 1e9 };
// What a number counts when it is not money: "6 hours", "3 listings", "12 Oct".
const UNIT_WORDS = String.raw`hours?|hrs?|h|minutes?|mins?|days?|weeks?|months?|years?|screens?|pages?|listings?|locations?|items?|users?|staff|people|edits?|posts?|photos?|images?|sections?|rounds?|revisions?|languages?|%|percent|jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec`;
const UNIT_AFTER = new RegExp(String.raw`^\s*(?:${UNIT_WORDS})\b`, "i");
// A year after a date word ("in 2026", "12 Oct 2026") is not money.
const YEAR_CONTEXT = /(?:\b(?:in|by|since|until|from|of)|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*)\s*$/i;

/** USD, EUR or GBP in any case, or any other three-letter code in capitals (CAD, AUD). */
function isCurrencyCode(code: string): boolean {
  return KNOWN_CODES.has(code.toUpperCase()) || (code === code.toUpperCase() && code !== code.toLowerCase());
}

export interface Price {
  currency: string;
  amount: number;
}

/**
 * Every amount of money the line may state: "USD 2500", "$250", "250 EUR",
 * "for 2500 USD", "CAD 2500", "2500 dollars", "$250k". A number that counts
 * something else ("6 hours", "3 listings", "12 Oct", "in 2026") or is part of
 * a name or an id ("v4", "M-1002", "Q-3") is not money. Any other number is
 * an amount whose currency the line does not say (currency ""): the checker
 * cannot tell it is the approved price, so it never fits an approval.
 */
export function statedPrices(text: string): Price[] {
  const out: Price[] = [];
  for (const m of text.matchAll(AMOUNTS)) {
    const start = m.index!;
    const end = start + m[0].length;
    const head = text.slice(0, start);
    // Part of a word or an id: "v4", "x2", "M-1002", "Q-3" (but "USD2500" and "250-500" are amounts).
    if (/[A-Za-z]$/.test(head) && !/(?:^|[^A-Za-z])[A-Za-z]{3}$/.test(head)) continue;
    if (/[A-Za-z]-$/.test(head)) continue;
    const before = text.slice(Math.max(0, start - 10), start);
    const tail = text.slice(end);
    // "250k", "$250 thousand", "250 grand", "2.5m": the amount is scaled.
    const scale = SCALE_AFTER.exec(tail) ?? SCALE_WORD_AFTER.exec(tail);
    const after = scale ? tail.slice(scale[0].length) : tail;
    const symbol = SYMBOL_BEFORE.exec(before)?.[1];
    // "C$250", "CA$250", "US$250": letters glued to the dollar sign name the dollar.
    const prefixed = PREFIXED_DOLLAR.exec(before)?.[1]?.toUpperCase();
    // A currency written out beats a symbol: "CAD $250", "$250 CAD", "CAD$250"
    // and "$250 Canadian dollars" are Canadian dollars, not USD.
    const codes = [CODE_BEFORE.exec(before.replace(/[$€£¥₹]\s*$/, ""))?.[1], CODE_AFTER.exec(after.slice(0, 8))?.[1]]
      .filter((c): c is string => c !== undefined && isCurrencyCode(c))
      .map((c) => c.toUpperCase());
    const word = WORD_AFTER.exec(after);
    if (word) codes.push(word[1] ? NATIONAL[word[1].toLowerCase()]! : WORD_CURRENCY[word[2]!.toLowerCase().replace(/s$/, "")]!);
    const named = [...new Set(codes)];
    let currency: string | undefined;
    if (named.length > 1) currency = named.join("/");
    else if (named.length === 1) currency = named[0];
    else if (prefixed) currency = DOLLAR_PREFIX[prefixed] ?? `${prefixed}$`;
    else if (symbol) currency = CURRENCY[symbol]!;
    if (!currency) {
      if (UNIT_AFTER.test(after)) continue;
      if (/^(?:19|20)\d\d$/.test(m[0]) && YEAR_CONTEXT.test(head)) continue;
      currency = "";
    }
    const factor = !scale ? 1 : SCALES[scale[1]!.toLowerCase()]!;
    out.push({ currency, amount: Number(m[0].replace(/,/g, "")) * factor });
  }
  return out;
}

/** "USD 2500", or "2500 (no currency given)". */
export function formatMoney(p: Price): string {
  return p.currency ? `${p.currency} ${p.amount}` : `${p.amount} (no currency given)`;
}

/** The first price written in the line, or null. */
export function statedPrice(text: string): Price | null {
  return statedPrices(text)[0] ?? null;
}

// Terms that change what the client pays, so a line carrying them never fits a
// one-off approved amount: per-unit or recurring prices ("per visit", "each",
// "a visit", "a month", "monthly", "250/mo", "USD/month"), multipliers
// ("twice", "x2", "double"), additions ("+VAT", "plus tax", "fees",
// "shipping", "extra"), and approximations ("from", "at least", "up to",
// "about", "~250", "250+").
const TERMS = [
  /\b(?:per|each|every|apiece)\b/i,
  /\d[\d,.]*[kKmM]?(?:\s*[A-Za-z]{3})?\s+(?:a|an)\s+[A-Za-z]+/,
  /\b(?:hourly|daily|weekly|fortnightly|monthly|quarterly|yearly|annually|annual|recurring|subscription|retainer)\b/i,
  /(?:\d|\b[A-Za-z]{2,3})\s*\/\s*[A-Za-z]+/,
  /\b(?:twice|thrice|times|double|triple)\b|\bx\s*\d+\b|\b\d+\s*x\b/i,
  /\b(?:tax|taxes|vat|gst|hst|fees?|expenses|shipping|surcharge|extra|additional)\b/i,
  // A share or a bonus on top of the amount: "plus commission", "plus 10%".
  /\b(?:commissions?|royalt(?:y|ies)|percent|percentage|bonus|tips?|gratuity|mark-?up|margin|revenue share|rev share|profit share)\b|%/i,
  // Approximations that always qualify a price ("USD 250 or more", "(estimated)", "~250", "250+").
  /\b(?:approx(?:imately)?|roughly|or more|or so|estimated|est)\b|~|\d\s*\+(?!\s*\w)|\d\+/i,
  // Words that qualify a price only when an amount follows them: "from USD 250"
  // is a starting price; "from the admin panel" and "up to 3 listings" are not.
  new RegExp(
    String.raw`\b(?:[Aa]t least|[Aa]t most|[Ff]rom|[Ss]tarting at|[Uu]p to|[Aa]bout|[Aa]round|[Mm]in(?:imum)?|[Mm]ax(?:imum)?)\s+` +
      String.raw`(?=[$€£¥₹]|[A-Za-z]{1,3}\$|(?:[A-Z]{3}|[Uu][Ss][Dd]|[Ee][Uu][Rr]|[Gg][Bb][Pp])\s*\d|\d[\d,.]*(?![\d,.])(?!\s*(?:${UNIT_WORDS})\b))`,
  ),
];

/** Words that make a price recur, multiply, grow or approximate ("per visit", "a month", "twice", "+VAT", "from"), or null. */
export function recurringTerms(text: string): string | null {
  for (const re of TERMS) {
    const m = re.exec(text);
    if (m) return around(text, m.index, m.index + m[0].length);
  }
  return null;
}

/** A match widened to whole words, with up to two words either side: "for USD 250 a visit". */
function around(text: string, start: number, end: number): string {
  const left = text.slice(0, start).split(/\s+/).filter(Boolean).slice(-2).join(" ");
  const right = text.slice(end).split(/\s+/).filter(Boolean).slice(0, 2).join(" ");
  const mid = text.slice(start, end);
  return `${left}${left && !/^\s/.test(mid) ? " " : ""}${mid}${right && !/\s$/.test(mid) ? " " : ""}${right}`.trim();
}

// Money words or codes with no number attached ("two thousand dollars", "a few hundred USD").
const MONEY_WORD = /\b(?:dollars?|bucks?|euros?|pounds?|rupees?|cents?|usd|eur|gbp)\b|[$€£¥₹]/gi;

/** A mention of money the checker could not tie to a written amount, or null. */
export function unpinnedMoney(text: string): string | null {
  for (const m of text.matchAll(MONEY_WORD)) {
    const s = m.index!;
    const e = s + m[0].length;
    const near = text.slice(Math.max(0, s - 12), Math.min(text.length, e + 12));
    if (!/\d/.test(near)) return around(text, s, e);
  }
  return null;
}

// Words that undo, stop or forbid work, in their usual forms. Written out in
// full so that "banner", "notes" and "locksmith" do not count.
const REVERSING = new RegExp(
  String.raw`\b(?:disabl(?:e|es|ed|ing)|deactivat(?:e|es|ed|ing)|stop(?:s|ped|ping)?|block(?:s|ed|ing)?|prevent(?:s|ed|ing)?|` +
    String.raw`revok(?:e|es|ed|ing)|remov(?:e|es|ed|ing|al)|lock(?:s|ed|ing)?|undo(?:es|ing|ne)?|revert(?:s|ed|ing)?|` +
    String.raw`roll(?:s|ed|ing)? back|rollback|cancel(?:s|led|ed|ling|ing|lation)?|delet(?:e|es|ed|ing|ion)|disallow(?:s|ed|ing)?|` +
    String.raw`restrict(?:s|ed|ing)?|suspend(?:s|ed|ing)?|unpublish(?:es|ed|ing)?|unlist(?:s|ed|ing)?|hid(?:e|es|ing|den)|` +
    String.raw`freez(?:e|es|ing)|frozen?|ban(?:s|ned|ning)?|den(?:y|ies|ied|ying)|withdraw(?:s|n|ing)?|paus(?:e|es|ed|ing)|` +
    String.raw`terminat(?:e|es|ed|ing)|discontinu(?:e|es|ed|ing)|turn(?:s|ed|ing)? off|switch(?:es|ed|ing)? off|` +
    String.raw`shut(?:s|ting)? down|opt(?:s|ed|ing)? out|no longer|not|never|don't|doesn't|won't|cannot|can't)\b`,
  "i",
);

export type Misfit =
  | { kind: "work" }
  | { kind: "price"; stated: Price }
  | { kind: "prices"; prices: Price[] }
  | { kind: "recurring"; terms: string };

/**
 * Whether an approval fits a line: it must name the line's work; if the line
 * states a price, it must be exactly one price, the approved one; and the line
 * must not make it recur (the client approved an amount, not a subscription).
 * null means it fits.
 */
export function approvalMisfit(
  lineText: string,
  approval: { work: string; amount: number; currency: string },
): Misfit | null {
  // Every piece of work in the line must be the approved work: editing the
  // listing does not pay for deleting it, even on the same line.
  if (!splitTasks(lineText).every((task) => coversWork(approval.work, task))) return { kind: "work" };
  // Nor for undoing it: "Disable editing of the Google listing" names the
  // approved work's words but asks for the opposite. (A list of reversing
  // words, not an understanding of negation.)
  if (REVERSING.test(lineText) && !REVERSING.test(approval.work)) return { kind: "work" };
  const prices = statedPrices(lineText);
  if (prices.length > 1) return { kind: "prices", prices };
  const stated = prices[0];
  if (stated && (stated.currency !== approval.currency || stated.amount !== approval.amount)) {
    return { kind: "price", stated };
  }
  const terms = recurringTerms(lineText) ?? unpinnedMoney(lineText);
  if (terms) return { kind: "recurring", terms };
  return null;
}
