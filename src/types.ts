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
  side_effects?: Array<Effect>;
  /** Repo-relative path of the file that declares this export, when it is re-exported. */
  reexported_from?: string;
}

export interface StateType {
  name: string;
  values: Array<string>;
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
  fields?: Array<TypeField>;
}

export interface EffectPath {
  effect: Effect;
  /** Function ids from this function to the call that causes the effect; the last entry is that call. */
  path: Array<string>;
}

/** One named function's contract. Id: `<source path>#<name>`. */
export interface FunctionContract {
  name: string;
  exported: boolean;
  line: number;
  /** Last line of the declaration. */
  end_line: number;
  signature: string;
  params: Array<ParamInfo>;
  returns: string;
  /** Properties of the return type (of `T` for `Promise<T>`), one level deep. */
  return_fields?: Array<TypeField>;
  side_effects: Array<Effect>;
  effect_paths: Array<EffectPath>;
  /** Ids of project functions this function calls or passes on. */
  calls: Array<string>;
  /** Ids of project functions that call this one; `<file>#(top level)` for module-level code. */
  called_by: Array<string>;
  /** Hash of the function's own source text (first 16 hex digits of sha256). */
  source_hash: string;
}

/** Derived fields of one Contract Node. Recomputed from source on every extraction. */
export interface ContractDerived {
  /** Project symbols this file imports, as `<declaring file>#<name>`. */
  uses: Array<string>;
  functions: Array<FunctionContract>;
  exports: Array<ExportInfo>;
  imports: Array<string>;
  external_imports: Array<string>;
  side_effects: Array<Effect>;
  state_types: Array<StateType>;
  tests: Array<string>;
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
  files: Array<FileExtraction>;
  edges: Array<ImportEdge>;
  testFiles: Array<string>;
  /** Every test id found, including tests whose file credits no Contract Node. */
  testIds: Array<string>;
  testCount: number;
}

export function sortEffects(effects: Iterable<Effect>): Array<Effect> {
  const set = new Set(effects);
  return EFFECTS.filter((e) => set.has(e));
}
