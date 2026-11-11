import fs from "node:fs";
import path from "node:path";
import { parse as parseToml, stringify as stringifyToml } from "smol-toml";
import type { Extraction } from "../types.ts";

export const TOPOLOGY_DIR = ".topology";
const CONTRACT_SUFFIX = ".contract.toml";
const HEADER =
  "# Patchbay Contract Node.\n" +
  "# Authored fields (above [derived]) change only through accepted staged diffs.\n" +
  "# [derived] is rewritten by the extractor on every run; do not edit it.\n\n";

/** Authored fields of a Contract Node and their empty defaults. */
const AUTHORED_DEFAULTS = {
  title: "",
  purpose: "",
  side_effects_declared: [] as string[],
  invariants: [] as string[],
};

export function contractId(source: string): string {
  return source
    .replace(/\.(c|m)?tsx?$/, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

/** Remove `undefined` values, which TOML cannot represent. */
function clean<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

export interface WriteSummary {
  written: number;
  created: number;
  /** Contract files whose source file no longer exists. Left in place. */
  stale: string[];
}

export function writeTopology(extraction: Extraction): WriteSummary {
  const dir = path.join(extraction.root, TOPOLOGY_DIR);
  const contractsDir = path.join(dir, "contracts");
  fs.mkdirSync(contractsDir, { recursive: true });
  fs.mkdirSync(path.join(dir, "intent"), { recursive: true });
  fs.mkdirSync(path.join(dir, "manifests"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".gitignore"), ".streams/\n");

  // Existing contracts, keyed by source path, so authored fields survive re-runs.
  const existing = new Map<string, { file: string; doc: Record<string, unknown> }>();
  for (const name of fs.readdirSync(contractsDir)) {
    if (!name.endsWith(CONTRACT_SUFFIX)) continue;
    const file = path.join(contractsDir, name);
    const doc = parseToml(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
    if (typeof doc.source === "string") existing.set(doc.source, { file, doc });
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
    if (idFor.has(f.source)) continue;
    const base = contractId(f.source);
    let id = base;
    for (let n = 2; usedIds.has(id); n++) id = `${base}-${n}`;
    usedIds.add(id);
    idFor.set(f.source, id);
  }

  let created = 0;
  for (const f of extraction.files) {
    const id = idFor.get(f.source)!;
    const prior = existing.get(f.source);
    const authored: Record<string, unknown> = { ...AUTHORED_DEFAULTS };
    if (prior) {
      for (const [key, value] of Object.entries(prior.doc)) {
        if (key !== "id" && key !== "source" && key !== "derived") authored[key] = value;
      }
    } else {
      created++;
    }
    const doc = clean({ id, source: f.source, ...authored, derived: f.derived });
    const target = prior?.file ?? path.join(contractsDir, id + CONTRACT_SUFFIX);
    fs.writeFileSync(target, HEADER + stringifyToml(doc) + "\n");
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
    nodes: extraction.files.map((f) => ({ id: idFor.get(f.source)!, layer: "contract", source: f.source })),
    edges: extraction.edges.map((e) => ({
      kind: "imports",
      from: idFor.get(e.from)!,
      to: idFor.get(e.to)!,
      type_only: e.type_only,
    })),
    ...(layout !== undefined ? { layout } : {}),
  };
  fs.writeFileSync(graphPath, JSON.stringify(graph, null, 2) + "\n");

  return { written: extraction.files.length, created, stale };
}
