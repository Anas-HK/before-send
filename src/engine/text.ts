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

const CURRENCY: Record<string, string> = { $: "USD", "€": "EUR", "£": "GBP" };
const AMOUNT = String.raw`(\d[\d,]*(?:\.\d+)?)`;
const PRICE = new RegExp(
  String.raw`\b(USD|EUR|GBP)\s*${AMOUNT}|${AMOUNT}\s*(USD|EUR|GBP)\b|([$€£])\s*${AMOUNT}`,
  "i",
);

/** A price written in the line ("USD 2500", "$250", "250 EUR"), or null. Hours are not a price. */
export function statedPrice(text: string): { currency: string; amount: number } | null {
  const m = PRICE.exec(text);
  if (!m) return null;
  const [, codeA, amountA, amountB, codeB, symbol, amountC] = m;
  const currency = (codeA ?? codeB)?.toUpperCase() ?? CURRENCY[symbol!]!;
  const amount = Number((amountA ?? amountB ?? amountC)!.replace(/,/g, ""));
  return { currency, amount };
}

/**
 * Whether an approval fits a line: it must name the line's work, and if the
 * line states a price, it must be the approved one. null means it fits.
 */
export function approvalMisfit(
  lineText: string,
  approval: { work: string; amount: number; currency: string },
): { kind: "work" } | { kind: "price"; stated: { currency: string; amount: number } } | null {
  if (!coversWork(approval.work, lineText)) return { kind: "work" };
  const stated = statedPrice(lineText);
  if (stated && (stated.currency !== approval.currency || stated.amount !== approval.amount)) {
    return { kind: "price", stated };
  }
  return null;
}
