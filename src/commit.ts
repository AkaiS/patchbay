import type { AcceptedDiff, IntentNode } from "./server/api.ts";

/**
 * Commit contract (SPEC §7.5, step 1). A request's accepted diffs and the Intent Nodes
 * accepted under it are uncommitted until the request's `committed_at`, or until git has
 * committed their file as it is (`inGit`). Pure, so the UI
 * uses it too; the git side is in `git.ts`.
 */

/** Accepted diffs and Intent Nodes of a request that are newer than its last Commit contract. */
export function uncommitted(nodes: Array<IntentNode>, request: string): { diffs: Array<AcceptedDiff>; nodes: Array<IntentNode> } {
  const req = nodes.find((n) => n.id === request && n.kind === "request");
  if (!req) { return { diffs: [], nodes: [] }; }
  const since = req.committedAt ?? "";
  // A file git has committed as it is holds nothing uncommitted, e.g. a request committed by hand.
  return {
    diffs: req.inGit ? [] : (req.acceptedDiffs ?? []).filter((d) => d.at > since),
    nodes: nodes.filter((n) => n.request === request && !n.staged && !n.inGit && n.accepted !== undefined && n.accepted > since),
  };
}

/** True when a request has something uncommitted and nothing linked to it is still staged. */
export function commitReady(nodes: Array<IntentNode>, staged: Array<{ request?: string | null }>, request: string): boolean {
  const u = uncommitted(nodes, request);
  if (u.diffs.length + u.nodes.length === 0) { return false; }
  return !staged.some((d) => d.request === request) && !nodes.some((n) => n.staged && n.request === request);
}

/** Fields whose accepted agent diffs need code (SPEC §7.5): `intent` links need none. */
const CODE_FIELDS = new Set(["effects_declared", "invariants"]);

/**
 * Build (SPEC §7.5, step 2): the request's committed agent diffs that need code and that no
 * Build has finished yet. Extractor drift needs no build: the code already matches it.
 */
export function buildGoal(nodes: Array<IntentNode>, request: string): Array<AcceptedDiff> {
  const req = nodes.find((n) => n.id === request && n.kind === "request");
  if (!req?.committedAt) { return []; }
  const committedAt = req.committedAt;
  const built = req.builtAt ?? "";
  return (req.acceptedDiffs ?? []).filter((d) => d.source === "agent" && CODE_FIELDS.has(d.field) && d.at <= committedAt && d.at > built);
}

/**
 * Build (SPEC §7.5, step 2): tickets accepted under the request, committed, and accepted
 * after its last finished Build. A ticket is built from its words.
 */
export function buildTickets(nodes: Array<IntentNode>, request: string): Array<IntentNode> {
  const req = nodes.find((n) => n.id === request && n.kind === "request");
  if (!req?.committedAt) { return []; }
  const committedAt = req.committedAt;
  const built = req.builtAt ?? "";
  return nodes.filter((n) => n.kind === "ticket" && n.request === request && !n.staged && n.accepted !== undefined && n.accepted <= committedAt && n.accepted > built);
}

/** True when the request has committed agent diffs or tickets that no Build has finished. */
export function needsBuild(nodes: Array<IntentNode>, request: string): boolean {
  return buildGoal(nodes, request).length + buildTickets(nodes, request).length > 0;
}
