import type { Drift } from "../drift.ts";
import type { ContractDerived } from "../types.ts";

/** Key of a file's own purpose in a contract's `[summaries]` table; other keys are function names. */
export const FILE_KEY = "(file)";

/**
 * A summarized field (SPEC §3.1.2): written by a model from derived fields and linked
 * intent, rewritten when its basis changes, unless the user overrode it.
 */
export interface Summary {
  text: string;
  /** Hash of the inputs the text was written from. A different current hash queues an update. */
  basis: string;
  status: "unreviewed" | "confirmed" | "overridden";
}

/** State of the summary queue, in `GraphPayload.summaries`. */
export interface SummaryState {
  /** Module purposes, by module path. */
  modules: Record<string, Summary>;
  /** Target ids waiting for a summary: `fn:<source>#<name>`, `file:<source>`, `mod:<path>`. */
  pending: Array<string>;
  /** Overridden summaries whose basis changed: the user's text may be out of date. */
  stale: Array<string>;
  worker: "idle" | "running" | "no-login" | "paused" | "error" | "off";
  error?: string;
  /** Tokens used by every purpose call recorded for this repo. */
  usage: UsageTotals;
}

/** Token counts for purpose calls, from `.topology/.streams/summary-usage.jsonl`. */
export interface UsageCount {
  calls: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
  /** Claude Code's API-price estimate. A subscription is not billed this. */
  cost_usd: number;
  duration_ms: number;
}

export interface UsageTotals extends UsageCount {
  by_kind: Partial<Record<"function" | "file" | "module", UsageCount>>;
  /** Time of the first recorded call. */
  since?: string;
}

/** Body of `POST /api/summaries`. */
export interface SummaryAction {
  target: string;
  action: "confirm" | "override" | "regenerate";
  /** New text, for `override`. */
  text?: string;
}

/** One Contract Node as read from `.topology/contracts/*.contract.toml`. */
export interface ContractDoc {
  id: string;
  source: string;
  title: string;
  /** Ids of Intent Nodes (ADR, PRD, ticket) this contract comes from: why it exists. */
  intent: Array<string>;
  /** Summarized purposes: `"(file)"` for the file, function names for functions. */
  summaries?: Record<string, Summary>;
  /** Effects each exported function may have, by function name, plus `(file)`. */
  effects_declared: Record<string, Array<string>>;
  /** Accepted export lines (`exportLine` in src/drift.ts). */
  exports_declared: Array<string>;
  invariants: Array<string>;
  /** Code changes only contract-first (SPEC §3.1). Omitted when false. */
  locked?: boolean;
  derived: ContractDerived;
  /** Path of the contract file relative to the repo root. */
  contract_file: string;
}

export interface GraphEdge {
  kind: "imports" | "calls";
  from: string;
  to: string;
  type_only: boolean;
  /** For a call edge whose function pair is a new call (SPEC §4.4): that call. */
  new?: NewCall;
}

/** A call not yet committed (SPEC §4.4, new calls): function ids `<source path>#<name>`, in different files. */
export interface NewCall {
  from: string;
  to: string;
  /** The callee's `side_effects` (transitive): what the new call brings to the caller. */
  effects: Array<string>;
}

/** Response of `GET /api/graph`. */
export interface GraphPayload {
  root: string;
  name: string;
  contracts: Array<ContractDoc>;
  edges: Array<GraphEdge>;
  /** Every test id the extractor found, including tests that credit no Contract Node (SPEC §6.2). */
  tests: Array<string>;
  /** Drift between authored and derived fields. */
  drift: Drift;
  /** Call pairs the code has that the committed contract files do not (SPEC §4.4). Empty outside git. */
  newCalls: Array<NewCall>;
  /** Sources of contract files whose source file no longer exists. Not in `contracts`. */
  stale: Array<string>;
  summaries: SummaryState;
  /** Intent Nodes from `.topology/intent/`, and files there that could not be read. */
  intent: Array<IntentNode>;
  intentErrors: Array<{ file: string; message: string }>;
  /** Id of the request new staged diffs are linked to, or null. */
  activeRequest: string | null;
  /** The last `patchbay test` run, or null if it never ran (SPEC §6). */
  testResults: TestResults | null;
  /** True when the repo is in a git work tree, so Commit contract can run (SPEC §7.5). */
  git: boolean;
}

