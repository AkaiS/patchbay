import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { describe, expect, it } from "vitest";
import { createServer, listen, readGraph } from "../src/server/server.ts";
import { Discussions, RESOLVE_PROMPT, discussionsDir } from "../src/discussions.ts";
import { extract } from "../src/extract/index.ts";
import { activeRequest, readIntent, startRequest } from "../src/intent.ts";
import { writeTopology } from "../src/topology/write.ts";

const FIXTURE = path.join(import.meta.dirname, "fixtures/basic");

function freshRepo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-disc-"));
  fs.cpSync(FIXTURE, root, { recursive: true });
  writeTopology(extract(root), { seed: true });
  return root;
}

type Call = { prompt: string; options: Options };

/** A stand-in for `query`: one assistant message per turn; during Resolve it stages a diff, as the agent would. */
function fakeAgent(root: string, reply: (call: Call) => string, fail?: (call: Call) => string | undefined) {
  const calls: Array<Call> = [];
  const run = ((params: { prompt: string; options: Options }) => {
    calls.push(params);
    return (async function* () {
      yield { type: "system", subtype: "init", session_id: "sess-1" };
      if (params.prompt === RESOLVE_PROMPT) {
        // Through the MCP server the session was given, as the agent would call it.
        const server = (params.options.mcpServers!.patchbay as unknown as { instance: { _registeredTools: Record<string, { handler(a: unknown, extra: unknown): Promise<CallToolResult> }> } }).instance;
        await server._registeredTools.stage_diff.handler(
          { node_id: "src/store.ts", field: "effects_declared", unit: "save", op: "add", value: "net_out", rationale: "we agreed save posts to the backup service" },
          {},
        );
      }
      yield {
        type: "assistant",
        session_id: "sess-1",
        message: { content: [{ type: "tool_use", name: "mcp__patchbay__read_node", input: { id: "src/store.ts" } }, { type: "text", text: reply(params) }] },
      };
      const error = fail?.(params);
      yield error
        ? { type: "result", subtype: "error_during_execution", errors: [error], session_id: "sess-1" }
        : { type: "result", subtype: "success", is_error: false, result: reply(params), session_id: "sess-1" };
    })();
  }) as never;
  return { run, calls };
}

