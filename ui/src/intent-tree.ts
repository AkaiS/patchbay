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
export function nestingParents(nodes: Array<IntentNode>): Map<string, string | undefined> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = new Map<string, string | undefined>();
  for (const n of nodes) {
    const seen = new Set([n.id]);
    let ok = !!n.parent && byId.has(n.parent);
    for (let p = n.parent; ok && p; p = byId.get(p)?.parent) {
      if (seen.has(p)) { ok = false; }
      seen.add(p);
    }
    out.set(n.id, ok ? n.parent : undefined);
  }
  return out;
}

/** Nodes nested directly under each node id. */
export function childrenOf(nodes: Array<IntentNode>): Map<string, Array<IntentNode>> {
  const parents = nestingParents(nodes);
  const children = new Map<string, Array<IntentNode>>();
  for (const n of nodes) {
    const p = parents.get(n.id);
    if (p) { children.set(p, [...(children.get(p) ?? []), n]); }
  }
  return children;
}

/** Every node nested under `id`, at any depth. */
export function descendants(children: Map<string, Array<IntentNode>>, id: string): Array<IntentNode> {
  return (children.get(id) ?? []).flatMap((c) => [c, ...descendants(children, c.id)]);
}

/** The ids of `id` and every request nested under it: the requests whose diffs belong to it. */
export function requestsUnder(nodes: Array<IntentNode>, id: string): Set<string> {
  const self = nodes.find((n) => n.id === id);
  const under = descendants(childrenOf(nodes), id).filter((n) => n.kind === "request");
  return new Set([...(self?.kind === "request" ? [id] : []), ...under.map((n) => n.id)]);
}

/** Staged and broken diffs that belong to the Intent Node `id` (through its requests). */
export function diffsUnder(nodes: Array<IntentNode>, diffs: Array<StagedDiff>, id: string): Array<StagedDiff> {
  const reqs = requestsUnder(nodes, id);
  return diffs.filter((d) => d.request && reqs.has(d.request));
}

/** Request colors: distinct hues that read on the dark canvas. */
const COLORS = ["#7c9cff", "#f0a35e", "#5fd0a8", "#e879c6", "#e4d35b", "#5cc8e8", "#b38cff", "#ff7f7f"];

/**
 * One color per request, so diffs from the same request match across cards. Requests are
 * colored newest first, so the requests you are working on now never share a color.
 */
export function requestColors(nodes: Array<IntentNode>): Map<string, string> {
  const reqs = nodes.filter((n) => n.kind === "request").sort((a, b) => (b.created ?? "").localeCompare(a.created ?? ""));
  return new Map(reqs.map((n, i) => [n.id, COLORS[i % COLORS.length]]));
}

/** Why a Contract Node links to an Intent Node (SPEC §4.1 cross-layer badges). */
export type LinkVia = "intent" | "invariant" | "request";

export interface CrossLink {
  node: IntentNode;
  via: LinkVia;
}

/**
 * Cross-layer links between Contract Nodes and Intent Nodes, both ways:
 * - `intent`: the contract's `intent` lists the node.
 * - `invariant`: the contract's `invariants` lists an invariant the node holds.
 * - `request`: a staged diff on the contract came from the request.
 * `toIntent` is keyed by contract id; `toContract` by Intent Node id, giving contract ids.
 */
export function crossLinks(
  contracts: Array<{ id: string; intent?: Array<string>; invariants?: Array<string> }>,
  nodes: Array<IntentNode>,
  diffs: Array<StagedDiff>,
): { toIntent: Map<string, Array<CrossLink>>; toContract: Map<string, Set<string>> } {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const holder = new Map<string, IntentNode>();
  for (const n of nodes) { for (const inv of n.invariants) { holder.set(inv.id, n); } }
  const toIntent = new Map<string, Array<CrossLink>>();
  const toContract = new Map<string, Set<string>>();
  const add = (contract: string, node: IntentNode | undefined, via: LinkVia) => {
    if (!node) { return; }
    const list = toIntent.get(contract) ?? [];
    if (list.some((l) => l.node.id === node.id && l.via === via)) { return; }
    toIntent.set(contract, [...list, { node, via }]);
    toContract.set(node.id, (toContract.get(node.id) ?? new Set()).add(contract));
  };
  for (const c of contracts) {
    for (const id of c.intent ?? []) { add(c.id, byId.get(id), "intent"); }
    for (const id of c.invariants ?? []) { add(c.id, holder.get(id), "invariant"); }
  }
  for (const d of diffs) { if (d.request) { add(d.node, byId.get(d.request), "request"); } }
  return { toIntent, toContract };
}

/** Build state of a source doc's section, from its status line (SPEC §3.2 Status lines). */
export type SectionStatus = "built" | "partly" | "not-built";

/**
 * The status line that starts a section's text: `**Status:** Built.`, `**Status:** Partly
 * built. Not built: …` or `**Status:** Not built.` Returns the state and the rest of the line,
 * or null for a section without one.
 */
export function sectionStatus(text: string): { status: SectionStatus; note: string } | null {
  const m = text.trimStart().match(/^\*\*Status:\*\*\s*(Built|Partly built|Not built)\.?[ \t]*([^\n]*)/i);
  if (!m) { return null; }
  const word = m[1].toLowerCase();
  return { status: word === "built" ? "built" : word === "partly built" ? "partly" : "not-built", note: m[2].trim() };
}
