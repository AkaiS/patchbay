import fs from "node:fs";
import path from "node:path";
import { deleteSession, query } from "@anthropic-ai/claude-agent-sdk";
import type { CanUseTool, Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { changedNodes, checksFailedPrompt, CODE_TOOLS, inside, MAX_ATTEMPTS, pathPermission, runChecks } from "./builds.ts";
import type { Builds, Checker } from "./builds.ts";
import { MCP_NAME, sdkMcpServer, sdkToolName } from "./mcp/server.ts";
import { patchbayTools } from "./mcp/tools.ts";
import type { PatchbayTool } from "./mcp/tools.ts";
import type { Discussion } from "./server/api.ts";
import { activeRequest, appendRequestBody, readIntent, setActiveRequest, setRequestMeta, setRequestStatus, writeRequest } from "./intent.ts";
import { TOPOLOGY_DIR } from "./topology/write.ts";
import { buildGoal } from "./commit.ts";
import { traceSpan, traceTurn } from "./telemetry.ts";
import { readGraph } from "./server/server.ts";

export type { Discussion, DiscussionMessage, DiscussionState } from "./server/api.ts";

/** Model for Discussion turns. */
export const DISCUSSION_MODEL = "claude-opus-5-5";

/** `.topology/.streams/discussions/`: one JSON file per open Discussion (SPEC §7.3). */
export const discussionsDir = (root: string) => path.join(root, TOPOLOGY_DIR, ".streams", "discussions");

/** Tools before Resolve: everything with `readOnly`. */
const readTools = (t: PatchbayTool) => t.readOnly;
/** Tools during Resolve: the read tools plus the two that only propose changes. */
const resolveTools = (t: PatchbayTool) => t.readOnly || t.name === "stage_diff" || t.name === "add_intent";
const issueTools = (t: PatchbayTool) => t.readOnly || t.name === "add_intent";

export const DISCUSSION_PROMPT = `You discuss one part of a TypeScript codebase with its developer inside Patchbay. Patchbay shows the repo as Contract Nodes (one per source file: exports, functions, declared and actual side effects, tests, linked intent) and Intent Nodes (PRD, ADRs, tickets, invariants, requests). The discussion is bound to the nodes listed in the first message, or, when the first message lists none, to the whole project: then start from search_nodes and read_node to find the parts the developer asks about.

Read what you need with the patchbay tools (read_node, search_nodes, list_neighbors, read_source, run_tests, typecheck) before you answer. You cannot change files. Answer the developer's question directly and name things by their names in the code: file paths, function names, node ids.

When the developer presses Resolve, you get one last message asking you to turn the outcome into proposals. Only then can you call stage_diff and add_intent. Both only propose: the developer accepts or reverts each one in Patchbay.`;

export const FREE_PROMPT = `You work on a TypeScript codebase with its developer inside Patchbay, the way a coding agent does: when the developer asks for a change, make it. Patchbay shows the repo as Contract Nodes (one per source file: exports, functions, declared and actual side effects, tests, linked intent) and Intent Nodes (PRD, ADRs, tickets, invariants, requests).

Read code with Read, Glob and Grep, and the graph with the patchbay tools (search_nodes, read_node, list_neighbors, read_source). Change code with Edit and Write. You cannot edit .topology/ (Patchbay's own files) and you have no shell: run the patchbay typecheck and run_tests tools to check your work. Patchbay stages the contract drift your edits cause for the developer to accept or revert.

To change a contract's authored fields (effects_declared, intent, invariants) call stage_diff with a rationale; to record a decision or work to do, call add_intent. Both only propose.

When the developer presses Finish, Patchbay checks that tsc passes, that the tests linked to the files you edited pass, and that their side effects match their contracts. A failed check comes back to you as the next message.

Name things by their names in the code: file paths, function names, node ids. After a change, end with one line per file you changed and what changed in it.`;

export const RESOLVE_PROMPT = `The developer pressed Resolve. Turn what this discussion decided into proposals:
- stage_diff for each change to an authored field of a node the discussion was about (effects_declared, intent, invariants), with a rationale that says what in the discussion led to it;
- add_intent for a new Intent Node if the discussion made a decision worth recording (an ADR) or found work to do (a ticket).
Propose only what the discussion settled. If it settled nothing that fits, propose nothing. End with one line per proposal, or "Nothing to propose." and why.`;

/** "Resolve as issue" (SPEC §7.3): record the problem, choose no fix. */
export const ISSUE_PROMPT = `The developer pressed "Resolve as issue". They want the problem this discussion found recorded, without deciding how to solve it yet. Call add_intent once, with kind "issue":
- title: names the problem, not a fix;
- body (Markdown): what is wrong and where it shows; the evidence (files, functions, diffs, with ids or paths); what is still unclear, and the options discussed with their trade-offs, without choosing one;
- parent: the bound Intent Node it belongs under, if the discussion was about one.
End with the issue's title on one line.`;

type Run = typeof query;

export interface DiscussionsOptions {
  model?: string;
  /** Stands in for the Agent SDK's `query` in tests. */
  run?: Run;
  /** Stands in for the Agent SDK's `deleteSession` in tests. */
  deleteSession?: (sessionId: string, opts: { dir: string }) => Promise<void>;
  /** Called after any Discussion changes, e.g. to send a server event. */
  onChange?: () => void;
  /** The repo's Builds: free mode shares their one code-change task and Finish records a Build. Without it, free mode is off. */
  builds?: Builds;
  /** Finish's checks. Stands in for the real checks in tests. */
  check?: Checker;
}

const now = () => new Date().toISOString();

/** A tool call's input as a record: its own fields, or none when it is not an object. */
const inputRecord = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null ? Object.fromEntries(Object.entries(v)) : {});

