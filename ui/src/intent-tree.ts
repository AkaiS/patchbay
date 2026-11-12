import type { StagedDiff } from "../../src/drift.ts";
import type { IntentNode } from "../../src/server/api.ts";

/**
 * Intent Nodes as a tree (SPEC §3.2: nested by `parent`) and the staged diffs under each
 * node. Shared by the Intent tab, the Staged list and the Contract canvas.
 */

/**
 * The parent each node is nested under, or none: a node whose parent is missing, or whose
 * parents lead back to it, is shown at the top level (readIntent reports it).
 */
export function nestingParents(nodes: IntentNode[]): Map<string, string | undefined> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = new Map<string, string | undefined>();
  for (const n of nodes) {
    const seen = new Set([n.id]);
    let ok = !!n.parent && byId.has(n.parent);
    for (let p = n.parent; ok && p; p = byId.get(p)?.parent) {
      if (seen.has(p)) ok = false;
      seen.add(p);
    }
    out.set(n.id, ok ? n.parent : undefined);
  }
  return out;
}

/** Nodes nested directly under each node id. */
export function childrenOf(nodes: IntentNode[]): Map<string, IntentNode[]> {
  const parents = nestingParents(nodes);
  const children = new Map<string, IntentNode[]>();
  for (const n of nodes) {
    const p = parents.get(n.id);
    if (p) children.set(p, [...(children.get(p) ?? []), n]);
  }
  return children;
}

/** Every node nested under `id`, at any depth. */
export function descendants(children: Map<string, IntentNode[]>, id: string): IntentNode[] {
  return (children.get(id) ?? []).flatMap((c) => [c, ...descendants(children, c.id)]);
}

/** The ids of `id` and every request nested under it: the requests whose diffs belong to it. */
export function requestsUnder(nodes: IntentNode[], id: string): Set<string> {
  const self = nodes.find((n) => n.id === id);
  const under = descendants(childrenOf(nodes), id).filter((n) => n.kind === "request");
  return new Set([...(self?.kind === "request" ? [id] : []), ...under.map((n) => n.id)]);
}

/** Staged and broken diffs that belong to the Intent Node `id` (through its requests). */
export function diffsUnder(nodes: IntentNode[], diffs: StagedDiff[], id: string): StagedDiff[] {
  const reqs = requestsUnder(nodes, id);
  return diffs.filter((d) => d.request && reqs.has(d.request));
}

/** Request colors: distinct hues that read on the dark canvas. */
const COLORS = ["#7c9cff", "#f0a35e", "#5fd0a8", "#e879c6", "#e4d35b", "#5cc8e8", "#b38cff", "#ff7f7f"];

/**
 * One color per request, so diffs from the same request match across cards. Requests are
 * colored newest first, so the requests you are working on now never share a color.
 */
export function requestColors(nodes: IntentNode[]): Map<string, string> {
  const reqs = nodes.filter((n) => n.kind === "request").sort((a, b) => (b.created ?? "").localeCompare(a.created ?? ""));
  return new Map(reqs.map((n, i) => [n.id, COLORS[i % COLORS.length]]));
}
