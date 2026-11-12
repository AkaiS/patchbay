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
  pending: string[];
  /** Overridden summaries whose basis changed: the user's text may be out of date. */
  stale: string[];
  worker: "idle" | "running" | "no-login" | "paused" | "error" | "off";
  error?: string;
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
  intent: string[];
  /** Summarized purposes: `"(file)"` for the file, function names for functions. */
  summaries?: Record<string, Summary>;
  side_effects_declared: string[];
  /** Accepted export lines (`exportLine` in src/drift.ts). */
  exports_declared: string[];
  invariants: string[];
  derived: ContractDerived;
  /** Path of the contract file relative to the repo root. */
  contract_file: string;
}

export interface GraphEdge {
  kind: "imports" | "calls";
  from: string;
  to: string;
  type_only: boolean;
}

/** Response of `GET /api/graph`. */
export interface GraphPayload {
  root: string;
  name: string;
  contracts: ContractDoc[];
  edges: GraphEdge[];
  /** Drift between authored and derived fields. */
  drift: Drift;
  /** Sources of contract files whose source file no longer exists. Not in `contracts`. */
  stale: string[];
  summaries: SummaryState;
}

/** Body of `POST /api/diffs/accept` and `POST /api/diffs/revert`. */
export interface DiffAction {
  ids: string[];
}

/** Server-sent event on `GET /api/events`. */
export type ServerEvent =
  | { type: "extracting" }
  | { type: "updated"; at: string; ms: number; changed: string[] }
  | { type: "error"; message: string }
  | { type: "summaries"; pending: number; worker: SummaryState["worker"] };

/** Response of `GET /api/raw?id=<contract id>&kind=contract|source`. */
export interface RawPayload {
  path: string;
  text: string;
}
