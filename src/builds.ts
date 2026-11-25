import fs from "node:fs";
import path from "node:path";
import { deleteSession, query } from "@anthropic-ai/claude-agent-sdk";
import type { CanUseTool, Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { buildGoal, buildTickets } from "./commit.ts";
import { readAgentDiffs } from "./agent-diffs.ts";
import { activeRequest, appendRequestBody, readIntent, setActiveRequest, setRequestMeta } from "./intent.ts";
import { MCP_NAME, sdkMcpServer, sdkToolName } from "./mcp/server.ts";
import { patchbayTools } from "./mcp/tools.ts";
import type { PatchbayTool } from "./mcp/tools.ts";
import type { AcceptedDiff, Build, BuildCheck, DiscussionMessage, IntentNode } from "./server/api.ts";
import { readGraph } from "./server/server.ts";
import { detectRunner, runTests } from "./test-results.ts";
import { contractId, lockedSources, TOPOLOGY_DIR } from "./topology/write.ts";
import { refresh } from "./watcher.ts";
import { traceSpan, traceTurn } from "./telemetry.ts";

export type { Build, BuildCheck, BuildState } from "./server/api.ts";

/** Model for Build turns. */
export const BUILD_MODEL = "claude-opus-5-5";

/** Check runs per Build: the first, then this many minus one retries (SPEC §7.5). */
export const MAX_ATTEMPTS = 4;

/** `.topology/.streams/builds/`: one JSON file per Build (SPEC §7.5). */
export const buildsDir = (root: string) => path.join(root, TOPOLOGY_DIR, ".streams", "builds");

/** Patchbay tools a Build gets: the read tools (including typecheck and run_tests) and stage_diff. */
const buildTools = (t: PatchbayTool) => t.readOnly || t.name === "stage_diff";

export const BUILD_PROMPT = `You change the code of a TypeScript repository so it matches contracts its developer accepted in Patchbay. Patchbay shows the repo as Contract Nodes (one per source file: exports, functions, declared and actual side effects, tests, linked intent). The developer accepted changes to the contracts of some files, or tickets that describe a code change and when it is done; your job is to make the code do what the contracts and tickets now say. For a ticket, meet its "Done when", and add or update a test for it when the files you change already have tests.

Read the code with Read, Glob and Grep, and the contracts with the patchbay tools (read_node, list_neighbors, read_source). Change code only with Edit and Write. You cannot edit .topology/ (Patchbay's own files) and you have no shell: run the patchbay typecheck and run_tests tools to check your work.

When you stop, Patchbay checks that tsc passes, that the tests linked to the changed files pass, and that the extractor finds no drift between those files and their contracts. If a check fails, you get its output and another turn.

If the contract cannot be met as written (for example the code needs a side effect the contract does not declare), do not work around it: call stage_diff to propose the contract change, with a rationale, and stop. The developer decides.

Change only what the contracts need. End with one line per file you changed and what changed in it.`;

type Run = typeof query;

/** What Patchbay checks after the agent stops, on the changed Contract Nodes. Stands in for the real checks in tests. */
export type Checker = (root: string, nodes: Array<string>) => Promise<Array<BuildCheck>>;

/** The changed nodes of SPEC §7.5: the nodes the goal's diffs change and the Contract Nodes of edited files. */
export const changedNodes = (goal: Array<AcceptedDiff>, edited: Array<string>) => [...new Set([...goal.map((d) => d.node), ...edited.map(contractId)])].sort();

export interface BuildsOptions {
  model?: string;
  /** Stands in for the Agent SDK's `query` in tests. */
  run?: Run;
  check?: Checker;
  deleteSession?: (sessionId: string, opts: { dir: string }) => Promise<void>;
  /** Called after any Build changes, e.g. to send a server event. */
  onChange?: () => void;
}

const now = () => new Date().toISOString();

/** The repo-relative path of `p` when it is inside `root`, else undefined. */
export function inside(root: string, p: string): string | undefined {
  const rel = path.relative(root, path.resolve(root, p));
  return rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel : undefined;
}

const PROTECTED = /^(\.topology|\.git|node_modules)(\/|$)/;

/** Built-in tools of a code-change task (a Build, or a free-mode Discussion). There is no Bash: typecheck and run_tests are Patchbay tools. */
export const CODE_TOOLS = ["Read", "Glob", "Grep", "Edit", "Write"];

/** A refused edit of a locked file: the node the agent must propose a contract change on. */
export type Permission = { allow: true; edit?: string } | { allow: false; message: string; locked?: string };

/**
 * May an agent task use this tool on this path? Reads and edits stay inside the repo;
 * `.topology/`, `.git/` and `node_modules/` are never edited. The Locked rule (SPEC §3.1):
 * a locked file is edited only when its node is in `mayEditLocked`, the nodes the task's
 * committed agent diffs change.
 */
export function pathPermission(root: string, name: string, input: Record<string, unknown>, task = "a build", mayEditLocked: ReadonlySet<string> = new Set()): Permission {
  const raw = input.file_path ?? input.path;
  const rel = typeof raw === "string" ? inside(root, raw) : undefined;
  if (name === "Read" || name === "Glob" || name === "Grep") {
    if (raw === undefined || rel !== undefined || path.resolve(root, String(raw)) === root) { return { allow: true }; }
    return { allow: false, message: "Only files inside the repository can be read." };
  }
  if (name === "Edit" || name === "Write") {
    if (!rel) { return { allow: false, message: "Only files inside the repository can be changed." }; }
    if (PROTECTED.test(rel)) { return { allow: false, message: `${rel} cannot be changed by ${task}. To change a contract, call stage_diff.` }; }
    const locked = lockedSources(root).get(rel);
    if (locked && !mayEditLocked.has(locked)) { return { allow: false, locked, message: lockedMessage(rel, locked, task) }; }
    return { allow: true, edit: rel };
  }
  return { allow: false, message: `${name} is not available in ${task}.` };
}

const lockedMessage = (rel: string, node: string, task: string) =>
  `${rel} is locked: its code changes only contract-first, and ${task} has no committed contract change on ${node}. ` +
  `Call stage_diff on ${node} with the contract change this edit needs (effects_declared or invariants), with a rationale. ` +
  (task === "a build"
    ? "Then stop: the build ends as proposed, and the user accepts and commits the contract before building again."
    : "Then stop and tell the user: they accept the diff and press Commit contract, and you continue on their next message.");

/** The next turn after failed checks. */
export const checksFailedPrompt = (failed: Array<BuildCheck>) =>
  `Patchbay ran the checks and these failed:\n\n${failed.map((c) => `## ${c.name}\n${c.output}`).join("\n\n")}\n\nFix the code so they pass.`;

/**
 * The checks of SPEC §7.5: re-run the extractor, then tsc, the tests linked to the goal's
 * Contract Nodes, and drift on those nodes. Reading the graph also links new drift to the
 * active request, which is the Build's while it runs.
 */
export const runChecks: Checker = async (root, changed) => {
  refresh(root);
  const nodes = new Set(changed);
  const graph = readGraph(root);
  const tools = new Map(patchbayTools(root).map((t) => [t.name, t]));
  const checks: Array<BuildCheck> = [];

  const typecheck = tools.get("typecheck");
  if (!typecheck) { throw new Error("expected patchbayTools to include typecheck"); }
  const tsc = await typecheck.handler({});
  checks.push({ name: "typecheck", ok: tsc.startsWith("OK"), output: tsc });

  const files = [...new Set(graph.contracts.filter((c) => nodes.has(c.id)).flatMap((c) => c.derived.tests.map((t) => t.split(" > ")[0])))];
  const runner = detectRunner(root);
  if (files.length === 0 || !runner) {
    checks.push({ name: "tests", ok: true, output: files.length === 0 ? "No tests are linked to these files." : "package.json lists neither vitest nor jest." });
  } else {
    const { results, exitCode } = await runTests(root, runner, files);
    const failed = Object.entries(results.results).filter(([, r]) => r.status === "failed");
    const broken = Object.entries(results.failedFiles);
    checks.push({
      name: "tests",
      ok: exitCode === 0 && failed.length === 0 && broken.length === 0,
      output:
        failed.length + broken.length === 0 && exitCode === 0
          ? `${Object.keys(results.results).length} tests in ${files.join(", ")} passed.`
          : [...failed.map(([id, r]) => `✗ ${id}\n  ${r.message?.split("\n")[0] ?? ""}`), ...broken.map(([f, m]) => `✗ ${f} failed to load: ${m.split("\n")[0]}`), `${runner} exited ${exitCode}`].join("\n"),
    });
  }

  // Only effects: other drift, such as a changed export, is staged for the developer to accept.
  const drift = [...graph.drift.staged, ...graph.drift.broken].filter((d) => nodes.has(d.node) && d.source === "extractor" && d.field === "effects_declared");
  checks.push({
    name: "drift",
    ok: drift.length === 0,
    output: drift.length === 0 ? "The code's side effects match the contracts." : drift.map((d) => `${d.node}: ${d.op === "add" ? "+" : "−"} ${d.field}${d.unit ? ` ${d.unit}` : ""} ${d.value}`).join("\n"),
  });
  return checks;
};

/** A tool call's input as a record: its own fields, or none when it is not an object. */
const inputRecord = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null ? Object.fromEntries(Object.entries(v)) : {});