export type TestStatus = "passed" | "failed" | "skipped";

/** `.topology/.streams/test-results.json`, written by `patchbay test`. */
export interface TestResults {
  /** ISO time the run started. */
  ranAt: string;
  runner: "vitest" | "jest";
  /** By test id, `<file> > <describe> > ... > <it>`. */
  results: Record<string, { status: TestStatus; ms?: number; message?: string }>;
  /** Test files that failed to load, with the runner's error. */
  failedFiles: Record<string, string>;
}

/** A staged diff after Accept, kept in its request's frontmatter as `accepted_diffs`. */
export interface AcceptedDiff {
  /** Contract id, or for `enforced_by` the Intent Node holding the invariant. */
  node: string;
  field: string;
  unit?: string;
  op: "add" | "remove";
  value: string;
  /** ISO time it was accepted. */
  at: string;
  /** Who proposed it. Recorded from 2026-11-16; older entries have none. An agent's diff needs a Build (SPEC §7.5). */
  source?: "extractor" | "agent";
  /** An agent's reason for the diff. */
  rationale?: string;
}

export type IntentKind = "request" | "adr" | "prd" | "ticket" | "issue" | "invariant";

/** One Intent Node (SPEC §3.2), from `.topology/intent/<id>.<kind>.md`. */
export interface IntentNode {
  id: string;
  kind: IntentKind;
  title: string;
  /** Path relative to the repo root. */
  file: string;
  /** Markdown body. For a request: what the user asked, in their words. With `source`, the text of that file. */
  body: string;
  /** Repo-relative path of an existing doc this node stands for (a PRD written before Patchbay, say). Its text is the body. */
  source?: string;
  purpose?: string;
  chosen?: string;
  rejected: Array<string>;
  invariants: Array<{ id: string; rule: string; enforced_by: Array<string> }>;
  drop_dead?: string;
  /** Id of the Intent Node this one came from (a ticket's PRD, a request's ticket). The Intent tab nests it there. */
  parent?: string;
  /** With a `parent` that has a `source` doc: the heading it belongs under, e.g. "4.1" or "4.1 Layer tabs". */
  section?: string;
  /** Proposed and not yet accepted: listed in the Staged list. Accept clears it; Revert deletes the file. */
  staged?: boolean;
  /** Id of the request that was active when this node was written. */
  request?: string;
  /** ISO time a staged node was accepted. Set by Accept, cleared by Undo accept. */
  accepted?: string;
  /** Requests only. */
  status?: "open" | "done";
  /** Requests only: staged diffs linked to the request that were accepted, oldest first. */
  acceptedDiffs?: Array<AcceptedDiff>;
  /** ISO time, for requests. */
  created?: string;
  /** Requests only: ISO time of the last Commit contract (SPEC §7.5). Diffs accepted after it are uncommitted. */
  committedAt?: string;
  /**
   * Set by the server in a git repo: true when the node's file has no changes git has not
   * committed, so what it records (accepted diffs, an accept) is committed (SPEC §7.5).
   */
  inGit?: boolean;
  /** Requests only: ISO time the last Build finished its checks. Agent diffs accepted before it are built. */
  builtAt?: string;
}

/** Body of `POST /api/requests`: start a request and make it active. */
export interface StartRequest {
  title: string;
  text?: string;
}

/** Body of `POST /api/diffs/accept` and `POST /api/diffs/revert`. */
export interface DiffAction {
  ids: Array<string>;
}

/** Server-sent event on `GET /api/events`. */
/**
 * `running`: a turn is in progress. `checking`: Finish is running the checks (SPEC §7.3).
 * `awaiting_review`: the agent answered and the next message is the user's. `error`: the
 * last turn failed; the user can send another message.
 */
