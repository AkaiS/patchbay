import fs from "node:fs";
import path from "node:path";
import { AGENT_FIELDS, diffId, FILE_UNIT } from "./drift.ts";
import type { AgentField, StagedDiff } from "./drift.ts";
import { activeRequest } from "./intent.ts";
import type { ContractDoc, IntentNode } from "./server/api.ts";
import { TOPOLOGY_DIR } from "./topology/write.ts";
import { EFFECTS } from "./types.ts";

/**
 * Diffs an agent proposed with `stage_diff` (SPEC §7.2), kept in
 * `.topology/.streams/agent-diffs.json` until Accept or Revert. Unlike drift they are not
 * recomputed from the code, so they are stored. Reverting one deletes it; it never breaks
 * the contract.
 */
const isAgentField = (v: string): v is AgentField => AGENT_FIELDS.some((f) => f === v);

const storeFile = (root: string) => path.join(root, TOPOLOGY_DIR, ".streams", "agent-diffs.json");

export function readAgentDiffs(root: string): Array<StagedDiff> {
  try {
    const v = JSON.parse(fs.readFileSync(storeFile(root), "utf8")) as { diffs?: Array<StagedDiff> };
    return Array.isArray(v.diffs) ? v.diffs : [];
  } catch {
    return [];
  }
}

function writeAgentDiffs(root: string, diffs: Array<StagedDiff>): void {
  fs.mkdirSync(path.dirname(storeFile(root)), { recursive: true });
  fs.writeFileSync(storeFile(root), JSON.stringify({ diffs }, null, 2) + "\n");
}

export interface StageDiffInput {
  node: string;
  field: string;
  op: string;
  value: string;
  rationale: string;
  /** For `effects_declared`: the exported function, or `(file)`. */
  unit?: string;
}

/**
 * Validate and store an agent's proposed diff, linked to the active request. Throws with
 * a message the agent can act on when the node, field, op or value is not valid, or when
 * the diff changes nothing. Staging the same diff twice keeps one, with the new rationale.
 */
export function stageAgentDiff(
  root: string,
  input: StageDiffInput,
  contracts: Array<ContractDoc>,
  intent: Array<IntentNode>,
  request: string | null = activeRequest(root),
): StagedDiff {
  const c = contracts.find((x) => x.id === input.node || x.source === input.node);
  if (!c) { throw new Error(`no Contract Node "${input.node}" (pass a contract id or source path)`); }
  const field = input.field;
  if (!isAgentField(field)) {
    throw new Error(`field must be one of ${AGENT_FIELDS.join(", ")}; exports follow the code`);
  }
  if (!input.rationale.trim()) { throw new Error("rationale is empty: say why the change is wanted"); }
  if (field === "locked") { return stageLock(root, c, input, request); }
  if (input.op !== "add" && input.op !== "remove") { throw new Error('op must be "add" or "remove"'); }
  const value = input.value.trim();
  if (!value) { throw new Error("value is empty"); }
  let unit: string | undefined;
  let current: Array<string>;
  if (field === "effects_declared") {
    if (!(EFFECTS as ReadonlyArray<string>).includes(value)) { throw new Error(`effect must be one of ${EFFECTS.join(", ")}`); }
    unit = input.unit?.trim() || FILE_UNIT;
    const units = new Set([FILE_UNIT, ...c.derived.functions.filter((f) => f.exported).map((f) => f.name)]);
    if (!units.has(unit)) { throw new Error(`unit must be an exported function of ${c.source} or "${FILE_UNIT}"`); }
    current = c.effects_declared[unit] ?? [];
  } else {
    if (field === "intent" && input.op === "add" && !intent.some((n) => n.id === value)) { throw new Error(`no Intent Node "${value}"`); }
    if (field === "invariants" && input.op === "add" && !intent.some((n) => n.invariants.some((i) => i.id === value))) {
      throw new Error(`no invariant "${value}" in any Intent Node`);
    }
    current = c[field] ?? [];
  }
  if (input.op === "add" ? current.includes(value) : !current.includes(value)) {
    throw new Error(`${c.source} ${field}${unit ? `.${unit}` : ""} ${input.op === "add" ? "already lists" : "does not list"} ${value}`);
  }
  const diff: StagedDiff = {
    id: `agent:${diffId(c.id, field, input.op, value, unit)}`,
    node: c.id,
    field,
    ...(unit !== undefined ? { unit } : {}),
    op: input.op,
    value,
    source: "agent",
    rationale: input.rationale.trim(),
    request,
    breaks: false,
  };
  return store(root, diff);
}

function store(root: string, diff: StagedDiff): StagedDiff {
  writeAgentDiffs(root, [...readAgentDiffs(root).filter((d) => d.id !== diff.id), diff]);
  return diff;
}

/**
 * `locked` (SPEC §3.1): `value` is `true` or `false` (op is ignored). Stored as `+ locked`
 * or `− locked`, so Accept sets or removes the field.
 */
function stageLock(root: string, c: ContractDoc, input: StageDiffInput, request: string | null): StagedDiff {
  const want = input.value.trim().toLowerCase();
  if (want !== "true" && want !== "false") { throw new Error('for locked, value is "true" or "false"'); }
  const lock = want === "true";
  if (lock === (c.locked === true)) { throw new Error(`${c.source} is already ${lock ? "locked" : "unlocked"}`); }
  const op = lock ? "add" : "remove";
  return store(root, {
    id: `agent:${diffId(c.id, "locked", op, "locked")}`,
    node: c.id,
    field: "locked",
    op,
    value: "locked",
    source: "agent",
    rationale: input.rationale.trim(),
    request,
    breaks: false,
  });
}

/** Remove agent diffs by id, after Accept or Revert. */
export function dropAgentDiffs(root: string, ids: Set<string>): void {
  const all = readAgentDiffs(root);
  const kept = all.filter((d) => !ids.has(d.id));
  if (kept.length !== all.length) { writeAgentDiffs(root, kept); }
}

/** Link stored agent diffs to another request (or to none). Returns the ids changed. */
export function relinkAgentDiffs(root: string, ids: Set<string>, request: string | null): Array<string> {
  const all = readAgentDiffs(root);
  const changed = all.filter((d) => ids.has(d.id) && d.request !== request).map((d) => d.id);
  if (changed.length > 0) { writeAgentDiffs(root, all.map((d) => (ids.has(d.id) ? { ...d, request } : d))); }
  return changed;
}
