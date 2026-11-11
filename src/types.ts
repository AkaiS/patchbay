export const EFFECTS = [
  "db_read",
  "db_write",
  "net_out",
  "fs_read",
  "fs_write",
  "env_read",
  "process_spawn",
  "clock",
  "random",
] as const;

export type Effect = (typeof EFFECTS)[number];

export type ExportKind =
  | "function"
  | "class"
  | "type"
  | "interface"
  | "enum"
  | "const"
  | "namespace"
  | "unknown";

export interface ExportInfo {
  name: string;
  kind: ExportKind;
  signature?: string;
  side_effects?: Effect[];
  /** Repo-relative path of the file that declares this export, when it is re-exported. */
  reexported_from?: string;
}

export interface StateType {
  name: string;
  values: string[];
}

/** Derived fields of one Contract Node. Recomputed from source on every extraction. */
export interface ContractDerived {
  exports: ExportInfo[];
  imports: string[];
  external_imports: string[];
  side_effects: Effect[];
  state_types: StateType[];
  tests: string[];
  source_hash: string;
}

export interface FileExtraction {
  /** Repo-relative POSIX path of the source file. */
  source: string;
  derived: ContractDerived;
}

export interface ImportEdge {
  from: string;
  to: string;
  type_only: boolean;
}

export interface Extraction {
  root: string;
  files: FileExtraction[];
  edges: ImportEdge[];
  testFiles: string[];
  testCount: number;
}

export function sortEffects(effects: Iterable<Effect>): Effect[] {
  const set = new Set(effects);
  return EFFECTS.filter((e) => set.has(e));
}
