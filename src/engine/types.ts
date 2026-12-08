export type Authority =
  | "CLIENT_ACCEPTED"
  | "AGENCY_SENT"
  | "CLIENT_REQUEST"
  | "AGENCY_DRAFT"
  | "INTERNAL";

export const AUTHORITY_RANK: Record<Authority, number> = {
  CLIENT_ACCEPTED: 5,
  AGENCY_SENT: 4,
  CLIENT_REQUEST: 3,
  AGENCY_DRAFT: 2,
  INTERNAL: 1,
};

export type Effect =
  | "NO_CHARGE"
  | "INCLUDED"
  | "EXCLUDED"
  | "LIMIT"
  | "PRICED"
  | "CHARGE_INTENT"
  | "CLAIM_INCLUDED";

export type ChangeKind = "design_tweak" | "new_feature" | "backend" | "revision";

export interface SourceRef {
  messageId: string;
  at: string;
  channel: string;
  status: string;
  speaker: string;
  side: "client" | "agency";
  text: string;
  quoteStart: number;
  quoteEnd: number;
}

export interface ConditionRef {
  id: string;
  /** Phrased so "Has <label>?" reads naturally: "the client approved the SMS quote (Q-3)". */
  label: string;
  state: "satisfied" | "pending" | "failed";
  linkId: string;
  /** The SATISFIED_BY or FAILED_BY link that settled it, and the message it points to. */
  settled?: { linkId: string; messageId: string };
  /** The promise states a condition that no REQUIRES link records; label holds its words. */
  unlinked?: boolean;
}

export interface Ev {
  commitmentId: string;
  effect: Effect;
  authority: Authority;
  covers: string[];
  at: string;
  quote: string;
  source: SourceRef;
  /** accepted: the link that makes an agreement clause client-accepted. */
  links: { about: string; from: string; accepted?: string };
  conditions: ConditionRef[];
  /** Set when an accepted change dated on or before the check date replaced it. */
  supersededAt?: string;
  supersededBy?: string;
  /** Capabilities an exclusion or limit forbids, e.g. ["write_external"]. */
  forbids?: string[];
  /** The words of the promise that state its condition, if it has one. */
  conditionText?: string;
}

export interface Candidate {
  deliverableId: string;
  deliverableName: string;
  viaAlias: string;
  linkId: string;
}

export interface AliasVia {
  aliasId: string;
  aliasText: string;
  linkId: string;
}

export type Resolution =
  | { kind: "one"; deliverableId: string; deliverableName: string; via: AliasVia[] }
  | { kind: "ambiguous"; candidates: Candidate[] }
  | { kind: "unlinked"; phrase: string; aliasId: string; candidates: Candidate[] }
  | { kind: "none"; candidates: Candidate[] }
  /** The line holds more than one piece of work, and they are not all about one item. */
  | { kind: "several"; tasks: { text: string; item: string | null }[]; candidates: Candidate[] };

export interface QuoteLineIn {
  id: string;
  n: number;
  text: string;
  changeKind: ChangeKind;
  hours: number;
  touches: string[];
}

export interface PolicyIn {
  id: string;
  text: string;
  maxHours: number;
  kinds: string[];
  linkId: string;
}

export interface ApprovalIn {
  id: string;
  state: "approved" | "pending";
  /** The work the client approved, in the client's own words, e.g. "listing editing". */
  work: string;
  amount: number;
  currency: string;
  at: string;
  linkId: string;
  quote?: string;
  messageId?: string;
  speaker?: string;
}

export interface EvidenceBundle {
  line: QuoteLineIn;
  asOf: string;
  resolution: Resolution;
  evidence: Ev[];
  policies: PolicyIn[];
  approvals: ApprovalIn[];
  /** Approvals an earlier line of the same quote already charges against: one approval pays once. */
  usedApprovals?: { id: string; line: number }[];
}

export type CommittedVerdict =
  | "PRICED"
  | "INCLUDED"
  | "CONFLICT"
  | "CONDITIONAL"
  | "NEW_WORK_AFFIRMED"
  | "NONE_FOUND";

export type AuthorisedKind =
  | "NOT_NEEDED"
  | "POLICY"
  | "PRICE_APPROVED"
  | "PRICE_APPROVAL_PENDING"
  | "APPROVAL_MISMATCH"
  | "OWNER_RULING_NEEDED";

/** An approval for the item that does not fit the line: other work, or another price. */
export interface ApprovalMisfit {
  approval: ApprovalIn;
  /**
   * other work; another price; more than one price; a recurring price; or
   * already charged by an earlier line of the quote.
   */
  kind: "work" | "price" | "prices" | "recurring" | "used";
  /** The price the line states, when it differs from the approved one. */
  stated?: { currency: string; amount: number };
  /** Every price the line states, when it states more than one. */
  prices?: { currency: string; amount: number }[];
  /** The words that make the line's price recur ("per month"). */
  terms?: string;
  /** The earlier line that already charges against this approval. */
  usedBy?: number;
}

export interface EvidenceNode {
  id: string;
  kind: string;
  label: string;
}

export interface EvidenceLink {
  id: string;
  type: string;
  from: string;
  to: string;
}

export interface EvidenceGraph {
  nodes: EvidenceNode[];
  links: EvidenceLink[];
}

export interface DecisiveLink {
  id: string;
  type: string;
  label: string;
}

export interface Verdict {
  lineId: string;
  n: number;
  text: string;
  changeKind: ChangeKind;
  hours: number;
  status: "FOUND" | "CONFLICT" | "UNRESOLVED";
  recommendation: "CHARGE" | "NO_CHARGE" | "ASK";
  resolution: Resolution;
  committed: {
    verdict: CommittedVerdict;
    supporting: Ev[];
    conflicting: Ev[];
    overridden: Ev[];
    outOfScope: Ev[];
  };
  authorised: { kind: AuthorisedKind; ref?: string; approval?: ApprovalIn; misfit?: ApprovalMisfit };
  question?: string;
  rulesFired: string[];
  decisiveLinks: DecisiveLink[];
}

// The quote's timeline: the checker run as of each moment a fact took effect.
export type FactKind = "name" | "commitment" | "agreement-sent" | "accepted" | "condition" | "approval";

export interface Fact {
  kind: FactKind;
  at: string;
  /** The message the fact comes from. */
  source: string;
  label: string;
  /** The items (deliverable ids) the fact is about. */
  items: string[];
}

export interface LineState {
  n: number;
  recommendation: Verdict["recommendation"];
  question?: string;
}

export interface Step {
  asOf: string;
  verdicts: LineState[];
}

export interface Change {
  n: number;
  from: Verdict["recommendation"];
  to: Verdict["recommendation"];
}

export interface TimelineEvent {
  at: string;
  facts: Fact[];
  /** Every line, as of this moment. */
  verdicts: LineState[];
  /** Lines whose answer, question or evidence changed at this moment. */
  changes: Change[];
}

export interface Timeline {
  quoteId: string;
  quoteAt: string;
  /** Just before the first fact. */
  start: Step;
  events: TimelineEvent[];
}

// Where a question stands: the replies after the message an ASK rests on.
export interface ThreadMessage {
  id: string;
  at: string;
  status: string;
  text: string;
  speaker: string;
  side: "client" | "agency";
}

export interface WhereItStands {
  /** The message the replies follow. */
  after: string;
  messages: ThreadMessage[];
  /** Who wrote last, and whether the client has replied. */
  summary: string;
}
