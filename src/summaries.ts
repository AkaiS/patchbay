import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parse as parseToml, stringify as stringifyToml } from "smol-toml";
import { buildTree, functionIndex, moduleContract, summarizedModules } from "./modules.ts";
import { FILE_KEY } from "./server/api.ts";
import type { ContractDoc, Summary, SummaryAction } from "./server/api.ts";
import { contractFile, renderContract, TOPOLOGY_DIR } from "./topology/write.ts";
import type { FunctionContract } from "./types.ts";
import { traceSpan } from "./telemetry.ts";
import { appendUsage } from "./usage.ts";
import type { CallUsage } from "./usage.ts";

/**
 * Purposes are summarized fields (SPEC §3.1.2). Each one has a target, a basis hash of
 * the inputs it is written from, and the prompt text sent to the model. A summary is
 * pending when no summary exists or its stored basis differs from the current one,
 * unless the user overrode it. The queue is recomputed after every extraction, so
 * every change to an artifact queues an update of its summary, even when the summary
 * text ends up the same.
 */

export { FILE_KEY } from "./server/api.ts";

export type TargetKind = "function" | "file" | "module";

export interface SummaryTarget {
  /** `fn:<source>#<name>`, `file:<source>`, or `mod:<path>`. */
  id: string;
  kind: TargetKind;
  /** Order to summarize in: functions, then files, then modules deepest first. */
  order: number;
  basis: string;
  /** User message for the model. Includes the current summary, if any. */
  input: string;
  current?: Summary;
  /** Contract id for function and file targets; module path for module targets. */
  owner: string;
  /** Key in the owner's summaries: function name, `(file)`, or `` for a module. */
  key: string;
  /**
   * Targets whose purposes are part of this target's input: a file's functions, a
   * module's files and interface functions. Their purpose text is part of `basis`, and
   * the worker writes this target only after none of them is pending.
   */
  inputs: Array<string>;
}

/** A parsed TOML table's own fields, or none when it is not a table. */
const table = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null ? Object.fromEntries(Object.entries(v)) : {});

const hash = (...parts: Array<string>) =>
  "sha256:" + createHash("sha256").update(parts.join("\u0000")).digest("hex").slice(0, 16);

/** Text of the Intent Nodes a contract links to, from `.topology/intent/<id>.*.md`. */
function intentText(root: string, ids: Array<string>): string {
  const dir = path.join(root, TOPOLOGY_DIR, "intent");
  if (ids.length === 0 || !fs.existsSync(dir)) { return ""; }
  const names = fs.readdirSync(dir);
  return ids
    .map((id) => {
      const name = names.find((n) => n.startsWith(id + ".") && n.endsWith(".md"));
      return name ? `--- ${id} ---\n${fs.readFileSync(path.join(dir, name), "utf8")}` : `--- ${id} --- (missing)`;
    })
    .join("\n\n");
}

function fnSignature(fn: FunctionContract): string {
  return `${fn.name}${fn.signature}`;
}

function describeFunction(fn: FunctionContract): string {
  const lines = [`signature: ${fnSignature(fn)}`];
  for (const p of fn.params) {
    lines.push(`param ${p.name}${p.optional ? "?" : ""}: ${p.type}`);
    for (const f of p.fields ?? []) { lines.push(`  .${f.name}${f.optional ? "?" : ""}: ${f.type}`); }
  }
  lines.push(`returns: ${fn.returns}`);
  for (const f of fn.return_fields ?? []) { lines.push(`  .${f.name}${f.optional ? "?" : ""}: ${f.type}`); }
  if (fn.side_effects.length) {
    lines.push(`side effects: ${fn.side_effects.join(", ")}`);
    for (const p of fn.effect_paths) { lines.push(`  ${p.effect}: ${p.path.join(" -> ")}`); }
  }
  if (fn.calls.length) { lines.push(`calls: ${fn.calls.join(", ")}`); }
  if (fn.called_by.length) { lines.push(`called by: ${fn.called_by.join(", ")}`); }
  return lines.join("\n");
}

function section(title: string, body: string): string {
  return body ? `<${title}>\n${body}\n</${title}>` : "";
}

function withCurrent(parts: Array<string>, current?: Summary): string {
  return [...parts, section("current_purpose", current?.text ?? "")].filter(Boolean).join("\n\n");
}

function modulePath(root: string, modPath: string): string {
  const id = modPath.replaceAll(/[^A-Za-z0-9]+/g, "-").replaceAll(/^-+|-+$/g, "").toLowerCase();
  return path.join(root, TOPOLOGY_DIR, "modules", `${id}.module.toml`);
}

