/**
 * Freeze a sample of summary targets from this repo into `cases.jsonl`, so every model
 * in the eval gets the same inputs. Re-run only to refresh the sample on purpose:
 *
 *   npx tsx evals/summaries/sample.ts
 *
 * The sample is stratified: functions by size, export status and side effects, plus
 * files and every module. Picks within a stratum are by sha256 of the target id, so
 * the same repo state gives the same sample.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { readGraph } from "../../src/server/server.ts";
import { summaryTargets, type SummaryTarget } from "../../src/summaries.ts";

const ROOT = path.resolve(import.meta.dirname, "../..");
const OUT = path.join(import.meta.dirname, "cases.jsonl");

const rank = (id: string) => createHash("sha256").update(id).digest("hex");
const byRank = (a: SummaryTarget, b: SummaryTarget) => rank(a.id).localeCompare(rank(b.id));

const contracts = readGraph(ROOT).contracts;
const targets = summaryTargets(ROOT, contracts).filter((t) => !t.current);
const fnInfo = new Map<string, (typeof contracts)[number]["derived"]["functions"][number]>(
  contracts.flatMap((c) => c.derived.functions.map((fn) => [`fn:${c.source}#${fn.name}`, fn] as const)),
);

function fnTags(t: SummaryTarget): string[] {
  const fn = fnInfo.get(t.id)!;
  const lines = fn.end_line - fn.line + 1;
  return [
    "function",
    lines <= 8 ? "short" : lines <= 40 ? "medium" : "long",
    fn.exported ? "exported" : "private",
    ...(fn.side_effects.length > 0 ? ["effects"] : []),
  ];
}

/** Take `n` targets per stratum key, lowest rank first. */
function stratified(items: SummaryTarget[], key: (t: SummaryTarget) => string, n: number): SummaryTarget[] {
  const groups = new Map<string, SummaryTarget[]>();
  for (const t of [...items].sort(byRank)) {
    const k = key(t);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(t);
  }
  return [...groups.values()].flatMap((g) => g.slice(0, n));
}

const functions = stratified(
  targets.filter((t) => t.kind === "function"),
  (t) => fnTags(t).slice(1).join("/"),
  2,
);
const files = stratified(
  targets.filter((t) => t.kind === "file"),
  (t) => t.id.split("/")[0].slice(5), // src vs ui
  4,
);
const modules = targets.filter((t) => t.kind === "module");

const cases = [...functions, ...files, ...modules].map((t) => ({
  id: t.id.replace(/[^A-Za-z0-9._-]+/g, "_"),
  target: t.id,
  tags: t.kind === "function" ? fnTags(t) : [t.kind],
  input: t.input,
}));
fs.writeFileSync(OUT, cases.map((c) => JSON.stringify(c)).join("\n") + "\n");
const count = (k: string) => cases.filter((c) => c.tags[0] === k).length;
console.log(`${cases.length} cases -> ${path.relative(ROOT, OUT)}: ${count("function")} functions, ${count("file")} files, ${count("module")} modules`);
