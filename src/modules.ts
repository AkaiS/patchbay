import type { ContractDoc, GraphEdge, NewCall } from "./server/api.ts";
import { EFFECTS } from "./types.ts";
import type { Effect, ExportKind, FunctionContract } from "./types.ts";

// The module model: which folders are modules, what each one's interface is, and the
// function-level call edges between files. The server (summaries) and the UI both read it.

/**
 * Directory tree over Contract Node sources. Directories that hold no Contract Nodes
 * and exactly one subdirectory (e.g. `packages/git` -> `packages/git/src`) are merged
 * into that subdirectory, so the canvas never shows a node that only wraps another.
 */
export interface Dir {
  path: string;
  /** Display label, e.g. `git/src` for a merged chain under `packages`. */
  label: string;
  parent: string | null;
  childDirs: Array<string>;
  /** Contract ids directly inside this directory. */
  files: Array<string>;
  depth: number;
}

export interface Tree {
  dirs: Map<string, Dir>;
  /** Contract id -> path of the (merged) directory that holds it. */
  fileDir: Map<string, string>;
  contracts: Map<string, ContractDoc>;
}

export const ROOT = "";

const baseName = (p: string) => p.slice(p.lastIndexOf("/") + 1);

const dirAt = (tree: Tree, path: string): Dir => {
  const dir = tree.dirs.get(path);
  if (!dir) { throw new Error(`expected a directory ${JSON.stringify(path)} in the tree`); }
  return dir;
};

const contractAt = (tree: Tree, id: string): ContractDoc => {
  const contract = tree.contracts.get(id);
  if (!contract) { throw new Error(`expected contract ${id} in the tree`); }
  return contract;
};

export function buildTree(contracts: Array<ContractDoc>): Tree {
  // Raw tree: every directory segment.
  const rawChildren = new Map<string, Set<string>>([[ROOT, new Set()]]);
  const rawFiles = new Map<string, Array<string>>([[ROOT, []]]);
  const childrenOf = (dir: string): Set<string> => {
    const children = rawChildren.get(dir);
    if (!children) { throw new Error(`expected raw directory ${JSON.stringify(dir)}`); }
    return children;
  };
  const filesOf = (dir: string): Array<string> => {
    const files = rawFiles.get(dir);
    if (!files) { throw new Error(`expected raw directory ${JSON.stringify(dir)}`); }
    return files;
  };
  const ensure = (dir: string) => {
    if (rawChildren.has(dir)) { return; }
    rawChildren.set(dir, new Set());
    rawFiles.set(dir, []);
    const parent = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : ROOT;
    ensure(parent);
    childrenOf(parent).add(dir);
  };
  for (const c of contracts) {
    const dir = c.source.includes("/") ? c.source.slice(0, c.source.lastIndexOf("/")) : ROOT;
    ensure(dir);
    filesOf(dir).push(c.id);
  }

  const dirs = new Map<string, Dir>();
  const fileDir = new Map<string, string>();

  const add = (rawPath: string, parent: string | null, labelPrefix: string, depth: number) => {
    let path = rawPath;
    let label = labelPrefix + (rawPath === ROOT ? "" : baseName(rawPath));
    // Merge pass-through chains (no files, one child directory). Root is never merged.
    while (path !== ROOT && filesOf(path).length === 0 && childrenOf(path).size === 1) {
      path = [...childrenOf(path)][0];
      label += "/" + baseName(path);
    }
    const dir: Dir = {
      path,
      label,
      parent,
      childDirs: [],
      files: [...filesOf(path)].sort(),
      depth,
    };
    dirs.set(path, dir);
    for (const id of dir.files) { fileDir.set(id, path); }
    for (const child of [...childrenOf(path)].sort()) {
      dir.childDirs.push(add(child, path, "", depth + 1));
    }
    return path;
  };
  add(ROOT, null, "", 0);

  return { dirs, fileDir, contracts: new Map(contracts.map((c) => [c.id, c])) };
}

export interface DirStats {
  files: number;
  exports: number;
  sideEffects: Array<Effect>;
  tests: number;
  untested: number;
}

/** Contract ids anywhere under a directory. */
export function filesUnder(tree: Tree, path: string): Array<string> {
  const dir = dirAt(tree, path);
  return [...dir.files, ...dir.childDirs.flatMap((c) => filesUnder(tree, c))];
}

/**
 * Folders that get their own purpose: every folder on the canvas except the root, with
 * at least two files under it. A one-file folder shows its file's purpose instead.
 */
export function summarizedModules(tree: Tree): Array<string> {
  return [...tree.dirs.keys()].filter((p) => p !== ROOT && filesUnder(tree, p).length >= 2);
}

export function dirStats(tree: Tree, path: string): DirStats {
  const ids = filesUnder(tree, path);
  const effects = new Set<string>();
  const tests = new Set<string>();
  let exports = 0;
  let untested = 0;
  for (const id of ids) {
    const d = contractAt(tree, id).derived;
    d.side_effects.forEach((e) => effects.add(e));
    d.tests.forEach((t) => tests.add(t));
    exports += d.exports.length;
    if (d.tests.length === 0) { untested++; }
  }
  return {
    files: ids.length,
    exports,
    sideEffects: EFFECTS.filter((e) => effects.has(e)),
    tests: tests.size,
    untested,
  };
}