/** Module purposes stored under `.topology/modules/`, by module path. */
export function readModuleSummaries(root: string): Record<string, Summary> {
  const dir = path.join(root, TOPOLOGY_DIR, "modules");
  const out: Record<string, Summary> = {};
  if (!fs.existsSync(dir)) { return out; }
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith(".module.toml")) { continue; }
    const doc = parseToml(fs.readFileSync(path.join(dir, name), "utf8")) as { path?: string; summary?: Summary };
    if (typeof doc.path === "string" && doc.summary) { out[doc.path] = doc.summary; }
  }
  return out;
}

/** Every summary target in the repo with its current basis and model input. */
export function summaryTargets(root: string, contracts: Array<ContractDoc>): Array<SummaryTarget> {
  const out: Array<SummaryTarget> = [];
  const readSource = (source: string) => fs.readFileSync(path.join(root, source), "utf8");

  for (const c of contracts) {
    const intent = intentText(root, c.intent ?? []);
    const text = readSource(c.source);
    const lines = text.split("\n");
    for (const fn of c.derived.functions) {
      const current = c.summaries?.[fn.name];
      const body = lines.slice(fn.line - 1, fn.end_line).join("\n");
      out.push({
        id: `fn:${c.source}#${fn.name}`,
        kind: "function",
        order: 0,
        owner: c.id,
        key: fn.name,
        current,
        inputs: [],
        basis: hash(fn.source_hash, describeFunction(fn), intent),
        input: withCurrent(
          [
            `Write the purpose of the function \`${fn.name}\` in \`${c.source}\`.`,
            section("contract", describeFunction(fn)),
            section("source", body),
            section("linked_intent", intent),
          ],
          current,
        ),
      });
    }
    const current = c.summaries?.[FILE_KEY];
    const fnList = c.derived.functions
      .map((fn) => `- ${fnSignature(fn)}${fn.exported ? " (exported)" : ""}${c.summaries?.[fn.name] ? `: ${c.summaries[fn.name].text}` : ""}`)
      .join("\n");
    const fnPurposes = c.derived.functions.map((fn) => `${fn.name}\u0001${c.summaries?.[fn.name]?.text ?? ""}`);
    const exportsList = c.derived.exports
      .map((e) => `- ${e.kind} ${e.name}${e.reexported_from ? ` (re-exported from ${e.reexported_from})` : ""}`)
      .join("\n");
    out.push({
      id: `file:${c.source}`,
      kind: "file",
      order: 1,
      owner: c.id,
      key: FILE_KEY,
      current,
      inputs: c.derived.functions.map((fn) => `fn:${c.source}#${fn.name}`),
      basis: hash(c.derived.source_hash, intent, ...fnPurposes),
      input: withCurrent(
        [
          `Write the purpose of the file \`${c.source}\`: what it provides to the rest of the codebase.`,
          section("exports", exportsList),
          section("functions", fnList),
          section("side_effects", c.derived.side_effects.join(", ")),
          section("source", text),
          section("linked_intent", intent),
        ],
        current,
      ),
    });
  }

  const tree = buildTree(contracts);
  const fns = functionIndex(tree);
  const modules = readModuleSummaries(root);
  const bySource = new Map(contracts.map((c) => [c.source, c]));
  for (const p of summarizedModules(tree)) {
    const mod = moduleContract(tree, fns, p);
    const files = contracts.filter((c) => c.source.startsWith(p + "/"));
    const current = modules[p];
    const entryIds = mod.interface.length > 0 ? mod.interface.map((e) => e.id) : mod.entryExports.map((r) => r.id);
    const entryFns = entryIds.filter((id) => {
      const i = id.lastIndexOf("#");
      return bySource.get(id.slice(0, i))?.derived.functions.some((f) => f.name === id.slice(i + 1));
    });
    const purposeOf = (id: string) => {
      const i = id.lastIndexOf("#");
      return bySource.get(id.slice(0, i))?.summaries?.[id.slice(i + 1)]?.text ?? "";
    };
    const entries = entryIds.map(
      (id) => {
        const i = id.lastIndexOf("#");
        const c = bySource.get(id.slice(0, i));
        const name = id.slice(i + 1);
        const fn = c?.derived.functions.find((f) => f.name === name);
        const purpose = c?.summaries?.[name]?.text;
        return `- ${fn ? fnSignature(fn) : name} (in ${id.slice(0, i)})${purpose ? `: ${purpose}` : ""}`;
      },
    );
    const dir = tree.dirs.get(p);
    if (!dir) { throw new Error(`expected module ${p} in the tree`); }
    out.push({
      id: `mod:${p}`,
      kind: "module",
      order: 2 + (100 - dir.depth),
      owner: p,
      key: "",
      current,
      inputs: [...files.map((c) => `file:${c.source}`), ...entryFns.map((id) => `fn:${id}`)],
      basis: hash(
        p,
        ...files.map((c) => c.derived.source_hash).sort(),
        ...mod.interface.map((e) => e.id),
        ...files.map((c) => `${c.source}\u0001${c.summaries?.[FILE_KEY]?.text ?? ""}`).sort(),
        ...entryFns.map((id) => `${id}\u0001${purposeOf(id)}`),
      ),
      input: withCurrent(
        [
          `Write the purpose of the module (folder) \`${p}\`: what its interface lets the rest of the codebase do.`,
          section(
            mod.interface.length > 0 ? "interface (imported by code outside the folder)" : "entry exports (nothing in the repo imports from the folder)",
            entries.join("\n"),
          ),
          section("internal", `${mod.internal.length - mod.entryExports.length} internal functions in ${mod.files} files`),
          section(
            "files",
            files.map((c) => `- ${c.source}${c.summaries?.[FILE_KEY] ? `: ${c.summaries[FILE_KEY].text}` : ""}`).join("\n"),
          ),
        ],
        current,
      ),
    });
  }
  return out;
}

