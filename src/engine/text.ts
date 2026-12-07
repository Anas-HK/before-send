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
  const terms = [...new Set(significantWords(text))].slice(0, 8);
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
