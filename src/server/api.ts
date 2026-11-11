import type { ContractDerived } from "../types.ts";

/** One Contract Node as read from `.topology/contracts/*.contract.toml`. */
export interface ContractDoc {
  id: string;
  source: string;
  title: string;
  purpose: string;
  side_effects_declared: string[];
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
}

/** Response of `GET /api/raw?id=<contract id>&kind=contract|source`. */
export interface RawPayload {
  path: string;
  text: string;
}