describe("Discussions", () => {
  it("binds nodes, keeps a multi-turn transcript with read-only tools, and resumes the SDK session", async () => {
    const root = freshRepo();
    const agent = fakeAgent(root, (c) => `answer ${c.prompt.length}`);
    const deleted: Array<string> = [];
    let changes = 0;
    const ds = new Discussions(root, { run: agent.run, deleteSession: async (id) => void deleted.push(id), onChange: () => changes++ });
    const mine = startRequest(root, "Unrelated work");
    const { id, done } = ds.start(["src/store.ts"], "Does save write files?");
    expect(ds.get(id)!.state).toBe("running");
    await done;
    const d = ds.get(id)!;
    expect(d).toMatchObject({ title: "Does save write files?", nodes: ["src/store.ts"], state: "awaiting_review", sessionId: "sess-1" });
    expect(d.messages.map((m) => m.role)).toEqual(["user", "tool", "assistant"]);
    expect(d.messages[1].text).toBe("read_node src/store.ts");
    // The first prompt carries the bound nodes' contracts.
    expect(agent.calls[0].prompt).toContain('<node id="src/store.ts">');
    expect(agent.calls[0].options).toMatchObject({ tools: [], settingSources: [], permissionMode: "dontAsk", strictMcpConfig: true });
    expect(agent.calls[0].options.resume).toBeUndefined();
    expect(agent.calls[0].options.allowedTools).toContain("mcp__patchbay__read_node");
    expect(agent.calls[0].options.allowedTools).not.toContain("mcp__patchbay__stage_diff");

    await ds.say(id, "And the clock?");
    expect(agent.calls[1]).toMatchObject({ prompt: "And the clock?", options: { resume: "sess-1" } });
    expect(ds.get(id)!.messages).toHaveLength(6);
    expect(changes).toBeGreaterThan(0);
    expect(ds.list().map((x) => x.id)).toEqual([id]);

    // Resolve: write tools allowed, the diff is staged, then the transcript and session are deleted.
    const r = await ds.resolve(id);
    expect(r).toEqual({ ok: true });
    expect(agent.calls[2].options.allowedTools).toEqual(expect.arrayContaining(["mcp__patchbay__stage_diff", "mcp__patchbay__add_intent"]));
    expect(agent.calls[2].options.allowedTools).not.toContain("mcp__patchbay__start_request");
    expect(ds.get(id)).toBeNull();
    expect(fs.readdirSync(discussionsDir(root))).toEqual([]);
    expect(deleted).toEqual(["sess-1"]);
    const staged = readGraph(root).drift.staged.filter((x) => x.source === "agent");
    expect(staged).toHaveLength(1);
    // Linked to the Discussion's own request, which keeps the summary; the active request is untouched.
    const req = readIntent(root).nodes.find((n) => n.title === "Discussion: Does save write files?")!;
    expect(staged[0]).toMatchObject({ field: "effects_declared", unit: "save", value: "net_out", request: req.id });
    expect(req).toMatchObject({ kind: "request", status: "done" });
    expect(req.body).toContain("Bound nodes: src/store.ts");
    expect(req.body).toContain(`Resolved:\n\nanswer ${RESOLVE_PROMPT.length}`);
    expect(activeRequest(root)).toBe(mine);
  });

  it("keeps a failed turn's error, refuses a message while a turn runs, and Clear stages nothing", async () => {
    const root = freshRepo();
    const agent = fakeAgent(root, () => "ok", (c) => (c.prompt === "boom" ? "model overloaded" : undefined));
    const ds = new Discussions(root, { run: agent.run, deleteSession: async () => {} });
    const { id, done } = ds.start(["src/store.ts"], "hi");
    expect(() => ds.say(id, "too soon")).toThrow("still answering");
    await done;
    await ds.say(id, "boom");
    expect(ds.get(id)).toMatchObject({ state: "error", error: "model overloaded" });
    await ds.say(id, "again");
    expect(ds.get(id)!.state).toBe("awaiting_review");
    expect(ds.get(id)!.error).toBeUndefined();
    await ds.clear(id);
    expect(ds.get(id)).toBeNull();
    expect(readGraph(root).drift.staged.filter((x) => x.source === "agent")).toEqual([]);
    expect(() => ds.start(["src/store.ts"], "  ")).toThrow("empty message");
  });

  it("discusses the whole project when no nodes are bound", async () => {
    const root = freshRepo();
    const agent = fakeAgent(root, () => "ok");
    const ds = new Discussions(root, { run: agent.run, deleteSession: async () => {} });
    const { id, done } = ds.start([], "What does this repo do?");
    await done;
    expect(ds.get(id)).toMatchObject({ nodes: [], state: "awaiting_review" });
    expect(agent.calls[0].prompt).toBe("Bound nodes: none. This discussion is about the whole project.\n\nWhat does this repo do?");
    await ds.resolve(id);
    const req = readIntent(root).nodes.find((n) => n.title === "Discussion: What does this repo do?")!;
    expect(req.body).toContain("Bound nodes: none (the whole project)");
  });

  it("a failed Resolve keeps the discussion", async () => {
    const root = freshRepo();
    const agent = fakeAgent(root, () => "ok", (c) => (c.prompt === RESOLVE_PROMPT ? "rate limited" : undefined));
    const ds = new Discussions(root, { run: agent.run, deleteSession: async () => {} });
    const { id, done } = ds.start(["src/store.ts"], "hi");
    await done;
    expect(await ds.resolve(id)).toEqual({ ok: false, error: "rate limited" });
    expect(ds.get(id)!.state).toBe("error");
    // A retry reuses the request written by the first try.
    const req = ds.get(id)!.request;
    expect(req).toBeTruthy();
    await ds.resolve(id).catch(() => {});
    expect(readIntent(root).nodes.filter((n) => n.title.startsWith("Discussion:")).map((n) => n.id)).toEqual([req]);
  });
});

describe("discussion endpoints", () => {
  it("start, list, say, refuse while running, and clear over HTTP", async () => {
    const root = freshRepo();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const agent = fakeAgent(root, () => "ok");
    const run = ((p: Call) => {
      const it = (agent.run as (p: Call) => AsyncGenerator)(p);
      return (async function* () {
        await gate;
        yield* it;
      })();
    }) as never;
    const ds = new Discussions(root, { run, deleteSession: async () => {} });
    const uiDir = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-ui-"));
    const server = createServer({ root, uiDir, port: 0, discussions: ds });
    const base = `http://127.0.0.1:${await listen(server, 5010)}`;
    const post = (p: string, body: unknown) =>
      fetch(`${base}/api/discussions${p}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    try {
      expect((await post("", { nodes: [], text: " " })).status).toBe(400);
      expect((await post("", { text: "x" })).status).toBe(400);
      const { id } = (await (await post("", { nodes: ["src/store.ts"], text: "Why?" })).json()) as { id: string };
      expect((await post("/say", { id, text: "more" })).status).toBe(409);
      expect((await post("/say", { id: "disc-nope", text: "more" })).status).toBe(404);
      release();
      await new Promise((r) => { setTimeout(r, 50); });
      const listed = (await (await fetch(`${base}/api/discussions`)).json()) as { discussions: Array<{ id: string; state: string }> };
      expect(listed.discussions).toMatchObject([{ id, state: "awaiting_review" }]);
      expect((await post("/clear", { id })).status).toBe(200);
      await new Promise((r) => { setTimeout(r, 20); });
      expect(ds.list()).toEqual([]);
    } finally {
      server.close();
    }
  });
});