export type DiscussionState = "running" | "checking" | "awaiting_review" | "error";

export interface DiscussionMessage {
  role: "user" | "assistant" | "tool";
  text: string;
  at: string;
}

export interface Discussion {
  id: string;
  title: string;
  /** Bound nodes: Contract Node ids, source paths or Intent Node ids. */
  nodes: Array<string>;
  state: DiscussionState;
  error?: string;
  /** Agent SDK session, resumed by every turn after the first. */
  sessionId: string | null;
  /** The request Resolve links its proposals to, written when Resolve first runs, or in free mode at the first edit or proposal. */
  request?: string;
  /** Free mode (SPEC §7.3): the agent can change code as it talks. */
  free?: boolean;
  /** Free mode: repo-relative files the agent edited or wrote. */
  edited?: Array<string>;
  /** Touched nodes (SPEC §7.3): Contract Nodes the agent read with read_node, read_source or Read. */
  read?: Array<string>;
  /** Set by "Narrow to these": the next turn's prompt carries `read_node` of the new `nodes`. */
  narrowed?: boolean;
  /**
   * Locked Contract Nodes an edit was refused on (SPEC §3.1): the Discussion shows
   * "Waiting for contract" until the request has a committed agent diff on each.
   */
  waitingContract?: Array<string>;
  /** Free mode: the active request before the first edit made this Discussion's request active, restored by Finish and Clear. */
  previousActive?: string | null;
  /** Files Revert put back since the agent's last turn; its next prompt names them. */
  reverted?: Array<string>;
  /** The last run of Finish's checks. */
  checks?: Array<BuildCheck>;
  created: string;
  messages: Array<DiscussionMessage>;
}

/** Response of `GET /api/discussions`, newest first. */
export interface DiscussionsPayload {
  discussions: Array<Discussion>;
}

/**
 * A Build (SPEC §7.5, step 2): a code-change task that makes the code match a request's
 * committed agent diffs. `running` while the agent works, `checking` while Patchbay runs the
 * checks, then `done`; `proposed` when the agent staged a contract change instead; `error`
 * when a turn failed, the checks failed 3 times, or the user stopped it.
 */
export type BuildState = "running" | "checking" | "done" | "proposed" | "error";

/** One check Patchbay runs after the agent stops. */
export interface BuildCheck {
  name: "typecheck" | "tests" | "drift";
  ok: boolean;
  /** What failed, or a one-line summary when it passed. */
  output: string;
}

export interface Build {
  id: string;
  request: string;
  /** Set when a free-mode Discussion's Finish (SPEC §7.3) or `patchbay request done` on outside edits (§3.2.1) recorded the work. */
  source?: "discussion" | "outside";
  state: BuildState;
  error?: string;
  /** The committed agent diffs this build makes the code match. */
  goal: Array<AcceptedDiff>;
  /** Ids of the committed tickets this build makes the code do. */
  tickets?: Array<string>;
  /** Repo-relative files the agent edited or wrote. */
  edited: Array<string>;
  /** The last run of the checks. */
  checks?: Array<BuildCheck>;
  /** Check runs so far; at most 4 (the first, then 3 retries). */
  attempts: number;
  sessionId: string | null;
  created: string;
  messages: Array<DiscussionMessage>;
}

/** Response of `GET /api/builds`, newest first. */
export interface BuildsPayload {
  builds: Array<Build>;
}

export type ServerEvent =
  | { type: "extracting" }
  | { type: "updated"; at: string; ms: number; changed: Array<string> }
  | { type: "error"; message: string }
  | { type: "summaries"; pending: number; worker: SummaryState["worker"] }
  | { type: "discussions" }
  | { type: "builds" };

/** Response of `GET /api/raw?id=<contract id>&kind=contract|source`. */
export interface RawPayload {
  path: string;
  text: string;
}
