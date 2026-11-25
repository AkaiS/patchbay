import type { GraphEdge, NewCall } from "../../src/server/api.ts";
import { ROOT } from "../../src/modules.ts";
import type { Dir, Tree } from "../../src/modules.ts";

// Canvas view state over the module tree in `src/modules.ts`: which nodes are visible for
// a set of open folders, and how call edges map onto them.

export type VisibleNode =
  | { kind: "file"; key: string; id: string }
  | { kind: "dir"; key: string; path: string };

const dirAt = (tree: Tree, path: string): Dir => {
  const dir = tree.dirs.get(path);
  if (!dir) { throw new Error(`expected a directory ${JSON.stringify(path)} in the tree`); }
  return dir;
};

export const fileKey = (id: string) => `f:${id}`;
export const dirKey = (path: string) => `d:${path}`;

/** Nodes shown for a set of expanded directories. The root is always expanded. */
export function visibleNodes(tree: Tree, expanded: Set<string>): Array<VisibleNode> {
  const out: Array<VisibleNode> = [];
  const walk = (path: string) => {
    const dir = dirAt(tree, path);
    for (const id of dir.files) { out.push({ kind: "file", key: fileKey(id), id }); }
    for (const child of dir.childDirs) {
      if (expanded.has(child)) { walk(child); }
      else { out.push({ kind: "dir", key: dirKey(child), path: child }); }
    }
  };
  walk(ROOT);
  return out;
}

/** Key of the visible node that represents a contract: itself, or its outermost collapsed ancestor. */
export function representative(tree: Tree, expanded: Set<string>, id: string): string {
  const chain: Array<string> = [];
  const start = tree.fileDir.get(id);
  if (start === undefined) { throw new Error(`expected contract ${id} in the tree`); }
  for (let p: string | null = start; p !== null && p !== ROOT; p = dirAt(tree, p).parent) {
    chain.unshift(p);
  }
  for (const p of chain) { if (!expanded.has(p)) { return dirKey(p); } }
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
      .map((n) => dirAt(tree, n.path))
      .sort((a, b) => a.depth - b.depth || a.path.localeCompare(b.path));
    for (const dir of candidates) {
      // Opening a folder with a single item adds a frame around one card and shows nothing new.
      if (dir.files.length + dir.childDirs.length <= 1) { continue; }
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
  /** How many of the `count` pairs are new calls (SPEC §4.4). */
  fresh: number;
  /** Those new calls, with their effects. */
  newCalls: Array<NewCall>;
}

/** One new call for a tooltip: `src/a.ts#saveUser → src/b.ts#writeCache · fs_write` (SPEC §4.4). */
export function newCallLine(c: NewCall): string {
  return `${c.from} → ${c.to}${c.effects.length ? ` · ${c.effects.join(", ")}` : ""}`;
}

/** Map file-level import edges onto visible nodes, merging duplicates and dropping self-loops. */
export function aggregateEdges(tree: Tree, expanded: Set<string>, edges: Array<GraphEdge>): Array<AggregatedEdge> {
  const out = new Map<string, AggregatedEdge>();
  for (const e of edges) {
    const from = representative(tree, expanded, e.from);
    const to = representative(tree, expanded, e.to);
    if (from === to) { continue; }
    const key = `${from}->${to}`;
    const agg = out.get(key);
    if (agg) {
      agg.count++;
      agg.typeOnly &&= e.type_only;
      if (e.new) {
        agg.fresh++;
        agg.newCalls.push(e.new);
      }
    } else {
      out.set(key, { key, from, to, count: 1, typeOnly: e.type_only, fresh: e.new ? 1 : 0, newCalls: e.new ? [e.new] : [] });
    }
  }
  return [...out.values()];
}

/** Keys of nodes one edge away from `key`, and keys of those edges. */
export function oneHop(edges: Array<AggregatedEdge>, key: string): { nodes: Set<string>; edges: Set<string> } {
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

/**
 * The subgraph view's cards and edges: the `core` cards, plus every card one edge away
 * from any of them when `neighbors` is true, and every edge between two of those cards.
 * `edges` are file-level edges (`aggregateEdges` with every folder open).
 */
export function subgraph(
  edges: Array<AggregatedEdge>,
  core: Array<string>,
  neighbors: boolean,
  /** Files shown beside the core, faded like connected files (a Discussion's files it only read). */
  extra: Array<string> = [],
): { members: Set<string>; edges: Array<AggregatedEdge> } {
  const coreSet = new Set(core);
  const members = new Set([...core, ...extra]);
  if (neighbors) {
    for (const e of edges) {
      if (coreSet.has(e.from)) { members.add(e.to); }
      if (coreSet.has(e.to)) { members.add(e.from); }
    }
  }
  return { members, edges: edges.filter((e) => members.has(e.from) && members.has(e.to)) };
}
