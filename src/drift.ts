import type { ContractDoc, IntentNode } from "./server/api.ts";
import { EFFECTS } from "./types.ts";
import type { ContractDerived, ExportInfo } from "./types.ts";

/** Authored fields the extractor checks against derived fields (SPEC §5.4). */
export const DRIFT_FIELDS = ["effects_declared", "exports_declared", "enforced_by"] as const;
export type DriftField = (typeof DRIFT_FIELDS)[number];

/**
 * Authored fields an agent may propose a change to with `stage_diff` (SPEC §7.2):
 * declared effects, and the Intent Nodes and invariants a contract lists. Exports follow
 * the code, so changing `exports_declared` waits for top-down code changes (§7.5).
 */
export const AGENT_FIELDS = ["effects_declared", "intent", "invariants", "locked"] as const;
export type AgentField = (typeof AGENT_FIELDS)[number];
export type DiffField = DriftField | AgentField;

/**
 * Key in `effects_declared` for effects no exported function has: top-level code and
 * exported values (`export const loader = new DataLoader(batch)`).
 */
export const FILE_UNIT = "(file)";

const byVocabulary = (effects: Iterable<string>) => {
  const order = EFFECTS as ReadonlyArray<string>;
  return [...new Set(effects)].sort((a, b) => order.indexOf(a) - order.indexOf(b));
};

/**
 * The effects a file's `effects_declared` should hold: each exported function (or
 * method of an exported class) with its transitive effects, and `(file)` for the file's
 * other effects. Private functions are counted in the exported functions that reach
 * them. A barrel declares nothing for what it re-exports: the declaring file does.
 * `reexported(source)` returns the derived effects of a file this one re-exports from.
 */
export function unitEffects(
  derived: ContractDerived,
  reexported: (source: string) => Array<string> | undefined = () => undefined,
): Record<string, Array<string>> {
  const out: Record<string, Array<string>> = {};
  const covered = new Set<string>();
  for (const fn of derived.functions) {
    if (!fn.exported || fn.side_effects.length === 0) { continue; }
    out[fn.name] = byVocabulary(fn.side_effects);
    for (const e of fn.side_effects) { covered.add(e); }
  }
  for (const src of new Set(derived.exports.flatMap((e) => (e.reexported_from ? [e.reexported_from] : [])))) {
    for (const e of reexported(src) ?? []) { covered.add(e); }
  }
  const rest = derived.side_effects.filter((e) => !covered.has(e));
  if (rest.length > 0) { out[FILE_UNIT] = byVocabulary(rest); }
  return out;
}

/**
 * A proposed `+` / `−` change to one authored field of one Contract Node.
 * Drift diffs come from the extractor: they change the authored field to match the code.
 */
export interface StagedDiff {
  /** Stable id: the same drift always gets the same id. */
  id: string;
  /** Contract id, or for `enforced_by` the id of the Intent Node holding the invariant. */
  node: string;
  field: DiffField;
  /** For `effects_declared`: the exported function the effect belongs to, or `(file)`. For `enforced_by`: the invariant id. */
  unit?: string;
  /** For `enforced_by`: up to 3 test ids in the same test file that no invariant lists, closest first, e.g. the test after a rename. */
  candidates?: Array<string>;
  op: "add" | "remove";
  value: string;
  /** `extractor`: drift, recomputed on every read. `agent`: proposed with `stage_diff` and stored until Accept or Revert. */
  source: "extractor" | "agent";
  /** For an agent's diff: why it proposes the change. */
  rationale?: string;
  /**
   * Id of the request (an Intent Node) that was active when this diff was first seen,
   * or null when none was (SPEC §3.2.1). Set by the server, not by `computeDrift`.
   */
  request?: string | null;
  /**
   * True when reverting the diff (keeping the authored value) leaves the code breaking
   * its contract: an undeclared effect, an undeclared export, or a declared export that
   * the code no longer has. Removing an effect the code stopped doing breaks nothing.
   */
  breaks: boolean;
  /**
   * For an added effect: the call path from `unit` to the call that causes the effect
   * (`effect_paths`, SPEC §3.1.1), or the shortest path from any function in the file
   * for `(file)`. The last entry is the call site,
   * e.g. `Date.now() at src/x.ts:13`. One call site often adds the same effect to every
   * file that reaches it.
   *
   * `edge` is the call that is new: the step in `path` into the first function whose
   * accepted contract already declares the effect, e.g. `{from: "src/mcp/tools.ts#patchbayTools",
   * to: "src/intent.ts#setRequestStatus"}`. The site is often old code in another file;
   * the edge is where the change is. Missing when no function on the path declares the
   * effect, which means the whole path is new. The UI groups diffs by `edge`, else `site`.
   */
  cause?: { path: Array<string>; site: string; edge?: { from: string; to: string } };
}