/** A one-line note for a tool call in the transcript. */
function toolNote(name: string, input: Record<string, unknown>): string {
  const short = name.startsWith(`mcp__${MCP_NAME}__`) ? name.slice(`mcp__${MCP_NAME}__`.length) : name;
  const arg = input.file_path ?? input.path ?? input.pattern ?? input.id ?? input.node_id ?? input.filter ?? "";
  return `${short} ${typeof arg === "string" ? arg : JSON.stringify(arg)}`.trim();
}

/**
 * Builds (SPEC §7.5, step 2) for one repo. A Build is Agent SDK turns with the user's Claude
 * Code login, the Read/Glob/Grep/Edit/Write tools limited to the repo outside `.topology/`,
 * and the Patchbay read tools plus `stage_diff`. After each turn Patchbay runs the checks;
 * a failed check goes back to the agent, at most `MAX_ATTEMPTS` runs in all. One Build runs
 * at a time, and its request is the active request while it runs, so the drift its edits
 * cause is linked to it.
 */
export class Builds {
  private readonly run: Run;
  private readonly check: Checker;
  private readonly model: string;
  private readonly running = new Map<string, AbortController>();
  /** Free-mode Discussions changing code: each counts as the repo's one code-change task (SPEC §7.3). */
  private readonly holds = new Set<string>();

