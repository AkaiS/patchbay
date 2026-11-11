import type { ContractDoc } from "./server/api.ts";
import { EFFECTS, type ExportInfo } from "./types.ts";

/** Authored fields the extractor checks against derived fields (SPEC §5.4). */
export const DRIFT_FIELDS = ["side_effects_declared", "exports_declared"] as const;
export type DriftField = (typeof DRIFT_FIELDS)[number];

/**
 * A proposed `+` / `−` change to one authored field of one Contract Node.
 * Drift diffs come from the extractor: they change the authored field to match the code.
 */
export interface StagedDiff {
  /** Stable id: the same drift always gets the same id. */
  id: string;
  /** Contract id. */
  node: string;
  field: DriftField;
  op: "add" | "remove";
  value: string;
  source: "extractor";
  /**
   * True when reverting the diff (keeping the authored value) leaves the code breaking
   * its contract: an undeclared effect, an undeclared export, or a declared export that
   * the code no longer has. Removing an effect the code stopped doing breaks nothing.
   */
  breaks: boolean;
  /**
   * For an added effect: the call path from a function in this file to the call that
   * causes the effect (`effect_paths`, SPEC §3.1.1). The last entry is the call site,
   * e.g. `Date.now() at src/x.ts:13`. One call site often adds the same effect to every
   * file that reaches it, so the UI groups diffs by `cause.site`.
   */
  cause?: { path: string[]; site: string };
}

export interface Drift {
  /** Diffs waiting for Accept or Revert. */
  staged: StagedDiff[];
  /** Reverted diffs whose contradiction is still in the code. */
  broken: StagedDiff[];
}

/** One line of `exports_declared`: `name(params): T` for functions, `<kind> name: T` otherwise. */
export function exportLine(e: ExportInfo): string {
  if (e.kind === "function" && e.signature) return `${e.name}${e.signature}`;
  if (e.signature) return `${e.kind} ${e.name}: ${e.signature}`;
  return `${e.kind} ${e.name}`;
}

export function declaredExports(exports: ExportInfo[]): string[] {
  return [...new Set(exports.map(exportLine))].sort();
}

export function diffId(node: string, field: DriftField, op: "add" | "remove", value: string): string {
  return `${node}|${field}|${op === "add" ? "+" : "-"}|${value}`;
}

function setDiff(node: string, field: DriftField, authored: string[], derived: string[], removeBreaks: boolean) {
  const have = new Set(authored);
  const want = new Set(derived);
  const out: StagedDiff[] = [];
  for (const value of derived) {
    if (!have.has(value)) {
      out.push({ id: diffId(node, field, "add", value), node, field, op: "add", value, source: "extractor", breaks: true });
    }
  }
  for (const value of authored) {
    if (!want.has(value)) {
      out.push({ id: diffId(node, field, "remove", value), node, field, op: "remove", value, source: "extractor", breaks: removeBreaks });
    }
  }
  return out;
}

/** The shortest effect path from a function in `c` to a call that causes `effect`. */
function causeOf(c: ContractDoc, effect: string): StagedDiff["cause"] {
  let best: string[] | undefined;
  for (const fn of c.derived.functions) {
    for (const p of fn.effect_paths) {
      if (p.effect === effect && p.path.length > 0 && (!best || p.path.length < best.length)) best = p.path;
    }
  }
  return best ? { path: best, site: best[best.length - 1] } : undefined;
}

/** Drift diffs for one contract, before reverts are applied. */
export function contractDrift(c: ContractDoc): StagedDiff[] {
  const effects = setDiff(c.id, "side_effects_declared", c.side_effects_declared ?? [], c.derived.side_effects, false);
  for (const d of effects) {
    if (d.op !== "add") continue;
    const cause = causeOf(c, d.value);
    if (cause) d.cause = cause;
  }
  return [...effects, ...setDiff(c.id, "exports_declared", c.exports_declared ?? [], declaredExports(c.derived.exports), true)];
}

/**
 * Compare every contract's authored fields to its derived fields. `reverted` holds ids
 * of diffs the user reverted: they leave `staged`, and the ones that break the contract
 * are listed in `broken`.
 */
export function computeDrift(contracts: ContractDoc[], reverted: Set<string>): Drift {
  const staged: StagedDiff[] = [];
  const broken: StagedDiff[] = [];
  const bySource = new Map(contracts.map((c) => [c.source, c]));
  for (const c of contracts) {
    for (const d of contractDrift(c)) {
      // A barrel has no functions of its own: take the cause from a file it re-exports.
      if (d.field === "side_effects_declared" && d.op === "add" && !d.cause) {
        for (const src of new Set(c.derived.exports.flatMap((e) => (e.reexported_from ? [e.reexported_from] : [])))) {
          const from = bySource.get(src);
          const cause = from && causeOf(from, d.value);
          if (cause) {
            d.cause = { path: [`${c.source} re-exports ${src}`, ...cause.path], site: cause.site };
            break;
          }
        }
      }
      if (!reverted.has(d.id)) staged.push(d);
      else if (d.breaks) broken.push(d);
    }
  }
  return { staged, broken };
}

/** The authored field's value after accepting `diffs` (all for the same node and field). */
export function applyDiffs(current: string[], field: DriftField, diffs: StagedDiff[]): string[] {
  const next = new Set(current);
  for (const d of diffs) {
    if (d.op === "add") next.add(d.value);
    else next.delete(d.value);
  }
  if (field === "side_effects_declared") {
    const order = EFFECTS as readonly string[];
    return [...next].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  }
  return [...next].sort();
}
