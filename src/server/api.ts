import type { Drift } from "../drift.ts";
import type { ContractDerived } from "../types.ts";

/** One Contract Node as read from `.topology/contracts/*.contract.toml`. */
export interface ContractDoc {
  id: string;
  source: string;
  title: string;
  purpose: string;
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
}

/** Body of `POST /api/diffs/accept` and `POST /api/diffs/revert`. */
export interface DiffAction {
  ids: string[];
}

/** Server-sent event on `GET /api/events`. */
export type ServerEvent =
  | { type: "extracting" }
  | { type: "updated"; at: string; ms: number; changed: string[] }
  | { type: "error"; message: string };

/** Response of `GET /api/raw?id=<contract id>&kind=contract|source`. */
export interface RawPayload {
  path: string;
  text: string;
}
