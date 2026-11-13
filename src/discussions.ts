import fs from "node:fs";
import path from "node:path";
import { deleteSession, query, type Options, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { MCP_NAME, sdkMcpServer, sdkToolName } from "./mcp/server.ts";
import { patchbayTools, type PatchbayTool } from "./mcp/tools.ts";
import type { Discussion, DiscussionMessage } from "./server/api.ts";
import { appendRequestBody, readIntent, setRequestStatus, writeRequest } from "./intent.ts";
import { TOPOLOGY_DIR } from "./topology/write.ts";

export type { Discussion, DiscussionMessage, DiscussionState } from "./server/api.ts";

/** Model for Discussion turns. */
export const DISCUSSION_MODEL = "claude-opus-5-5";

/** `.topology/.streams/discussions/`: one JSON file per open Discussion (SPEC §7.3). */
export const discussionsDir = (root: string) => path.join(root, TOPOLOGY_DIR, ".streams", "discussions");

/** Tools before Resolve: everything with `readOnly`. */
const readTools = (t: PatchbayTool) => t.readOnly;
/** Tools during Resolve: the read tools plus the two that only propose changes. */
const resolveTools = (t: PatchbayTool) => t.readOnly || t.name === "stage_diff" || t.name === "add_intent";

export const DISCUSSION_PROMPT = `You discuss one part of a TypeScript codebase with its developer inside Patchbay. Patchbay shows the repo as Contract Nodes (one per source file: exports, functions, declared and actual side effects, tests, linked intent) and Intent Nodes (PRD, ADRs, tickets, invariants, requests). The discussion is bound to the nodes listed in the first message, or, when the first message lists none, to the whole project: then start from search_nodes and read_node to find the parts the developer asks about.

Read what you need with the patchbay tools (read_node, search_nodes, list_neighbors, read_source, run_tests, typecheck) before you answer. You cannot change files. Answer the developer's question directly and name things by their names in the code: file paths, function names, node ids.

When the developer presses Resolve, you get one last message asking you to turn the outcome into proposals. Only then can you call stage_diff and add_intent. Both only propose: the developer accepts or reverts each one in Patchbay.`;

export const RESOLVE_PROMPT = `The developer pressed Resolve. Turn what this discussion decided into proposals:
- stage_diff for each change to an authored field of a node the discussion was about (effects_declared, intent, invariants), with a rationale that says what in the discussion led to it;
- add_intent for a new Intent Node if the discussion made a decision worth recording (an ADR) or found work to do (a ticket).
Propose only what the discussion settled. If it settled nothing that fits, propose nothing. End with one line per proposal, or "Nothing to propose." and why.`;

type Run = typeof query;

export interface DiscussionsOptions {
  model?: string;
  /** Stands in for the Agent SDK's `query` in tests. */
  run?: Run;
  /** Stands in for the Agent SDK's `deleteSession` in tests. */
  deleteSession?: (sessionId: string, opts: { dir: string }) => Promise<void>;
  /** Called after any Discussion changes, e.g. to send a server event. */
  onChange?: () => void;
}

const now = () => new Date().toISOString();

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
    if (!/^disc-[0-9a-z-]+$/.test(id)) throw new Error(`bad discussion id ${id}`);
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
    if (d.state === "running" && !this.running.has(id)) return { ...d, state: "error", error: "interrupted: Patchbay stopped during this turn" };
    return d;
  }

  list(): Discussion[] {
    let names: string[];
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
  start(nodes: string[], text: string): { id: string; done: Promise<void> } {
    if (!text.trim()) throw new Error("empty message");
    const tools = new Map(patchbayTools(this.root).map((t) => [t.name, t]));
    const read = tools.get("read_node")!;
    const stamp = now().replace(/[-:T.Z]/g, "").slice(0, 14);
    const d: Discussion = {
      id: `disc-${stamp}-${Math.random().toString(36).slice(2, 6)}`,
      title: titleOf(text),
      nodes,
      state: "running",
      sessionId: null,
      created: now(),
      messages: [{ role: "user", text, at: now() }],
    };
    this.save(d);
    // Marked running now: reading the bound nodes comes before the turn starts.
    this.running.set(d.id, new AbortController());
    const done = (async () => {
      // The bound nodes go in the first prompt, so the first answer needs no lookup.
      const bound = await Promise.all(nodes.map(async (n) => `<node id="${n}">\n${await read.handler({ id: n }).catch((e: Error) => e.message)}\n</node>`));
      const head = nodes.length > 0 ? `Bound nodes:\n${bound.join("\n")}` : "Bound nodes: none. This discussion is about the whole project.";
      await this.turn(d.id, `${head}\n\n${text}`, readTools);
    })();
    return { id: d.id, done };
  }

  /** The user's next message. Refused while a turn is running. */
  say(id: string, text: string): Promise<void> {
    const d = this.need(id);
    if (!text.trim()) throw new Error("empty message");
    d.messages.push({ role: "user", text, at: now() });
    d.state = "running";
    delete d.error;
    this.save(d);
    return this.turn(id, text, readTools);
  }

  /**
   * One last turn with `stage_diff` and `add_intent`, then delete the Discussion. If the
   * turn fails, the Discussion stays, with the error, so the user can retry or Clear.
   */
  resolve(id: string): Promise<{ ok: boolean; error?: string }> {
    const d = this.need(id);
    // Proposals are linked to a request of the Discussion's own, not to whichever request
    // is active, and the active request is left as it is. A retried Resolve reuses it.
    d.request ??= this.writeRequest(d);
    d.messages.push({ role: "user", text: "Resolve", at: now() });
    d.state = "running";
    delete d.error;
    this.save(d);
    return (async () => {
      await this.turn(id, RESOLVE_PROMPT, resolveTools);
      const after = this.get(id);
      if (!after || after.state === "error") return { ok: false, error: after?.error };
      // The transcript is deleted, so the request keeps the agent's summary of what it proposed.
      const summary = [...after.messages].reverse().find((m) => m.role === "assistant")?.text;
      if (summary) appendRequestBody(this.root, after.request!, `Resolved:\n\n${summary}`);
      setRequestStatus(this.root, after.request!, "done");
      await this.remove(after);
      return { ok: true };
    })();
  }

  /** `Discussion: <title>`, nested under the first bound Intent Node that is not a request. */
  private writeRequest(d: Discussion): string {
    const intent = new Map(readIntent(this.root).nodes.map((n) => [n.id, n]));
    const parent = d.nodes.find((n) => intent.has(n) && intent.get(n)!.kind !== "request");
    const first = d.messages.find((m) => m.role === "user")?.text ?? "";
    return writeRequest(this.root, `Discussion: ${d.title}`, `${first}\n\nBound nodes: ${d.nodes.length > 0 ? d.nodes.join(", ") : "none (the whole project)"}`, new Date(), parent);
  }

  /** Stop any running turn and delete the Discussion and its SDK session. Nothing is staged. */
  async clear(id: string): Promise<void> {
    const d = this.get(id);
    if (!d) return;
    this.running.get(id)?.abort();
    await this.remove(d);
  }

  private need(id: string): Discussion {
    const d = this.get(id);
    if (!d) throw new Error(`no discussion ${id}`);
    if (this.running.has(id)) throw new Error("the agent is still answering");
    return d;
  }

  private async remove(d: Discussion) {
    fs.rmSync(this.file(d.id), { force: true });
    if (d.sessionId) {
      await (this.opts.deleteSession ?? deleteSession)(d.sessionId, { dir: this.root }).catch(() => {});
    }
    this.opts.onChange?.();
  }

  private options(d: Discussion, include: (t: PatchbayTool) => boolean, abort: AbortController): Options {
    const allowed = patchbayTools(this.root).filter(include).map((t) => sdkToolName(t.name));
    return {
      model: this.model,
      systemPrompt: DISCUSSION_PROMPT,
      cwd: this.root,
      tools: [],
      mcpServers: { [MCP_NAME]: sdkMcpServer(this.root, include, d.request ? { request: d.request } : {}) },
      strictMcpConfig: true,
      allowedTools: allowed,
      // Anything not in allowedTools is denied without asking: there is no one to ask.
      permissionMode: "dontAsk",
      settingSources: [],
      maxTurns: 30,
      abortController: abort,
      ...(d.sessionId ? { resume: d.sessionId } : {}),
      env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: "patchbay" },
    };
  }

  private async turn(id: string, prompt: string, include: (t: PatchbayTool) => boolean): Promise<void> {
    const abort = this.running.get(id) ?? new AbortController();
    this.running.set(id, abort);
    if (abort.signal.aborted) return void this.running.delete(id);
    let d = this.get(id)!;
    const push = (m: Omit<DiscussionMessage, "at">) => {
      d.messages.push({ ...m, at: now() });
      this.save(d);
    };
    try {
      let result: Extract<SDKMessage, { type: "result" }> | undefined;
      for await (const m of this.run({ prompt, options: this.options(d, include, abort) })) {
        if (abort.signal.aborted) return;
        if (!d.sessionId && "session_id" in m && m.session_id) {
          d.sessionId = m.session_id;
          this.save(d);
        }
        if (m.type === "assistant") {
          for (const block of m.message.content) {
            if (block.type === "text" && block.text.trim()) push({ role: "assistant", text: block.text.trim() });
            else if (block.type === "tool_use") push({ role: "tool", text: toolNote(block.name, block.input as Record<string, unknown>) });
          }
        } else if (m.type === "result") result = m;
      }
      if (abort.signal.aborted || !this.get(id)) return;
      if (!result) throw new Error("Claude Code exited without a result");
      if (result.subtype !== "success") throw new Error(result.errors.join("; ") || result.subtype);
      if (result.is_error) throw new Error(result.result || "Claude Code returned an error");
      d.state = "awaiting_review";
      this.save(d);
    } catch (e) {
      if (abort.signal.aborted || !this.get(id)) return;
      d = this.get(id)!;
      d.state = "error";
      d.error = (e as Error).message;
      this.save(d);
    } finally {
      this.running.delete(id);
    }
  }
}
