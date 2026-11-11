import type { ContractDoc, GraphEdge } from "../../src/server/api.ts";
import { EFFECTS, type Effect, type ExportKind, type FunctionContract } from "../../src/types.ts";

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
  childDirs: string[];
  /** Contract ids directly inside this directory. */
  files: string[];
  depth: number;
}

export interface Tree {
  dirs: Map<string, Dir>;
  /** Contract id -> path of the (merged) directory that holds it. */
  fileDir: Map<string, string>;
  contracts: Map<string, ContractDoc>;
}

export const ROOT = "";

export function buildTree(contracts: ContractDoc[]): Tree {
  // Raw tree: every directory segment.
  const rawChildren = new Map<string, Set<string>>([[ROOT, new Set()]]);
  const rawFiles = new Map<string, string[]>([[ROOT, []]]);
  const ensure = (dir: string) => {
    if (rawChildren.has(dir)) return;
    rawChildren.set(dir, new Set());
    rawFiles.set(dir, []);
    const parent = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : ROOT;
    ensure(parent);
    rawChildren.get(parent)!.add(dir);
  };
  for (const c of contracts) {
    const dir = c.source.includes("/") ? c.source.slice(0, c.source.lastIndexOf("/")) : ROOT;
    ensure(dir);
    rawFiles.get(dir)!.push(c.id);
  }

  const dirs = new Map<string, Dir>();
  const fileDir = new Map<string, string>();
  const baseName = (p: string) => p.slice(p.lastIndexOf("/") + 1);

  const add = (rawPath: string, parent: string | null, labelPrefix: string, depth: number) => {
    let path = rawPath;
    let label = labelPrefix + (rawPath === ROOT ? "" : baseName(rawPath));
    // Merge pass-through chains (no files, one child directory). Root is never merged.
    while (path !== ROOT && rawFiles.get(path)!.length === 0 && rawChildren.get(path)!.size === 1) {
      path = [...rawChildren.get(path)!][0];
      label += "/" + baseName(path);
    }
    const dir: Dir = {
      path,
      label,
      parent,
      childDirs: [],
      files: [...rawFiles.get(path)!].sort(),
      depth,
    };
    dirs.set(path, dir);
    for (const id of dir.files) fileDir.set(id, path);
    for (const child of [...rawChildren.get(path)!].sort()) {
      dir.childDirs.push(add(child, path, "", depth + 1));
    }
    return path;
  };
  add(ROOT, null, "", 0);

  return { dirs, fileDir, contracts: new Map(contracts.map((c) => [c.id, c])) };
}

export type VisibleNode =
  | { kind: "file"; key: string; id: string }
  | { kind: "dir"; key: string; path: string };

export const fileKey = (id: string) => `f:${id}`;
export const dirKey = (path: string) => `d:${path}`;

/** Nodes shown for a set of expanded directories. The root is always expanded. */
export function visibleNodes(tree: Tree, expanded: Set<string>): VisibleNode[] {
  const out: VisibleNode[] = [];
  const walk = (path: string) => {
    const dir = tree.dirs.get(path)!;
    for (const id of dir.files) out.push({ kind: "file", key: fileKey(id), id });
    for (const child of dir.childDirs) {
      if (expanded.has(child)) walk(child);
      else out.push({ kind: "dir", key: dirKey(child), path: child });
    }
  };
  walk(ROOT);
  return out;
}

/** Key of the visible node that represents a contract: itself, or its outermost collapsed ancestor. */
export function representative(tree: Tree, expanded: Set<string>, id: string): string {
  const chain: string[] = [];
  for (let p: string | null = tree.fileDir.get(id)!; p !== null && p !== ROOT; p = tree.dirs.get(p)!.parent) {
    chain.unshift(p);
  }
  for (const p of chain) if (!expanded.has(p)) return dirKey(p);
  return fileKey(id);
}

/**
 * Expand directories breadth-first while the number of visible nodes stays within `budget`.
 * Shallow directories are expanded before deep ones.
 */
export function defaultExpanded(tree: Tree, budget = 30): Set<string> {
  const expanded = new Set<string>([ROOT]);
  let count = visibleNodes(tree, expanded).length;
  let changed = true;
  while (changed) {
    changed = false;
    const candidates = visibleNodes(tree, expanded)
      .filter((n): n is Extract<VisibleNode, { kind: "dir" }> => n.kind === "dir")
      .map((n) => tree.dirs.get(n.path)!)
      .sort((a, b) => a.depth - b.depth || a.path.localeCompare(b.path));
    for (const dir of candidates) {
      // Opening a folder with a single item adds a frame around one card and shows nothing new.
      if (dir.files.length + dir.childDirs.length <= 1) continue;
      const next = count - 1 + dir.files.length + dir.childDirs.length;
      if (next <= budget) {
        expanded.add(dir.path);
        count = next;
        changed = true;
      }
    }
  }
  return expanded;
}