  constructor(
    private readonly root: string,
    private readonly opts: BuildsOptions = {},
  ) {
    this.run = opts.run ?? query;
    this.check = opts.check ?? runChecks;
    this.model = opts.model ?? BUILD_MODEL;
  }

  private file(id: string) {
    if (!/^build-[0-9a-z-]+$/.test(id)) { throw new Error(`bad build id ${id}`); }
    return path.join(buildsDir(this.root), `${id}.json`);
  }

  get(id: string): Build | null {
    let b: Build;
    try {
      b = JSON.parse(fs.readFileSync(this.file(id), "utf8")) as Build;
    } catch {
      return null;
    }
    if ((b.state === "running" || b.state === "checking") && !this.running.has(id)) { return { ...b, state: "error", error: "interrupted: Patchbay stopped during this build" }; }
    return b;
  }

  list(): Array<Build> {
    let names: Array<string>;
    try {
      names = fs.readdirSync(buildsDir(this.root));
    } catch {
      return [];
    }
    return names
      .filter((n) => n.endsWith(".json"))
      .map((n) => this.get(n.slice(0, -5)))
      .filter((b): b is Build => b !== null)
      .sort((a, b) => b.created.localeCompare(a.created));
  }

  private save(b: Build) {
    fs.mkdirSync(buildsDir(this.root), { recursive: true });
    fs.writeFileSync(this.file(b.id), JSON.stringify(b, null, 2) + "\n");
    this.opts.onChange?.();
  }

  /**
   * Start a Build for a request's committed agent diffs and tickets. Refused while another
   * Build runs, or when the request has nothing to build. Runs in the background.
   */
  start(request: string): { id: string; done: Promise<void> } {
    if (this.running.size > 0) { throw new Error("another build is running"); }
    if (this.holds.size > 0) { throw new Error("a Discussion is changing code: finish or clear it first"); }
    const { nodes } = readIntent(this.root);
    const req = nodes.find((n) => n.id === request && n.kind === "request");
    if (!req) { throw new Error(`unknown request "${request}"`); }
    const goal = buildGoal(nodes, request);
    const tickets = buildTickets(nodes, request);
    if (goal.length + tickets.length === 0) { throw new Error("nothing to build: no committed agent diffs or tickets that need code"); }
    const stamp = now().replaceAll(/[-:T.Z]/g, "").slice(0, 14);
    const b: Build = {
      id: `build-${stamp}-${Math.random().toString(36).slice(2, 6)}`,
      request,
      state: "running",
      goal,
      tickets: tickets.map((t) => t.id),
      edited: [],
      attempts: 0,
      sessionId: null,
      created: now(),
      messages: [],
    };
    this.save(b);
    const abort = new AbortController();
    this.running.set(b.id, abort);
    const previous = activeRequest(this.root);
    setActiveRequest(this.root, request);
    const done = (async () => {
      try {
        await this.loop(b.id, await this.firstPrompt(req.title, req.body, goal, tickets), abort);
      } finally {
        this.running.delete(b.id);
        if (activeRequest(this.root) === request) { setActiveRequest(this.root, previous); }
        this.opts.onChange?.();
      }
    })();
    return { id: b.id, done };
  }