export interface Drift {
  /** Diffs waiting for Accept or Revert. */
  staged: Array<StagedDiff>;
  /** Reverted diffs whose contradiction is still in the code. */
  broken: Array<StagedDiff>;
}

/** One line of `exports_declared`: `name(params): T` for functions, `<kind> name: T` otherwise. */
export function exportLine(e: ExportInfo): string {
  if (e.kind === "function" && e.signature) { return `${e.name}${e.signature}`; }
  if (e.signature) { return `${e.kind} ${e.name}: ${e.signature}`; }
  return `${e.kind} ${e.name}`;
}

export function declaredExports(exports: Array<ExportInfo>): Array<string> {
  return [...new Set(exports.map(exportLine))].sort();
}

export function diffId(node: string, field: DiffField, op: "add" | "remove", value: string, unit?: string): string {
  return `${node}|${field}${unit !== undefined ? `.${unit}` : ""}|${op === "add" ? "+" : "-"}|${value}`;
}

function setDiff(node: string, field: DriftField, authored: Array<string>, derived: Array<string>, removeBreaks: boolean, unit?: string) {
  const have = new Set(authored);
  const want = new Set(derived);
  const out: Array<StagedDiff> = [];
  const base = { node, field, ...(unit !== undefined ? { unit } : {}), source: "extractor" as const };
  for (const value of derived) {
    if (!have.has(value)) { out.push({ id: diffId(node, field, "add", value, unit), ...base, op: "add", value, breaks: true }); }
  }
  for (const value of authored) {
    if (!want.has(value)) { out.push({ id: diffId(node, field, "remove", value, unit), ...base, op: "remove", value, breaks: removeBreaks }); }
  }
  return out;
}

/** The shortest path from `unit` (any function for `(file)`) to a call that causes `effect`. */
function causeOf(c: ContractDoc, effect: string, unit: string, declares: Declares): StagedDiff["cause"] {
  let best: Array<string> | undefined;
  for (const fn of c.derived.functions) {
    if (unit !== FILE_UNIT && fn.name !== unit) { continue; }
    for (const p of fn.effect_paths) {
      if (p.effect === effect && p.path.length > 0 && (!best || p.path.length < best.length)) { best = p.path; }
    }
  }
  if (!best) { return undefined; }
  const path = best;
  const cause: NonNullable<StagedDiff["cause"]> = { path, site: path.at(-1) ?? "" };
  // The last entry is the call site, not a function.
  const at = path.findIndex((fn, i) => i > 0 && i < path.length - 1 && declares(fn, effect));
  if (at > 0) { cause.edge = { from: path[at - 1], to: path[at] }; }
  return cause;
}

/** Whether the accepted contract for `fn` (`src/x.ts#name`) declares `effect` for it. */
export type Declares = (fn: string, effect: string) => boolean;

/** `Declares` over a set of contracts. */
export function declaresIn(contracts: Array<ContractDoc>): Declares {
  const bySource = new Map(contracts.map((c) => [c.source, c]));
  return (fn, effect) => {
    const hash = fn.lastIndexOf("#");
    if (hash < 0) { return false; }
    return bySource.get(fn.slice(0, hash))?.effects_declared?.[fn.slice(hash + 1)]?.includes(effect) ?? false;
  };
}

/**
 * Drift diffs for one contract, before reverts are applied. `reexported` gives the
 * derived effects of files this one re-exports from (see `unitEffects`).
 */