/** Targets waiting for a summary, in the order to write them. Overridden summaries never wait. */
export function pendingTargets(targets: Array<SummaryTarget>): Array<SummaryTarget> {
  return targets
    .filter((t) => !t.current || (t.current.status !== "overridden" && t.current.basis !== t.basis))
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

/** Overridden summaries whose inputs changed since the user wrote them. */
export function staleOverrides(targets: Array<SummaryTarget>): Array<string> {
  return targets.flatMap((t) => (t.current?.status === "overridden" && t.current.basis !== t.basis ? [t.id] : []));
}

/** Store one target's summary (or remove it with `null`). */
export function writeSummary(root: string, target: Pick<SummaryTarget, "kind" | "owner" | "key">, summary: Summary | null): void {
  if (target.kind === "module") {
    const file = modulePath(root, target.owner);
    if (!summary) {
      fs.rmSync(file, { force: true });
      return;
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      "# Patchbay module purpose (a summarized field, SPEC §3.1.2).\n\n" +
        stringifyToml({ path: target.owner, summary }) +
        "\n",
    );
    return;
  }
  const file = contractFile(root, target.owner);
  if (!file) { return; }
  const doc = parseToml(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  const summaries = table(doc.summaries);
  if (summary) { summaries[target.key] = summary; }
  else { delete summaries[target.key]; }
  // Keep [summaries] directly above [derived].
  const { derived, summaries: _old, ...rest } = doc;
  const next: Record<string, unknown> = { ...rest };
  if (Object.keys(summaries).length > 0) {
    next.summaries = Object.fromEntries(Object.keys(summaries).sort().map((k) => [k, summaries[k]]));
  }
  next.derived = derived;
  fs.writeFileSync(file, renderContract(next));
}

/** The summary to store after the model returns `text` for `target`. */
export function nextSummary(target: SummaryTarget, text: string): Summary {
  // Unchanged text keeps the user's confirmation; new text needs review again.
  const status = target.current?.status === "confirmed" && target.current.text === text ? "confirmed" : "unreviewed";
  return { text, basis: target.basis, status };
}

/**
 * Apply a user action to one target's purpose. Returns false for an unknown target, or
 * for `confirm` when there is no purpose yet.
 * - `confirm`: the text is right. An unreviewed purpose becomes confirmed and keeps its
 *   basis, so a code change still queues it. An overridden purpose takes the current
 *   basis, which clears its stale flag.
 * - `override`: store the user's text. The worker never rewrites it.
 * - `regenerate`: drop the purpose, so the worker writes a new one.
 */
export function applySummaryAction(root: string, contracts: Array<ContractDoc>, action: SummaryAction): boolean {
  const target = summaryTargets(root, contracts).find((t) => t.id === action.target);
  if (!target) { return false; }
  if (action.action === "confirm") {
    if (!target.current) { return false; }
    const current = target.current;
    writeSummary(
      root,
      target,
      current.status === "overridden" ? { ...current, basis: target.basis } : { ...current, status: "confirmed" },
    );
  } else if (action.action === "override") {
    const text = action.text?.trim();
    if (!text) { return false; }
    writeSummary(root, target, { text, basis: target.basis, status: "overridden" });
  } else {
    writeSummary(root, target, null);
  }
  return true;
}

/** Which target a `Summarize` call is for, for its trace span (SPEC §7.6). */
export type SummaryAbout = Pick<SummaryTarget, "id" | "kind" | "owner">;

/** Writes one purpose. Returns the text, or the text with the call's token usage. */
export type Summarize = (input: string, about?: SummaryAbout) => Promise<string | { text: string; usage?: CallUsage }>;

export interface WorkerEvents {
  /** `paused`: `setEnabled(false)` stopped the run with `pending` targets left. */
  onProgress(pending: number, state: "running" | "idle" | "paused"): void;
  onError(message: string): void;
}

/**
 * Writes pending summaries, `concurrency` at a time. `kick()` after every extraction
 * or user action; a kick during a run makes the run recompute the queue when it ends.
 */
export class SummaryWorker {
  private running = false;
  private again = false;
  private enabled = true;

  constructor(
    private root: string,
    private readContracts: () => Array<ContractDoc>,
    private summarize: Summarize,
    private events: WorkerEvents,
    private concurrency = 4,
  ) {}

  get busy(): boolean {
    return this.running;
  }

  /**
   * Turn generation off or on. Off stops a run after the calls already sent return,
   * and makes `kick()` do nothing. On starts a run.
   */
  setEnabled(on: boolean): Promise<void> {
    this.enabled = on;
    if (!on) {
      if (!this.running) { this.events.onProgress(pendingTargets(summaryTargets(this.root, this.readContracts())).length, "paused"); }
      return Promise.resolve();
    }
    return this.kick();
  }

  kick(): Promise<void> {
    if (!this.enabled) { return Promise.resolve(); }
    if (this.running) {
      this.again = true;
      return Promise.resolve();
    }
    return this.run();
  }

  private async run(): Promise<void> {
    this.running = true;
    // Targets whose call failed in this run are not retried until the next kick.
    const failed = new Set<string>();
    // A target waits while any of its inputs is pending or failed in this run, so a
    // module is never written from files that have no purpose yet.
    const pending = () => {
      const all = pendingTargets(summaryTargets(this.root, this.readContracts()));
      const waiting = new Set(all.map((t) => t.id));
      return all.filter((t) => !failed.has(t.id) && !t.inputs.some((id) => waiting.has(id)));
    };
    try {
      do {
        this.again = false;
        // Write in order levels: a file's input includes its functions' purposes,
        // and a module's input includes its files' purposes.
        let queue = pending();
        while (queue.length > 0 && !this.again && this.enabled) {
          const order = queue[0].order;
          const level = queue.filter((t) => t.order === order);
          this.events.onProgress(queue.length, "running");
          for (let i = 0; i < level.length; i += this.concurrency) {
            const batch = level.slice(i, i + this.concurrency);
            const results = await traceSpan("purpose batch", { kind: batch[0].kind, order, size: batch.length, targets: batch.map((t) => t.id).join(",") }, () =>
              Promise.allSettled(batch.map((t) => this.summarize(t.input, { id: t.id, kind: t.kind, owner: t.owner }))),
            );
            results.forEach((r, j) => {
              if (r.status === "fulfilled") {
                const { text, usage } = typeof r.value === "string" ? { text: r.value, usage: undefined } : r.value;
                writeSummary(this.root, batch[j], nextSummary(batch[j], text));
                if (usage) { appendUsage(this.root, { at: new Date().toISOString(), target: batch[j].id, kind: batch[j].kind, ...usage }); }
              } else {
                failed.add(batch[j].id);
                this.events.onError(`${batch[j].id}: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`);
              }
            });
            if (results.every((r) => r.status === "rejected")) {
              // Every call failed (bad credentials, network): stop until the next kick.
              this.events.onProgress(queue.length, "idle");
              return;
            }
            this.events.onProgress(queue.length - i - batch.length, "running");
            if (this.again || !this.enabled) { break; }
          }
          queue = pending();
        }
      } while (this.again && this.enabled);
      if (!this.enabled) {
        this.events.onProgress(pending().length, "paused");
        return;
      }
      this.events.onProgress(0, "idle");
    } finally {
      this.running = false;
    }
  }
}
