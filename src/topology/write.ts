import fs from "node:fs";
import path from "node:path";
import { parse as parseToml, stringify as stringifyToml } from "smol-toml";
import { applyDiffs, applyEffectDiffs, declaredExports, unitEffects } from "../drift.ts";
import type { StagedDiff } from "../drift.ts";
import type { Extraction } from "../types.ts";

export const TOPOLOGY_DIR = ".topology";
const CONTRACT_SUFFIX = ".contract.toml";

/** A parsed `effects_declared` table: unit → effects, keeping only string entries. */
const effectTable = (v: unknown): Record<string, Array<string>> =>
  typeof v === "object" && v !== null
    ? Object.fromEntries(Object.entries(v).map(([unit, list]) => [unit, Array.isArray(list) ? list.filter((e): e is string => typeof e === "string") : []]))
    : {};
const HEADER =
  "# Patchbay Contract Node.\n" +
  "# Authored fields (above [summaries]) change only through accepted staged diffs.\n" +
  "# [summaries] are purposes written by a model; edit them in the canvas to override.\n" +
  "# [derived] is rewritten by the extractor on every run; do not edit it.\n\n";

/** Authored fields of a Contract Node and their empty defaults. */
const AUTHORED_DEFAULTS = {
  title: "",
  intent: [] as Array<string>,
  exports_declared: [] as Array<string>,
  invariants: [] as Array<string>,
  /** Effects each exported function may have, plus `(file)` (SPEC §5.4). */
  effects_declared: {} as Record<string, Array<string>>,
};