export function contractDrift(
  c: ContractDoc,
  reexported?: (source: string) => Array<string> | undefined,
  declares: Declares = declaresIn([c]),
): Array<StagedDiff> {
  const declared = c.effects_declared ?? {};
  const derived = unitEffects(c.derived, reexported);
  const effects: Array<StagedDiff> = [];
  for (const unit of [...new Set([...Object.keys(derived), ...Object.keys(declared)])].sort()) {
    const diffs = setDiff(c.id, "effects_declared", declared[unit] ?? [], derived[unit] ?? [], false, unit);
    for (const d of diffs) {
      if (d.op !== "add") { continue; }
      const cause = causeOf(c, d.value, unit, declares);
      if (cause) { d.cause = cause; }
    }
    effects.push(...diffs);
  }
  return [...effects, ...setDiff(c.id, "exports_declared", c.exports_declared ?? [], declaredExports(c.derived.exports), true)];
}

/**
 * `enforced_by` drift (SPEC §6): a test id an invariant lists that the extractor no longer
 * finds is staged as `−`. Accept removes it from `enforced_by`; Revert keeps it, which
 * leaves the invariant claiming a test that does not exist, so it breaks the contract.
 * `testIds` is every test id the extractor found.
 */
export function intentDrift(nodes: Array<IntentNode>, testIds: Set<string>): Array<StagedDiff> {
  const listed = new Set(nodes.flatMap((n) => n.invariants.flatMap((i) => i.enforced_by)));
  const out: Array<StagedDiff> = [];
  for (const n of nodes) {
    for (const inv of n.invariants) {
      for (const test of inv.enforced_by) {
        if (testIds.has(test)) { continue; }
        const file = test.split(" > ")[0];
        const shared = (t: string) => {
          let i = 0;
          while (i < t.length && t[i] === test[i]) { i++; }
          return i;
        };
        const candidates = [...testIds]
          .filter((t) => t.startsWith(`${file} > `) && !listed.has(t))
          .sort((a, b) => shared(b) - shared(a) || a.localeCompare(b))
          .slice(0, 3);
        out.push({
          id: diffId(n.id, "enforced_by", "remove", test, inv.id),
          node: n.id,
          field: "enforced_by",
          unit: inv.id,
          op: "remove",
          value: test,
          source: "extractor",
          breaks: true,
          ...(candidates.length ? { candidates } : {}),
        });
      }
    }
  }
  return out;
}

/**
 * Compare every contract's authored fields to its derived fields. `reverted` holds ids
 * of diffs the user reverted: they leave `staged`, and the ones that break the contract
 * are listed in `broken`. `tests` is every test id the extractor found; without it, the
 * tests credited to some contract are used.
 */
export function computeDrift(contracts: Array<ContractDoc>, reverted: Set<string>, intent: Array<IntentNode> = [], tests?: Array<string>): Drift {
  const staged: Array<StagedDiff> = [];
  const broken: Array<StagedDiff> = [];
  const bySource = new Map(contracts.map((c) => [c.source, c]));
  const reexported = (src: string) => bySource.get(src)?.derived.side_effects;
  const testIds = new Set(tests ?? contracts.flatMap((c) => c.derived.tests));
  const declares = declaresIn(contracts);
  for (const d of [...contracts.flatMap((c) => contractDrift(c, reexported, declares)), ...intentDrift(intent, testIds)]) {
    if (!reverted.has(d.id)) { staged.push(d); }
    else if (d.breaks) { broken.push(d); }
  }
  return { staged, broken };
}

/**
 * One authored list after accepting `diffs` (all for the same node, field and unit).
 * Effects keep vocabulary order; export lines are sorted.
 */
export function applyDiffs(current: Array<string>, field: DiffField, diffs: Array<StagedDiff>): Array<string> {
  const next = new Set(current);
  for (const d of diffs) {
    if (d.op === "add") { next.add(d.value); }
    else { next.delete(d.value); }
  }
  return field === "effects_declared" ? byVocabulary(next) : field === "exports_declared" ? [...next].sort() : [...next];
}

/** `effects_declared` after accepting `diffs` for one node. Empty units are dropped. */
export function applyEffectDiffs(current: Record<string, Array<string>>, diffs: Array<StagedDiff>): Record<string, Array<string>> {
  const next: Record<string, Array<string>> = { ...current };
  for (const unit of new Set(diffs.map((d) => d.unit ?? FILE_UNIT))) {
    next[unit] = applyDiffs(next[unit] ?? [], "effects_declared", diffs.filter((d) => (d.unit ?? FILE_UNIT) === unit));
  }
  return Object.fromEntries(Object.keys(next).sort().filter((k) => next[k].length > 0).map((k) => [k, next[k]]));
}
