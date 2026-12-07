// The browser build has no native Relate package. The engine only needs one
// thing from it outside the store: the datetime value class used for query
// parameters (src/graph/time.ts). This is that class, with the same fields.
export class CypherDateTime {
  constructor(
    readonly year: number,
    readonly month: number,
    readonly day: number,
    readonly hour: number,
    readonly minute: number,
    readonly second: number,
    readonly nanosecond: number,
    readonly offsetSeconds: number,
  ) {}
}