/** A short title from the user's first message. */
function titleOf(text: string): string {
  const line = text.trim().split("\n")[0];
  return line.length > 60 ? `${line.slice(0, 57)}…` : line;
}

/** A one-line note for a tool call in the transcript, e.g. `read_node src/store.ts`. */
function toolNote(name: string, input: Record<string, unknown>): string {
  const short = name.startsWith(`mcp__${MCP_NAME}__`) ? name.slice(`mcp__${MCP_NAME}__`.length) : name;
  const arg = input.id ?? input.node_id ?? input.path ?? input.query ?? input.title ?? input.filter ?? "";
  return `${short} ${typeof arg === "string" ? arg : JSON.stringify(arg)}`.trim();
}

/** At most this many nodes bound by "Narrow to these", as for Discuss on a selection. */
export const MAX_BOUND = 20;

/**
 * The Contract Node a tool call read (touched nodes, SPEC §7.3): `read_node` of a contract id,
 * source path or `<source>#<function>`; `read_source` of a path; `Read` of a file. Undefined
 * for other tools and for Intent Nodes. `bySource` maps source paths to contract ids.
 */
export function readTarget(root: string, name: string, input: Record<string, unknown>, bySource: Map<string, string>): string | undefined {
  const short = name.startsWith(`mcp__${MCP_NAME}__`) ? name.slice(`mcp__${MCP_NAME}__`.length) : name;
  const ids = new Set(bySource.values());
  if (short === "read_node" && typeof input.id === "string") {
    const id = input.id.split("#")[0];
    return ids.has(id) ? id : bySource.get(id);
  }
  const raw = short === "read_source" ? input.path : short === "Read" ? input.file_path : undefined;
  if (typeof raw !== "string") { return undefined; }
  const rel = inside(root, raw);
  return rel === undefined ? undefined : bySource.get(rel);
}

/**
 * Discussions (SPEC §7.3) for one repo. Each turn is one Agent SDK `query()` with the
 * user's Claude Code login, no built-in tools, no settings or CLAUDE.md files, and the
 * Patchbay MCP server in process: read-only tools until Resolve, plus `stage_diff` and
 * `add_intent` during Resolve. Turns after the first resume the same SDK session.
 * The transcript is stored in `.streams/discussions/<id>.json`; Resolve and Clear delete
 * it and the SDK session.
 */
export class Discussions {
  private readonly run: Run;
  private readonly model: string;
  private readonly running = new Map<string, AbortController>();

  constructor(
    private readonly root: string,
    private readonly opts: DiscussionsOptions = {},
  ) {
    this.run = opts.run ?? query;
    this.model = opts.model ?? DISCUSSION_MODEL;
  }

  private file(id: string) {
    if (!/^disc-[0-9a-z-]+$/.test(id)) { throw new Error(`bad discussion id ${id}`); }
    return path.join(discussionsDir(this.root), `${id}.json`);
  }