  /** True while a Build runs. */
  isRunning(): boolean {
    return this.running.size > 0;
  }

  /**
   * Take the one code-change task for a free-mode Discussion. False while a Build runs or
   * another Discussion holds it. Held until `release`.
   */
  hold(key: string): boolean {
    if (this.holds.has(key)) { return true; }
    if (this.running.size > 0 || this.holds.size > 0) { return false; }
    this.holds.add(key);
    return true;
  }

  release(key: string): void {
    this.holds.delete(key);
  }

  /** Record work done without a Build as a `done` Build, so its request shows Commit code: a free-mode Discussion's (SPEC §7.3), or outside edits (§3.2.1). */
  record(b: Pick<Build, "request" | "edited" | "checks" | "attempts" | "messages"> & { source?: Build["source"] }): Build {
    const stamp = now().replaceAll(/[-:T.Z]/g, "").slice(0, 14);
    const build: Build = { id: `build-${stamp}-${Math.random().toString(36).slice(2, 6)}`, source: "discussion", state: "done", goal: [], sessionId: null, created: now(), ...b };
    this.save(build);
    return build;
  }

  /** Run the checks of SPEC §7.5 on these Contract Nodes, with this repo's checker. */
  checks(nodes: Array<string>): Promise<Array<BuildCheck>> {
    return this.check(this.root, nodes);
  }

  /** Stop a running Build. Its edits stay in the working tree. */
  stop(id: string): void {
    const abort = this.running.get(id);
    if (!abort) { return; }
    abort.abort();
    const b = this.get(id);
    if (b) { this.save({ ...b, state: "error", error: "stopped" }); }
  }

  /** Delete a Build that is not running, and its SDK session. */
  async remove(id: string): Promise<void> {
    const b = this.get(id);
    if (!b || this.running.has(id)) { return; }
    fs.rmSync(this.file(id), { force: true });
    if (b.sessionId) { await (this.opts.deleteSession ?? deleteSession)(b.sessionId, { dir: this.root }).catch(() => {}); }
    this.opts.onChange?.();
  }

  private async firstPrompt(title: string, body: string, goal: Array<AcceptedDiff>, tickets: Array<IntentNode>): Promise<string> {
    const tools = new Map(patchbayTools(this.root).map((t) => [t.name, t]));
    const parts = [`Request: ${title}\n${body}`];
    if (goal.length > 0) {
      const readNode = tools.get("read_node");
      if (!readNode) { throw new Error("expected patchbayTools to include read_node"); }
      const diffs = goal.map((d) => `- ${d.node}: ${d.op === "add" ? "add" : "remove"} ${d.field}${d.unit ? ` for ${d.unit}` : ""}: ${d.value}${d.rationale ? `\n  Why: ${d.rationale}` : ""}`);
      const read = await Promise.all(
        [...new Set(goal.map((d) => d.node))].map(async (n) => `<node id="${n}">\n${await readNode.handler({ id: n }).catch((error: unknown) => (error instanceof Error ? error.message : String(error)))}\n</node>`),
      );
      parts.push(`Accepted contract changes to build:\n${diffs.join("\n")}`, `The nodes as they are now:\n${read.join("\n")}`);
    }
    if (tickets.length > 0) {
      const text = tickets.map((t) => `<ticket id="${t.id}" title="${t.title}">\n${t.purpose ? `Purpose: ${t.purpose}\n\n` : ""}${t.body.trim()}\n</ticket>`);
      parts.push(`Accepted tickets to build:\n${text.join("\n")}`);
    }
    return parts.join("\n\n");
  }

