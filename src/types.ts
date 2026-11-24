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

export interface TypeField {
  name: string;
  type: string;
  optional: boolean;
}

export interface ParamInfo {
  name: string;
  type: string;
  optional: boolean;
  /** Properties of an object-typed parameter, one level deep. */
  fields?: TypeField[];
}

export interface EffectPath {
  effect: Effect;
  /** Function ids from this function to the call that causes the effect; the last entry is that call. */
  path: string[];
}

/** One named function's contract. Id: `<source path>#<name>`. */
export interface FunctionContract {
  name: string;
  exported: boolean;
  line: number;
  /** Last line of the declaration. */
  end_line: number;
  signature: string;
  params: ParamInfo[];
  returns: string;
  /** Properties of the return type (of `T` for `Promise<T>`), one level deep. */
  return_fields?: TypeField[];
  side_effects: Effect[];
  effect_paths: EffectPath[];
  /** Ids of project functions this function calls or passes on. */
  calls: string[];
  /** Ids of project functions that call this one; `<file>#(top level)` for module-level code. */
  called_by: string[];
  /** Hash of the function's own source text (first 16 hex digits of sha256). */
  source_hash: string;
}

/** Derived fields of one Contract Node. Recomputed from source on every extraction. */
export interface ContractDerived {
  /** Project symbols this file imports, as `<declaring file>#<name>`. */
  uses: string[];
  functions: FunctionContract[];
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
  /** Every test id found, including tests whose file credits no Contract Node. */
  testIds: string[];
  testCount: number;
}

export function sortEffects(effects: Iterable<Effect>): Effect[] {
  const set = new Set(effects);
  return EFFECTS.filter((e) => set.has(e));
}