  get(id: string): Discussion | null {
    let d: Discussion;
    try {
      d = JSON.parse(fs.readFileSync(this.file(id), "utf8")) as Discussion;
    } catch {
      return null;
    }
    // A turn this process is not running was cut off by a restart.
    if ((d.state === "running" || d.state === "checking") && !this.running.has(id)) { return { ...d, state: "error", error: "interrupted: Patchbay stopped during this turn" }; }
    // "Waiting for contract" ends for each locked node once the request commits a contract change on it.
    if (d.waitingContract?.length) {
      const committed = new Set(d.request ? buildGoal(readIntent(this.root).nodes, d.request).map((x) => x.node) : []);
      const waiting = d.waitingContract.filter((n) => !committed.has(n));
      d = { ...d, waitingContract: waiting.length ? waiting : undefined };
    }
    return d;
  }

  list(): Array<Discussion> {
    let names: Array<string>;
    try {
      names = fs.readdirSync(discussionsDir(this.root));
    } catch {
      return [];
    }
    return names
      .filter((n) => n.endsWith(".json"))
      .map((n) => this.get(n.slice(0, -5)))
      .filter((d): d is Discussion => d !== null)
      .sort((a, b) => b.created.localeCompare(a.created));
  }

  private save(d: Discussion) {
    fs.mkdirSync(discussionsDir(this.root), { recursive: true });
    fs.writeFileSync(this.file(d.id), JSON.stringify(d, null, 2) + "\n");
    this.opts.onChange?.();
  }

  /**
   * Start a Discussion bound to `nodes` with the user's first message, or about the whole
   * project when `nodes` is empty. Its first turn runs in the background.
   */
  start(nodes: Array<string>, text: string): { id: string; done: Promise<void> } {
    if (!text.trim()) { throw new Error("empty message"); }
    const stamp = now().replaceAll(/[-:T.Z]/g, "").slice(0, 14);
    const d: Discussion = {
      id: `disc-${stamp}-${Math.random().toString(36).slice(2, 6)}`,
      title: titleOf(text),
      nodes,
      state: "running",
      sessionId: null,
      // A whole-project Discussion starts in free mode (SPEC §7.3).
      ...(nodes.length === 0 && this.opts.builds ? { free: true } : {}),
      created: now(),
      messages: [{ role: "user", text, at: now() }],
    };
    this.save(d);
    // Marked running now: reading the bound nodes comes before the turn starts.
    const abort = new AbortController();
    this.running.set(d.id, abort);
    const done = (async () => {
      // The bound nodes go in the first prompt, so the first answer needs no lookup.
      const head = nodes.length > 0 ? `Bound nodes:\n${await this.boundText(nodes)}` : "Bound nodes: none. This discussion is about the whole project.";
      await this.turn(d.id, `${head}\n\n${text}`, false, abort);
    })();
    return { id: d.id, done };
  }

  /**
   * The user's next message. Refused while a turn is running. After "Narrow to these" the
   * prompt starts with `read_node` of the new bound nodes.
   */
  say(id: string, text: string): Promise<void> {
    const d = this.need(id);
    if (!text.trim()) { throw new Error("empty message"); }
    const narrowed = d.narrowed === true;
    // Revert put files back behind the agent's back: its next prompt says which.
    const reverted = d.reverted ? `The developer reverted your edits: these files are back as they were before you edited them: ${d.reverted.join(", ")}.\n\n` : "";
    d.messages.push({ role: "user", text, at: now() });
    d.state = "running";
    delete d.error;
    delete d.narrowed;
    delete d.reverted;
    this.save(d);
    if (!narrowed) { return this.turn(id, `${reverted}${text}`).then(() => {}); }
    // Marked running now, as in `start`: reading the new bound nodes comes before the turn.
    const abort = new AbortController();
    this.running.set(id, abort);
    return this.boundText(d.nodes).then((bound) =>
      this.turn(id, `${reverted}The developer narrowed this discussion to these nodes; it is now about them:\n${bound}\n\n${text}`, false, abort).then(() => {}),
    );
  }

  /**
   * Stop (SPEC §7.3): end the running turn, or Finish's checks, and keep the transcript and
   * the SDK session. The Discussion waits for the user's next message.
   */
  stop(id: string): void {
    const d = this.get(id);
    if (!d) { throw new Error(`no discussion ${id}`); }
    const abort = this.running.get(id);
    if (!abort) { throw new Error("no turn is running"); }
    abort.abort();
    this.running.delete(id);
    d.messages.push({ role: "tool", text: "Stopped.", at: now() });
    this.save({ ...d, state: "awaiting_review" });
  }