// ---------------------------------------------------------------------------
// Module contracts

/** `packages/x/src/a.ts#name` -> [`packages/x/src/a.ts`, `name`]. */
export function splitId(id: string): [file: string, name: string] {
  const i = id.lastIndexOf("#");
  return [id.slice(0, i), id.slice(i + 1)];
}

function isUnder(file: string, dir: string): boolean {
  return dir === ROOT || file.startsWith(dir + "/");
}

export interface FunctionRef {
  id: string;
  contractId: string;
  source: string;
  fn: FunctionContract;
}

/** Every function contract in the repo, by id. */
export function functionIndex(tree: Tree): Map<string, FunctionRef> {
  const out = new Map<string, FunctionRef>();
  for (const c of tree.contracts.values()) {
    for (const fn of c.derived.functions) {
      const id = `${c.source}#${fn.name}`;
      out.set(id, { id, contractId: c.id, source: c.source, fn });
    }
  }
  return out;
}

export interface InterfaceEntry {
  /** `<declaring file>#<name>`. */
  id: string;
  source: string;
  name: string;
  kind: ExportKind;
  /** Function contract when the entry is a function. */
  fn?: FunctionContract;
  /** Source files outside the module that import this entry. */
  usedBy: Array<string>;
}

export interface ModuleContract {
  path: string;
  interface: Array<InterfaceEntry>;
  /**
   * When nothing in the repo imports from the module: functions exported by its `index`
   * file, which code outside the repo may call (e.g. a published package's entry point).
   */
  entryExports: Array<FunctionRef>;
  /** Functions under the module that are not in its interface. */
  internal: Array<FunctionRef>;
  files: number;
}

/**
 * A module's interface is what source files outside it import from it. Exports that
 * only files inside the module import are internal, like functions that are not exported.
 */
export function moduleContract(tree: Tree, fns: Map<string, FunctionRef>, path: string): ModuleContract {
  const users = new Map<string, Set<string>>();
  for (const c of tree.contracts.values()) {
    // The root has no outside, so its interface is empty.
    if (isUnder(c.source, path)) { continue; }
    for (const use of c.derived.uses) {
      const [file] = splitId(use);
      if (!isUnder(file, path)) { continue; }
      let by = users.get(use);
      if (!by) {
        by = new Set();
        users.set(use, by);
      }
      by.add(c.source);
    }
  }
  const entries: Array<InterfaceEntry> = [...users].map(([id, by]) => {
    const [source, name] = splitId(id);
    const contract = [...tree.contracts.values()].find((c) => c.source === source);
    const kind = contract?.derived.exports.find((e) => e.name === name)?.kind ?? "unknown";
    return { id, source, name, kind, fn: fns.get(id)?.fn, usedBy: [...by].sort() };
  });
  entries.sort((a, b) => b.usedBy.length - a.usedBy.length || a.name.localeCompare(b.name));

  // Methods of a class in the interface are part of the interface too.
  const ids = new Set(entries.map((e) => e.id));
  const inInterface = (ref: FunctionRef) => {
    if (ids.has(ref.id)) { return true; }
    const dot = ref.fn.name.indexOf(".");
    return dot > 0 && ref.fn.exported && ids.has(`${ref.source}#${ref.fn.name.slice(0, dot)}`);
  };
  const internal = [...fns.values()].filter((ref) => isUnder(ref.source, path) && !inInterface(ref));
  const entryExports =
    entries.length === 0 && path !== ROOT
      ? internal.filter((ref) => ref.fn.exported && /^index\.[cm]?tsx?$/.test(ref.source.slice(path.length + 1)))
      : [];
  return { path, interface: entries, entryExports, internal, files: filesUnder(tree, path).length };
}

export type FunctionStatus = "interface" | "exported" | "private";

/** Whether a function is in its folder's interface, exported but only used inside the folder, or not exported. */
export function functionStatus(contract: ModuleContract, ref: FunctionRef): FunctionStatus {
  if (!ref.fn.exported) { return "private"; }
  return contract.internal.some((r) => r.id === ref.id) ? "exported" : "interface";
}

/**
 * File-level call edges: one edge per (caller function, callee function) pair whose
 * functions are in different files. `aggregateEdges` then counts pairs per visible edge.
 * `newCalls` maps `<caller id>-><callee id>` to its new call (SPEC §4.4); its edge gets `new`.
 */
export function callEdges(tree: Tree, newCalls: Map<string, NewCall> = new Map()): Array<GraphEdge> {
  const idBySource = new Map([...tree.contracts.values()].map((c) => [c.source, c.id]));
  const out: Array<GraphEdge> = [];
  for (const c of tree.contracts.values()) {
    for (const fn of c.derived.functions) {
      for (const callee of fn.calls) {
        const [file] = splitId(callee);
        const to = idBySource.get(file);
        if (!to || file === c.source) { continue; }
        const fresh = newCalls.get(`${c.source}#${fn.name}->${callee}`);
        out.push({ kind: "calls", from: c.id, to, type_only: false, ...(fresh ? { new: fresh } : {}) });
      }
    }
  }
  return out;
}
