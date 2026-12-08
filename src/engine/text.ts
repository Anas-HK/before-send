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

function startsTask(piece: string): boolean {
  const [first, second] = words(piece);
  if (!first) return false;
  if (TASK_VERBS.has(first)) return true;
  return NOUN_OR_VERB.has(first) && second !== undefined && OBJECT_START.has(second);
}
const JOINER = /\s*;\s*|\s+\+\s+|\s+&\s+|,\s+|\s+(?:and|plus|then|as well as)\s+/i;

/**
 * The separate pieces of work in a line. "Adjust Design v4 spacing and build
 * a new booking system" is two tasks; "Adjust spacing and alignment on Design
 * v4" is one. A word-level rule, not an understanding of the sentence: when
 * it splits a line that is really one task, the answer is ASK, never a charge.
 */
export function splitTasks(text: string): string[] {
  const tasks: string[] = [];
  let rest = text.trim();
  let joiner = "";
  while (rest) {
    const m = JOINER.exec(rest);
    const piece = (m ? rest.slice(0, m.index) : rest).trim();
    if (piece && tasks.length > 0 && !startsTask(piece)) {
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
const AMOUNT = String.raw`(\d[\d,]*(?:\.\d+)?)`;
// A three-letter code before or after an amount, or a currency symbol before it.
const PRICES = new RegExp(
  String.raw`\b([A-Za-z]{3})\s*${AMOUNT}|${AMOUNT}\s*([A-Za-z]{3})\b|([$€£¥₹])\s*${AMOUNT}`,
  "g",
);

export interface Price {
  currency: string;
  amount: number;
}

/**
 * Every price written in the line: "USD 2500", "$250", "250 EUR", and any
 * other currency in capitals ("CAD 2500"). Hours are not a price, and a
 * lowercase word before a number ("for 250") is not a currency.
 */
export function statedPrices(text: string): Price[] {
  const out: Price[] = [];
  for (const m of text.matchAll(PRICES)) {
    const [, codeA, amountA, amountB, codeB, symbol, amountC] = m;
    const code = codeA ?? codeB;
    let currency: string;
    if (code) {
      if (!KNOWN_CODES.has(code.toUpperCase()) && code !== code.toUpperCase()) continue;
      currency = code.toUpperCase();
    } else {
      currency = CURRENCY[symbol!]!;
    }
    out.push({ currency, amount: Number((amountA ?? amountB ?? amountC)!.replace(/,/g, "")) });
  }
  return out;
}

/** The first price written in the line, or null. */
export function statedPrice(text: string): Price | null {
  return statedPrices(text)[0] ?? null;
}

const RECURRING =
  /\b(?:per|a|an|each|every)\s+(?:hour|day|week|month|quarter|year)s?\b|\b(?:hourly|daily|weekly|monthly|quarterly|yearly|annually|annual)\b|\/\s*(?:h|hr|hour|day|wk|week|mo|month|qtr|quarter|yr|year)\b/i;

/** Words that make a price recur ("per month", "monthly", "/mo"), or null. */
export function recurringTerms(text: string): string | null {
  return RECURRING.exec(text)?.[0] ?? null;
}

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
  if (!coversWork(approval.work, lineText)) return { kind: "work" };
  const prices = statedPrices(lineText);
  if (prices.length > 1) return { kind: "prices", prices };
  const stated = prices[0];
  if (stated && (stated.currency !== approval.currency || stated.amount !== approval.amount)) {
    return { kind: "price", stated };
  }
  const terms = recurringTerms(lineText);
  if (terms) return { kind: "recurring", terms };
  return null;
}