export interface AggregatedEdge {
  key: string;
  from: string;
  to: string;
  /** Number of file-level import edges this edge stands for. */
  count: number;
  /** True when every underlying import is type-only. */
  typeOnly: boolean;
}

/** Map file-level import edges onto visible nodes, merging duplicates and dropping self-loops. */
export function aggregateEdges(tree: Tree, expanded: Set<string>, edges: GraphEdge[]): AggregatedEdge[] {
  const out = new Map<string, AggregatedEdge>();
  for (const e of edges) {
    const from = representative(tree, expanded, e.from);
    const to = representative(tree, expanded, e.to);
    if (from === to) continue;
    const key = `${from}->${to}`;
    const agg = out.get(key);
    if (agg) {
      agg.count++;
      agg.typeOnly &&= e.type_only;
    } else {
      out.set(key, { key, from, to, count: 1, typeOnly: e.type_only });
    }
  }
  return [...out.values()];
}

export interface DirStats {
  files: number;
  exports: number;
  sideEffects: Effect[];
  tests: number;
  untested: number;
}

/** Contract ids anywhere under a directory. */
export function filesUnder(tree: Tree, path: string): string[] {
  const dir = tree.dirs.get(path)!;
  return [...dir.files, ...dir.childDirs.flatMap((c) => filesUnder(tree, c))];
}

export function dirStats(tree: Tree, path: string): DirStats {
  const ids = filesUnder(tree, path);
  const effects = new Set<string>();
  const tests = new Set<string>();
  let exports = 0;
  let untested = 0;
  for (const id of ids) {
    const d = tree.contracts.get(id)!.derived;
    d.side_effects.forEach((e) => effects.add(e));
    d.tests.forEach((t) => tests.add(t));
    exports += d.exports.length;
    if (d.tests.length === 0) untested++;
  }
  return {
    files: ids.length,
    exports,
    sideEffects: EFFECTS.filter((e) => effects.has(e)),
    tests: tests.size,
    untested,
  };
}

/** Keys of nodes one edge away from `key`, and keys of those edges. */
export function oneHop(edges: AggregatedEdge[], key: string): { nodes: Set<string>; edges: Set<string> } {
  const nodes = new Set<string>([key]);
  const edgeKeys = new Set<string>();
  for (const e of edges) {
    if (e.from === key || e.to === key) {
      nodes.add(e.from);
      nodes.add(e.to);
      edgeKeys.add(e.key);
    }
  }
  return { nodes, edges: edgeKeys };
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
  usedBy: string[];
}

export interface ModuleContract {
  path: string;
  interface: InterfaceEntry[];
  /**
   * When nothing in the repo imports from the module: functions exported by its `index`
   * file, which code outside the repo may call (e.g. a published package's entry point).
   */
  entryExports: FunctionRef[];
  /** Functions under the module that are not in its interface. */
  internal: FunctionRef[];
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
    if (isUnder(c.source, path)) continue;
    for (const use of c.derived.uses) {
      const [file] = splitId(use);
      if (!isUnder(file, path)) continue;
      if (!users.has(use)) users.set(use, new Set());
      users.get(use)!.add(c.source);
    }
  }
  const entries: InterfaceEntry[] = [...users].map(([id, by]) => {
    const [source, name] = splitId(id);
    const contract = [...tree.contracts.values()].find((c) => c.source === source);
    const kind = contract?.derived.exports.find((e) => e.name === name)?.kind ?? "unknown";
    return { id, source, name, kind, fn: fns.get(id)?.fn, usedBy: [...by].sort() };
  });
  entries.sort((a, b) => b.usedBy.length - a.usedBy.length || a.name.localeCompare(b.name));

  // Methods of a class in the interface are part of the interface too.
  const ids = new Set(entries.map((e) => e.id));
  const inInterface = (ref: FunctionRef) => {
    if (ids.has(ref.id)) return true;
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
  if (!ref.fn.exported) return "private";
  return contract.internal.some((r) => r.id === ref.id) ? "exported" : "interface";
}

/**
 * File-level call edges: one edge per (caller function, callee function) pair whose
 * functions are in different files. `aggregateEdges` then counts pairs per visible edge.
 */
export function callEdges(tree: Tree): GraphEdge[] {
  const idBySource = new Map([...tree.contracts.values()].map((c) => [c.source, c.id]));
  const out: GraphEdge[] = [];
  for (const c of tree.contracts.values()) {
    for (const fn of c.derived.functions) {
      for (const callee of fn.calls) {
        const [file] = splitId(callee);
        const to = idBySource.get(file);
        if (!to || file === c.source) continue;
        out.push({ kind: "calls", from: c.id, to, type_only: false });
      }
    }
  }
  return out;
}
