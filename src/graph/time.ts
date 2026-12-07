// All times are stored as CypherDateTime in UTC. A JS Date is refused by
// Relate on purpose (its UTC/local reading is ambiguous), so ISO strings are
// converted here and nowhere else.
import { CypherDateTime } from "@relate/relate";

const ISO_UTC = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})Z$/;

export function dt(iso: string): CypherDateTime {
  const m = ISO_UTC.exec(iso);
  if (!m) throw new Error(`Expected a UTC timestamp like 2026-07-12T16:40:00Z, got "${iso}"`);
  const [, y, mo, d, h, mi, s] = m.map(Number) as [number, number, number, number, number, number, number];
  return new CypherDateTime(y, mo, d, h, mi, s, 0, 0);
}

function pad(n: number | bigint, width = 2): string {
  return String(n).padStart(width, "0");
}

export function iso(v: unknown): string {
  if (v instanceof CypherDateTime) {
    if (Number(v.offsetSeconds) !== 0) throw new Error("Only UTC datetimes are stored");
    return `${pad(v.year, 4)}-${pad(v.month)}-${pad(v.day)}T${pad(v.hour)}:${pad(v.minute)}:${pad(v.second)}Z`;
  }
  if (typeof v === "string" && ISO_UTC.test(v)) return v;
  throw new Error(`Not a stored datetime: ${String(v)}`);
}

/** "2026-07-12T16:40:00Z" -> "2026-07-12" */
export function day(isoString: string): string {
  return isoString.slice(0, 10);
}

/** A moment typed by a person: a plain day (the end of that day, UTC) or a full UTC timestamp. */
export function asOfInput(text: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return `${text}T23:59:59Z`;
  if (ISO_UTC.test(text)) return text;
  throw new Error(`Give the moment as a day or a UTC timestamp, like 2026-09-01 or 2026-09-01T16:40:00Z (got "${text}").`);
}