export function contractId(source: string): string {
  return source
    .replace(/\.(c|m)?tsx?$/, "")
    .replaceAll(/[^A-Za-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .toLowerCase();
}

/** Remove `undefined` values, which TOML cannot represent. */
function clean<T>(value: T): T {
  // oxlint-disable-next-line unicorn/prefer-structured-clone -- structuredClone keeps `undefined`; the JSON round-trip drops it.
  return JSON.parse(JSON.stringify(value)) as T;
}

export interface WriteSummary {
  written: number;
  created: number;
  /** Contract files whose source file no longer exists. Left in place. */
  stale: Array<string>;
  /** Contract ids whose file content changed in this write. */
  changed: Array<string>;
}

export interface WriteOptions {
  /**
   * Fill `effects_declared` and `exports_declared` from the derived fields when a
   * contract has never had them. `patchbay init` seeds, so the first run shows no drift;
   * the watcher does not, so a file created while watching shows its effects and exports
   * as staged diffs.
   */
  seed: boolean;
}

/** Write `text` to `file` unless the file already holds exactly that. Returns true when written. */
function writeIfChanged(file: string, text: string): boolean {
  if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === text) { return false; }
  fs.writeFileSync(file, text);
  return true;
}

export function renderContract(doc: Record<string, unknown>): string {
  return HEADER + stringifyToml(clean(doc)) + "\n";
}

export function writeTopology(extraction: Extraction, opts: WriteOptions = { seed: true }): WriteSummary {
  const dir = path.join(extraction.root, TOPOLOGY_DIR);
  const contractsDir = path.join(dir, "contracts");
  fs.mkdirSync(contractsDir, { recursive: true });
  fs.mkdirSync(path.join(dir, "intent"), { recursive: true });
  fs.mkdirSync(path.join(dir, "manifests"), { recursive: true });
  writeIfChanged(path.join(dir, ".gitignore"), ".streams/\n");

  // Existing contracts, keyed by source path, so authored fields survive re-runs.
  const existing = new Map<string, { file: string; doc: Record<string, unknown> }>();
  for (const name of fs.readdirSync(contractsDir)) {
    if (!name.endsWith(CONTRACT_SUFFIX)) { continue; }
    const file = path.join(contractsDir, name);
    const doc = parseToml(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
    if (typeof doc.source === "string") { existing.set(doc.source, { file, doc }); }
  }

  const usedIds = new Set<string>();
  const idFor = new Map<string, string>();
  for (const f of extraction.files) {
    const prior = existing.get(f.source)?.doc.id;
    if (typeof prior === "string") {
      usedIds.add(prior);
      idFor.set(f.source, prior);
    }
  }
  for (const f of extraction.files) {
    if (idFor.has(f.source)) { continue; }
    const base = contractId(f.source);
    let id = base;
    for (let n = 2; usedIds.has(id); n++) { id = `${base}-${n}`; }
    usedIds.add(id);
    idFor.set(f.source, id);
  }
  const idOf = (source: string): string => {
    const id = idFor.get(source);
    if (id === undefined) { throw new Error(`expected a contract id for ${source}`); }
    return id;
  };

  const derivedBySource = new Map(extraction.files.map((f) => [f.source, f.derived]));
  const reexported = (src: string) => derivedBySource.get(src)?.side_effects;

  let created = 0;
  const changed: Array<string> = [];
  for (const f of extraction.files) {
    const id = idOf(f.source);
    const prior = existing.get(f.source);
    const authored: Record<string, unknown> = { ...AUTHORED_DEFAULTS };
    if (prior) {
      for (const [key, value] of Object.entries(prior.doc)) {
        if (key === "id" || key === "source" || key === "derived") { continue; }
        // `purpose` moved to [summaries] (SPEC §3.1.2); drop the old empty field.
        if (key === "purpose" && value === "") { continue; }
        authored[key] = value;
      }
    } else {
      created++;
    }
    const units = unitEffects(f.derived, reexported);
    // Contracts written before per-function declarations had one file-level list,
    // `side_effects_declared`. Each exported function keeps the effects that list
    // allowed, so an effect the file never declared is still staged.
    const legacy = prior?.doc.side_effects_declared;
    delete authored.side_effects_declared;
    if (prior && !("effects_declared" in prior.doc) && Array.isArray(legacy)) {
      const allowed = new Set(legacy as Array<string>);
      authored.effects_declared = Object.fromEntries(
        Object.entries(units)
          .map(([unit, effects]) => [unit, effects.filter((e) => allowed.has(e))] as const)
          .filter(([, effects]) => effects.length > 0),
      );
    } else if (opts.seed && (!prior || !("effects_declared" in prior.doc))) {
      authored.effects_declared = units;
    }
    if (opts.seed) {
      if (!prior || !("exports_declared" in prior.doc)) { authored.exports_declared = declaredExports(f.derived.exports); }
    }
    const target = prior?.file ?? path.join(contractsDir, id + CONTRACT_SUFFIX);
    if (writeIfChanged(target, renderContract({ id, source: f.source, ...authored, derived: f.derived }))) {
      changed.push(id);
    }
  }

  const sources = new Set(extraction.files.map((f) => f.source));
  const stale = [...existing.keys()].filter((s) => !sources.has(s)).sort();

  const graphPath = path.join(dir, "graph.json");
  let layout: unknown;
  if (fs.existsSync(graphPath)) {
    layout = (JSON.parse(fs.readFileSync(graphPath, "utf8")) as { layout?: unknown }).layout;
  }
  const graph = {
    version: 1,
    nodes: extraction.files.map((f) => ({ id: idOf(f.source), layer: "contract", source: f.source })),
    edges: extraction.edges.map((e) => ({
      kind: "imports",
      from: idOf(e.from),
      to: idOf(e.to),
      type_only: e.type_only,
    })),
    tests: extraction.testIds,
    ...(layout !== undefined ? { layout } : {}),
  };
  writeIfChanged(graphPath, JSON.stringify(graph, null, 2) + "\n");

  return { written: extraction.files.length, created, stale, changed: changed.sort() };
}

/**
 * Lock or unlock a Contract Node (SPEC §3.1): the user's choice, written directly like
 * Accept. `locked` is omitted when false. Returns false when the node does not exist.
 */
export function setLocked(root: string, id: string, locked: boolean): boolean {
  const file = contractFile(root, id);
  if (!file) { return false; }
  const doc = parseToml(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  if (locked) { doc.locked = true; }
  else { delete doc.locked; }
  writeIfChanged(file, renderContract(doc));
  return true;
}

/** Locked Contract Nodes by source path: `src/auth.ts` → its contract id. */
export function lockedSources(root: string): Map<string, string> {
  const dir = path.join(root, TOPOLOGY_DIR, "contracts");
  const out = new Map<string, string>();
  if (!fs.existsSync(dir)) { return out; }
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith(CONTRACT_SUFFIX)) { continue; }
    const doc = parseToml(fs.readFileSync(path.join(dir, name), "utf8")) as Record<string, unknown>;
    if (doc.locked === true && typeof doc.source === "string" && typeof doc.id === "string") { out.set(doc.source, doc.id); }
  }
  return out;
}

/** Contract file path for a contract id, or undefined. */
export function contractFile(root: string, id: string): string | undefined {
  const contractsDir = path.join(root, TOPOLOGY_DIR, "contracts");
  for (const name of fs.readdirSync(contractsDir)) {
    if (!name.endsWith(CONTRACT_SUFFIX)) { continue; }
    const file = path.join(contractsDir, name);
    const doc = parseToml(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
    if (doc.id === id) { return file; }
  }
  return undefined;
}

/**
 * Accept staged diffs: write each one into its authored field. Only the authored field
 * changes; `[derived]` is left as the extractor wrote it. Returns the contract ids written.
 */
export function acceptDiffs(root: string, diffs: Array<StagedDiff>): Array<string> {
  const byNode = new Map<string, Array<StagedDiff>>();
  for (const d of diffs) { byNode.set(d.node, [...(byNode.get(d.node) ?? []), d]); }
  const written: Array<string> = [];
  for (const [node, list] of byNode) {
    const file = contractFile(root, node);
    if (!file) { continue; }
    const doc = parseToml(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
    const effects = list.filter((d) => d.field === "effects_declared");
    if (effects.length > 0) { doc.effects_declared = applyEffectDiffs(effectTable(doc.effects_declared), effects); }
    const exports = list.filter((d) => d.field === "exports_declared");
    if (exports.length > 0) {
      const current = Array.isArray(doc.exports_declared) ? (doc.exports_declared as Array<string>) : [];
      doc.exports_declared = applyDiffs(current, "exports_declared", exports);
    }
    // `locked` (SPEC §3.1): `+ locked` sets it, `− locked` removes it (omitted when false).
    const lock = list.filter((d) => d.field === "locked").at(-1);
    if (lock) {
      if (lock.op === "add") { doc.locked = true; }
      else { delete doc.locked; }
    }
    // Lists an agent proposes changes to (SPEC §7.2): `intent` and `invariants`.
    for (const field of ["intent", "invariants"] as const) {
      const ds = list.filter((d) => d.field === field);
      if (ds.length > 0) { doc[field] = applyDiffs(Array.isArray(doc[field]) ? (doc[field] as Array<string>) : [], field, ds); }
    }
    if (writeIfChanged(file, renderContract(doc))) { written.push(node); }
  }
  return written.sort();
}