  /** Agent turns and checks until the checks pass, the agent proposes a contract change, or attempts run out. */
  private async loop(id: string, prompt: string, abort: AbortController): Promise<void> {
    const current = (): Build => {
      const b = this.get(id);
      if (!b) { throw new Error(`no build ${id}`); }
      return b;
    };
    for (let next: string | null = prompt; next; ) {
      const stagedBefore = new Set(readAgentDiffs(this.root).map((d) => d.id));
      if (!(await this.turn(id, next, abort))) { return; }
      let b = current();
      // A contract change the agent proposed stops the build: the developer decides.
      const proposed = readAgentDiffs(this.root).filter((d) => d.request === b.request && !stagedBefore.has(d.id));
      if (proposed.length > 0) {
        this.save({ ...b, state: "proposed", error: `The agent proposed ${proposed.length} contract change(s). Review them in Staged, then commit the contract and build again.` });
        return;
      }
      this.save({ ...b, state: "checking" });
      const nodes = changedNodes(b.goal, b.edited);
      const checks = await traceSpan("build checks {id}", { id, nodes: nodes.join(",") }, () => this.check(this.root, nodes));
      if (abort.signal.aborted) { return; }
      b = { ...current(), checks, attempts: b.attempts + 1 };
      const failed = checks.filter((c) => !c.ok);
      if (failed.length === 0) {
        b.state = "done";
        this.save(b);
        setRequestMeta(this.root, b.request, { built_at: now() });
        const summary = [...b.messages].reverse().find((m) => m.role === "assistant")?.text;
        if (summary) { appendRequestBody(this.root, b.request, `Built:\n\n${summary}`); }
        return;
      }
      if (b.attempts >= MAX_ATTEMPTS) {
        this.save({ ...b, state: "error", error: `checks still fail after ${b.attempts} runs: ${failed.map((c) => c.name).join(", ")}` });
        return;
      }
      b.state = "running";
      b.messages.push({ role: "user", text: `Checks failed: ${failed.map((c) => c.name).join(", ")}`, at: now() });
      this.save(b);
      next = checksFailedPrompt(failed);
    }
  }

  private options(b: Build, abort: AbortController, telemetryEnv: Record<string, string> = {}): Options {
    const allowed = [...patchbayTools(this.root).filter(buildTools).map((t) => sdkToolName(t.name)), "Read", "Glob", "Grep"];
    return {
      model: this.model,
      systemPrompt: BUILD_PROMPT,
      cwd: this.root,
      tools: CODE_TOOLS,
      mcpServers: { [MCP_NAME]: sdkMcpServer(this.root, buildTools, { request: b.request }) },
      strictMcpConfig: true,
      allowedTools: allowed,
      // Edit and Write are not pre-approved: canUseTool decides each one by its path.
      permissionMode: "default",
      canUseTool: this.canUseTool(b.id),
      settingSources: [],
      maxTurns: 60,
      abortController: abort,
      ...(b.sessionId ? { resume: b.sessionId } : {}),
      env: { ...process.env, ...telemetryEnv, CLAUDE_AGENT_SDK_CLIENT_APP: "patchbay" },
    };
  }

  /** The permission check of `pathPermission`, with edits recorded on the Build. */
  canUseTool(id: string): CanUseTool {
    return async (name, input) => {
      const goal = new Set((this.get(id)?.goal ?? []).map((d) => d.node));
      const p = pathPermission(this.root, name, input, "a build", goal);
      if (!p.allow) { return { behavior: "deny", message: p.message }; }
      const b = p.edit ? this.get(id) : null;
      if (b && p.edit && !b.edited.includes(p.edit)) { this.save({ ...b, edited: [...b.edited, p.edit].sort() }); }
      return { behavior: "allow", updatedInput: input };
    };
  }

  /** One agent turn. False when it failed or was stopped (the Build then says why). */
  private async turn(id: string, prompt: string, abort: AbortController): Promise<boolean> {
    const current = (): Build => {
      const b = this.get(id);
      if (!b) { throw new Error(`no build ${id}`); }
      return b;
    };
    const push = (m: Omit<DiscussionMessage, "at">) => {
      const b = current();
      b.messages.push({ ...m, at: now() });
      this.save(b);
    };
    try {
      let result: Extract<SDKMessage, { type: "result" }> | undefined;
      const info = { kind: "build" as const, id, model: this.model, attempt: current().attempts ?? 0 };
      for await (const m of traceTurn(info, (env) => this.run({ prompt, options: this.options(current(), abort, env) }))) {
        if (abort.signal.aborted) { return false; }
        const b = current();
        if (!b.sessionId && "session_id" in m && m.session_id) { this.save({ ...b, sessionId: m.session_id }); }
        if (m.type === "assistant") {
          for (const block of m.message.content) {
            if (block.type === "text" && block.text.trim()) { push({ role: "assistant", text: block.text.trim() }); }
            else if (block.type === "tool_use") { push({ role: "tool", text: toolNote(block.name, inputRecord(block.input)) }); }
          }
        } else if (m.type === "result") { result = m; }
      }
      if (abort.signal.aborted) { return false; }
      if (!result) { throw new Error("Claude Code exited without a result"); }
      if (result.subtype !== "success") { throw new Error(result.errors.join("; ") || result.subtype); }
      if (result.is_error) { throw new Error(result.result || "Claude Code returned an error"); }
      return true;
    } catch (error) {
      if (abort.signal.aborted) { return false; }
      const b = this.get(id);
      if (b) { this.save({ ...b, state: "error", error: error instanceof Error ? error.message : String(error) }); }
      return false;
    }
  }
}