  /**
   * Revert (SPEC §7.3): put back each file the Discussion edited as it was before its first
   * edit here, from `<id>.before.json`, and delete the files it created. A file edited before
   * snapshots were kept stays as it is, in `edited`.
   */
  revert(id: string): Array<string> {
    const d = this.need(id);
    if (!d.edited?.length) { throw new Error("this discussion has not changed code"); }
    const before = this.readBefore(id);
    const done: Array<string> = [];
    for (const rel of d.edited) {
      if (!(rel in before)) { continue; }
      const abs = path.join(this.root, rel);
      const was = before[rel];
      if (was === null) { fs.rmSync(abs, { force: true }); }
      else {
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, Buffer.from(was, "base64"));
      }
      done.push(rel);
    }
    if (done.length === 0) { throw new Error("no saved copies of these files: they were edited before Revert existed"); }
    const left = d.edited.filter((f) => !done.includes(f));
    fs.rmSync(this.beforeFile(id), { force: true });
    if (left.length > 0) { this.writeBefore(id, Object.fromEntries(left.filter((f) => f in before).map((f) => [f, before[f]]))); }
    else { this.opts.builds?.release(id); }
    d.messages.push({ role: "tool", text: `Reverted: ${done.join(", ")}`, at: now() });
    this.save({ ...d, edited: left, reverted: [...new Set([...(d.reverted ?? []), ...done])].sort(), checks: undefined });
    return done;
  }

  private beforeFile(id: string) {
    return this.file(id).replace(/\.json$/, ".before.json");
  }

  /** Free mode: each edited file's content (base64) before the Discussion's first edit of it, or null when it did not exist. */
  private readBefore(id: string): Record<string, string | null> {
    try {
      return JSON.parse(fs.readFileSync(this.beforeFile(id), "utf8")) as Record<string, string | null>;
    } catch {
      return {};
    }
  }

  private writeBefore(id: string, all: Record<string, string | null>) {
    fs.writeFileSync(this.beforeFile(id), JSON.stringify(all) + "\n");
  }

  /** `<node>` blocks with `read_node` of each node, for a prompt. */
  private async boundText(nodes: Array<string>): Promise<string> {
    const read = patchbayTools(this.root).find((t) => t.name === "read_node");
    if (!read) { throw new Error("expected patchbayTools to include read_node"); }
    const blocks = await Promise.all(nodes.map(async (n) => `<node id="${n}">\n${await read.handler({ id: n }).catch((error: unknown) => (error instanceof Error ? error.message : String(error)))}\n</node>`));
    return blocks.join("\n");
  }

  /**
   * "Narrow to these" (SPEC §7.3): bind the Discussion to these Contract Nodes, at most
   * `MAX_BOUND`. The next turn's prompt carries their `read_node`; free mode stays as it was.
   */
  narrow(id: string, nodes: Array<string>): void {
    const d = this.need(id);
    const ids = new Set(readGraph(this.root).contracts.map((c) => c.id));
    const chosen = [...new Set(nodes)];
    if (chosen.length === 0) { throw new Error("choose at least one file"); }
    if (chosen.length > MAX_BOUND) { throw new Error(`at most ${MAX_BOUND} files`); }
    const unknown = chosen.filter((n) => !ids.has(n));
    if (unknown.length > 0) { throw new Error(`not Contract Nodes: ${unknown.join(", ")}`); }
    this.save({ ...d, nodes: chosen, narrowed: true });
  }

  /**
   * Turn free mode on or off ("Contract first" turns it off). Only for a Discussion about the
   * whole project, and not once free mode has edited: Finish or Clear it first.
   */
  setFree(id: string, free: boolean): void {
    const d = this.need(id);
    if (free && d.nodes.length > 0) { throw new Error("free mode is for discussions about the whole project"); }
    if (free && !this.opts.builds) { throw new Error("free mode is not available"); }
    if (!free && d.edited?.length) { throw new Error("this discussion has changed code: finish or clear it first"); }
    this.save({ ...d, free });
  }

  /**
   * Finish a free-mode Discussion that edited (SPEC §7.3): run the checks of §7.5 on the
   * edited files; failed checks go back to the agent, at most `MAX_ATTEMPTS` runs. When they
   * pass, record a `done` Build, set `built_at`, append "Built:", restore the active request
   * and delete the Discussion.
   */
  finish(id: string): Promise<{ ok: boolean; error?: string }> {
    const d = this.need(id);
    const builds = this.opts.builds;
    if (!builds || !d.free || !d.edited?.length || !d.request) { throw new Error("only a free-mode discussion that changed code can finish"); }
    const request = d.request;
    d.messages.push({ role: "user", text: "Finish", at: now() });
    delete d.error;
    this.save({ ...d, state: "checking" });
    const abort = new AbortController();
    this.running.set(id, abort);
    return (async () => {
      for (let attempts = 1; ; attempts++) {
        // Stop or Clear: the controller is aborted and already out of `running`.
        if (abort.signal.aborted) { return { ok: false, error: "stopped" }; }
        this.running.set(id, abort);
        let cur = this.get(id);
        if (!cur) { return { ok: false, error: "cleared" }; }
        this.save({ ...cur, state: "checking" });
        const nodes = changedNodes([], cur.edited ?? []);
        const checks = await traceSpan("discussion checks {id}", { id, nodes: nodes.join(",") }, () => (this.opts.check ?? runChecks)(this.root, nodes));
        cur = this.get(id);
        if (!cur || abort.signal.aborted) { return { ok: false, error: "stopped" }; }
        const failed = checks.filter((c) => !c.ok);
        if (failed.length === 0) {
          builds.record({ request, edited: cur.edited ?? [], checks, attempts, messages: cur.messages });
          setRequestMeta(this.root, request, { built_at: now() });
          const summary = [...cur.messages].reverse().find((m) => m.role === "assistant")?.text;
          if (summary) { appendRequestBody(this.root, request, `Built:\n\n${summary}`); }
          this.running.delete(id);
          await this.remove(cur);
          return { ok: true };
        }
        if (attempts >= MAX_ATTEMPTS) {
          this.running.delete(id);
          const error = `checks still fail after ${attempts} runs: ${failed.map((c) => c.name).join(", ")}`;
          this.save({ ...cur, checks, state: "error", error });
          return { ok: false, error };
        }
        cur.messages.push({ role: "user", text: `Checks failed: ${failed.map((c) => c.name).join(", ")}`, at: now() });
        this.save({ ...cur, checks, state: "running" });
        if (!(await this.turn(id, checksFailedPrompt(failed), false, abort))) { return { ok: false, error: this.get(id)?.error ?? "stopped" }; }
      }
    })();
  }

  /**
   * One last turn with `stage_diff` and `add_intent`, then delete the Discussion. If the
   * turn fails, the Discussion stays, with the error, so the user can retry or Clear.
   */
  resolve(id: string, as: "proposals" | "issue" = "proposals"): Promise<{ ok: boolean; error?: string }> {
    const d = this.need(id);
    const issue = as === "issue";
    // Proposals are linked to a request of the Discussion's own, not to whichever request
    // is active, and the active request is left as it is. A retried Resolve reuses it.
    d.request ??= this.writeRequest(d);
    const request = d.request;
    d.messages.push({ role: "user", text: issue ? "Resolve as issue" : "Resolve", at: now() });
    d.state = "running";
    delete d.error;
    this.save(d);
    return (async () => {
      const completed = await this.turn(id, issue ? ISSUE_PROMPT : RESOLVE_PROMPT, issue ? "issue" : true);
      const after = this.get(id);
      if (!completed || !after) { return { ok: false, error: after?.error ?? "stopped" }; }
      // The transcript is deleted, so the request keeps the agent's summary of what it proposed.
      const summary = [...after.messages].reverse().find((m) => m.role === "assistant")?.text;
      if (summary) { appendRequestBody(this.root, request, `Resolved:\n\n${summary}`); }
      setRequestStatus(this.root, request, "done");
      await this.remove(after);
      return { ok: true };
    })();
  }

  /** The Discussion's request, written on first use. */
  private ensureRequest(id: string): string {
    const d = this.get(id);
    if (!d) { throw new Error(`no discussion ${id}`); }
    if (d.request) { return d.request; }
    const request = this.writeRequest(d);
    this.save({ ...d, request });
    return request;
  }

  /** Nodes the Discussion's request has committed agent diffs on: its locked files it may edit (SPEC §7.3). */
  private contractChanges(id: string): Set<string> {
    const request = this.get(id)?.request;
    return new Set(request ? buildGoal(readIntent(this.root).nodes, request).map((d) => d.node) : []);
  }

  /**
   * Free mode's permission check: the Build's (`pathPermission`). The first allowed edit
   * takes the one code-change task and makes the Discussion's request active; each edit is
   * recorded in `edited`.
   */
  canUseTool(id: string): CanUseTool {
    return async (name, input) => {
      const p = pathPermission(this.root, name, input, "a discussion", this.contractChanges(id));
      if (!p.allow) {
        if (p.locked) {
          const d = this.get(id);
          if (d && !d.waitingContract?.includes(p.locked)) { this.save({ ...d, waitingContract: [...(d.waitingContract ?? []), p.locked].sort() }); }
        }
        return { behavior: "deny", message: p.message };
      }
      if (p.edit) {
        if (!this.opts.builds?.hold(id)) { return { behavior: "deny", message: "A Build is changing code in this repo. Wait for it to finish, then try again." }; }
        const request = this.ensureRequest(id);
        const d = this.get(id);
        if (!d) { throw new Error(`no discussion ${id}`); }
        if (d.previousActive === undefined) {
          d.previousActive = activeRequest(this.root);
          setActiveRequest(this.root, request);
        }
        const before = this.readBefore(id);
        if (!(p.edit in before)) {
          const abs = path.join(this.root, p.edit);
          this.writeBefore(id, { ...before, [p.edit]: fs.existsSync(abs) ? fs.readFileSync(abs).toString("base64") : null });
        }
        if (!d.edited?.includes(p.edit)) { d.edited = [...(d.edited ?? []), p.edit].sort(); }
        this.save(d);
      }
      return { behavior: "allow", updatedInput: input };
    };
  }

  /** `Discussion: <title>`, nested under the first bound Intent Node that is not a request. */
  private writeRequest(d: Discussion): string {
    const intent = new Map(readIntent(this.root).nodes.map((n) => [n.id, n]));
    const parent = d.nodes.find((n) => {
      const node = intent.get(n);
      return node !== undefined && node.kind !== "request";
    });
    const first = d.messages.find((m) => m.role === "user")?.text ?? "";
    return writeRequest(this.root, `Discussion: ${d.title}`, `${first}\n\nBound nodes: ${d.nodes.length > 0 ? d.nodes.join(", ") : "none (the whole project)"}`, new Date(), parent);
  }

  /**
   * Stop any running turn and delete the Discussion and its SDK session. Nothing is staged.
   * Free-mode edits stay in the working tree and the request stays, with its drift.
   */
  async clear(id: string): Promise<void> {
    const d = this.get(id);
    if (!d) { return; }
    this.running.get(id)?.abort();
    this.running.delete(id);
    await this.remove(d);
  }

  private need(id: string): Discussion {
    const d = this.get(id);
    if (!d) { throw new Error(`no discussion ${id}`); }
    if (this.running.has(id)) { throw new Error("the agent is still answering"); }
    return d;
  }

  private async remove(d: Discussion) {
    fs.rmSync(this.file(d.id), { force: true });
    fs.rmSync(this.beforeFile(d.id), { force: true });
    // Free mode: give back the code-change task and the active request.
    this.opts.builds?.release(d.id);
    if (d.previousActive !== undefined && d.request && activeRequest(this.root) === d.request) { setActiveRequest(this.root, d.previousActive); }
    if (d.sessionId) {
      await (this.opts.deleteSession ?? deleteSession)(d.sessionId, { dir: this.root }).catch(() => {});
    }
    this.opts.onChange?.();
  }

  /**
   * Outside free mode: no built-in tools, the read tools, and `stage_diff` and `add_intent`
   * only during Resolve. Free mode: the Build's tools and permission check, and the two
   * proposing tools at any turn, linked to the Discussion's request.
   */
  private options(d: Discussion, resolving: boolean | "issue", abort: AbortController, telemetryEnv: Record<string, string> = {}): Options {
    const free = d.free === true && this.opts.builds !== undefined;
    const issue = resolving === "issue";
    const include = issue ? issueTools : free || resolving ? resolveTools : readTools;
    const allowed = patchbayTools(this.root).filter(include).map((t) => sdkToolName(t.name));
    const request = {
      ...(d.request ? { request: d.request } : free ? { request: () => this.ensureRequest(d.id) } : {}),
      ...(issue ? { intentKinds: ["issue" as const] } : {}),
    };
    // "Resolve as issue" only records: no code tools, even in free mode.
    const edits = free && !issue;
    return {
      model: this.model,
      systemPrompt: free ? FREE_PROMPT : DISCUSSION_PROMPT,
      cwd: this.root,
      tools: edits ? CODE_TOOLS : [],
      mcpServers: { [MCP_NAME]: sdkMcpServer(this.root, include, request) },
      strictMcpConfig: true,
      ...(edits
        ? // Edit and Write are not pre-approved: canUseTool decides each one by its path.
          { allowedTools: [...allowed, "Read", "Glob", "Grep"], permissionMode: "default" as const, canUseTool: this.canUseTool(d.id), maxTurns: 60 }
        : // Anything not in allowedTools is denied without asking: there is no one to ask.
          { allowedTools: allowed, permissionMode: "dontAsk" as const, maxTurns: 30 }),
      settingSources: [],
      abortController: abort,
      ...(d.sessionId ? { resume: d.sessionId } : {}),
      env: { ...process.env, ...telemetryEnv, CLAUDE_AGENT_SDK_CLIENT_APP: "patchbay" },
    };
  }

  /**
   * One agent turn. `abort` is the controller `start`, `say` or `finish` put in `running`
   * before their own work; Stop and Clear abort it and take it out. True when the turn ended
   * with an answer.
   */
  private async turn(id: string, prompt: string, resolving: boolean | "issue" = false, given?: AbortController): Promise<boolean> {
    const abort = given ?? new AbortController();
    if (abort.signal.aborted) { return false; }
    this.running.set(id, abort);
    // Re-read before each save: canUseTool records edits in the file while the turn runs.
    const update = (f: (d: Discussion) => void) => {
      const d = this.get(id);
      if (!d) { return; }
      f(d);
      this.save(d);
    };
    const current = (): Discussion => {
      const d = this.get(id);
      if (!d) { throw new Error(`no discussion ${id}`); }
      return d;
    };
    try {
      let result: Extract<SDKMessage, { type: "result" }> | undefined;
      let sessionId = current().sessionId;
      // Source path → contract id, read on the first tool call of the turn.
      let bySource: Map<string, string> | undefined;
      const info = { kind: "discussion" as const, id, model: this.model, free: current().free === true, resolving: resolving !== false };
      for await (const m of traceTurn(info, (env) => this.run({ prompt, options: this.options(current(), resolving, abort, env) }))) {
        if (abort.signal.aborted) { return false; }
        if (!sessionId && "session_id" in m && m.session_id) {
          sessionId = m.session_id;
          update((d) => (d.sessionId = m.session_id ?? null));
        }
        if (m.type === "assistant") {
          for (const block of m.message.content) {
            if (block.type === "text" && block.text.trim()) { update((d) => d.messages.push({ role: "assistant", text: block.text.trim(), at: now() })); }
            else if (block.type === "tool_use") {
              const input = inputRecord(block.input);
              bySource ??= new Map(readGraph(this.root).contracts.map((c) => [c.source, c.id]));
              const touched = readTarget(this.root, block.name, input, bySource);
              update((d) => {
                d.messages.push({ role: "tool", text: toolNote(block.name, input), at: now() });
                if (touched && !d.read?.includes(touched)) { d.read = [...(d.read ?? []), touched].sort(); }
              });
            }
          }
        } else if (m.type === "result") { result = m; }
      }
      if (abort.signal.aborted || !this.get(id)) { return false; }
      if (!result) { throw new Error("Claude Code exited without a result"); }
      if (result.subtype !== "success") { throw new Error(result.errors.join("; ") || result.subtype); }
      if (result.is_error) { throw new Error(result.result || "Claude Code returned an error"); }
      update((d) => (d.state = "awaiting_review"));
      return true;
    } catch (error) {
      if (abort.signal.aborted || !this.get(id)) { return false; }
      update((d) => {
        d.state = "error";
        d.error = error instanceof Error ? error.message : String(error);
      });
      return false;
    } finally {
      if (this.running.get(id) === abort) { this.running.delete(id); }
    }
  }
}
