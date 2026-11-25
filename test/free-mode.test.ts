import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { Builds, CODE_TOOLS } from "../src/builds.ts";
import type { BuildCheck } from "../src/builds.ts";
import { Discussions } from "../src/discussions.ts";
import { extract } from "../src/extract/index.ts";
import { activeRequest, readIntent, startRequest } from "../src/intent.ts";
import { createServer, listen } from "../src/server/server.ts";
import { writeTopology } from "../src/topology/write.ts";

const FIXTURE = path.join(import.meta.dirname, "fixtures/basic");

function freshRepo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-free-"));
  fs.cpSync(FIXTURE, root, { recursive: true });
  writeTopology(extract(root), { seed: true });
  return root;
}

type Call = { prompt: string; options: Options };
const signal = { signal: new AbortController().signal } as never;

/**
 * A stand-in for `query` that edits like an agent in free mode: it asks `canUseTool` for each
 * file in `edits(call)` and writes the ones allowed.
 */
function editingAgent(root: string, edits: (call: Call) => Array<string>) {
  const calls: Array<Call> = [];
  const denied: Array<string> = [];
  const run = ((params: Call) => {
    calls.push(params);
    return (async function* () {
      yield { type: "system", subtype: "init", session_id: "sess-free" };
      for (const file of edits(params)) {
        const decision = await params.options.canUseTool!("Edit", { file_path: path.join(root, file) }, signal);
        if (decision?.behavior === "allow") { fs.appendFileSync(path.join(root, file), "\n// edited\n"); }
        else if (decision?.behavior === "deny") { denied.push(`${file}: ${decision.message}`); }
      }
      yield { type: "assistant", session_id: "sess-free", message: { content: [{ type: "text", text: `src/store.ts: turn ${calls.length}` }] } };
      yield { type: "result", subtype: "success", is_error: false, result: "ok", session_id: "sess-free" };
    })();
  }) as never;
  return { run, calls, denied };
}

const pass: Array<BuildCheck> = [
  { name: "typecheck", ok: true, output: "OK" },
  { name: "tests", ok: true, output: "passed" },
  { name: "drift", ok: true, output: "match" },
];

describe("Free mode (SPEC §7.3)", () => {
  it("edits as it talks, makes its request active, and Finish records a done Build after the checks pass", async () => {
    const root = freshRepo();
    const builds = new Builds(root);
    const agent = editingAgent(root, (c) => (c.prompt.includes("make save async") ? ["src/store.ts", ".topology/graph.json", "../outside.ts"] : []));
    // The first check run fails; the failure goes back to the agent as the next turn.
    const runs: Array<Array<string>> = [];
    const check = async (_root: string, nodes: Array<string>) => {
      runs.push(nodes);
      return runs.length === 1 ? [{ name: "typecheck" as const, ok: false, output: "src/store.ts(3,1): error TS1005" }, ...pass.slice(1)] : pass;
    };
    const deleted: Array<string> = [];
    const ds = new Discussions(root, { run: agent.run, builds, check, deleteSession: async (id) => void deleted.push(id) });
    const mine = startRequest(root, "Unrelated work");

    const { id, done } = ds.start([], "What does the store do?");
    await done;
    expect(ds.get(id)).toMatchObject({ free: true, state: "awaiting_review" });
    // The Build's tools, Edit and Write decided by canUseTool, and the proposing tools at any turn.
    expect(agent.calls[0].options).toMatchObject({ tools: CODE_TOOLS, permissionMode: "default", settingSources: [] });
    expect(agent.calls[0].options.allowedTools).toEqual(expect.arrayContaining(["mcp__patchbay__stage_diff", "mcp__patchbay__add_intent", "Read"]));
    expect(agent.calls[0].options.allowedTools).not.toContain("Edit");
    // A turn that only reads writes no request.
    expect(ds.get(id)!.request).toBeUndefined();

    await ds.say(id, "Please make save async");
    const d = ds.get(id)!;
    expect(d.edited).toEqual(["src/store.ts"]);
    expect(agent.denied).toHaveLength(2);
    expect(agent.denied[0]).toMatch(/\.topology\/graph\.json cannot be changed by a discussion/);
    expect(agent.denied[1]).toMatch(/inside the repository/);
    // The first edit wrote the Discussion's request and made it active.
    expect(readIntent(root).nodes.find((n) => n.id === d.request)!.title).toBe("Discussion: What does the store do?");
    expect(activeRequest(root)).toBe(d.request);
    expect(d.previousActive).toBe(mine);
    // It holds the repo's one code-change task.
    expect(() => builds.start(d.request!)).toThrow(/a Discussion is changing code/);
    expect(() => ds.setFree(id, false)).toThrow(/finish or clear it first/);

    expect((await ds.finish(id)).ok).toBe(true);
    expect(runs).toEqual([["src-store"], ["src-store"]]);
    expect(agent.calls.at(-1)!.prompt).toMatch(/^Patchbay ran the checks and these failed:\n\n## typecheck/);
    const build = builds.list()[0];
    expect(build).toMatchObject({ request: d.request, source: "discussion", state: "done", edited: ["src/store.ts"], attempts: 2, checks: pass, goal: [] });
    const req = readIntent(root).nodes.find((n) => n.id === d.request)!;
    expect(req.builtAt).toBeDefined();
    expect(req.body).toContain("Built:\n\nsrc/store.ts: turn 3");
    // The Discussion is gone, the active request is back, and the task is free for a Build.
    expect(ds.get(id)).toBeNull();
    expect(deleted).toEqual(["sess-free"]);
    expect(activeRequest(root)).toBe(mine);
    expect(builds.hold("next")).toBe(true);
  });

  it("stops after 4 check runs and keeps the Discussion with the error", async () => {
    const root = freshRepo();
    const builds = new Builds(root);
    const agent = editingAgent(root, (c) => (c.prompt.endsWith("edit") ? ["src/store.ts"] : []));
    const fail = async () => [{ name: "tests" as const, ok: false, output: "✗ store > save" }];
    const ds = new Discussions(root, { run: agent.run, builds, check: fail });
    const { id, done } = ds.start([], "edit");
    await done;
    const result = await ds.finish(id);
    expect(result).toEqual({ ok: false, error: "checks still fail after 4 runs: tests" });
    expect(ds.get(id)).toMatchObject({ state: "error", checks: [{ name: "tests", ok: false }] });
    expect(builds.list()).toEqual([]);
  });

  it("Clear keeps the edits and the request, and gives back the active request and the code-change task", async () => {
    const root = freshRepo();
    const builds = new Builds(root);
    const agent = editingAgent(root, () => ["src/store.ts"]);
    const ds = new Discussions(root, { run: agent.run, builds });
    const { id, done } = ds.start([], "edit the store");
    await done;
    const request = ds.get(id)!.request!;
    expect(activeRequest(root)).toBe(request);
    // A second free-mode Discussion cannot edit while the first holds the task.
    const other = ds.start([], "edit it too");
    await other.done;
    expect(ds.get(other.id)!.edited).toBeUndefined();
    expect(agent.denied[0]).toMatch(/A Build is changing code/);

    await ds.clear(id);
    expect(fs.readFileSync(path.join(root, "src/store.ts"), "utf8")).toContain("// edited");
    expect(readIntent(root).nodes.find((n) => n.id === request)).toMatchObject({ status: "open" });
    expect(activeRequest(root)).toBeNull();
    expect(builds.hold("next")).toBe(true);
  });

  it("starts off for bound nodes and without Builds; Contract first turns it off", async () => {
    const root = freshRepo();
    const builds = new Builds(root);
    const agent = editingAgent(root, () => []);
    const ds = new Discussions(root, { run: agent.run, builds });
    const bound = ds.start(["src/store.ts"], "about the store");
    await bound.done;
    expect(ds.get(bound.id)!.free).toBeUndefined();
    expect(() => ds.setFree(bound.id, true)).toThrow(/whole project/);

    const whole = ds.start([], "about everything");
    await whole.done;
    ds.setFree(whole.id, false);
    await ds.say(whole.id, "and now?");
    expect(agent.calls.at(-1)!.options).toMatchObject({ tools: [], permissionMode: "dontAsk" });
    expect(agent.calls.at(-1)!.options.allowedTools).not.toContain("mcp__patchbay__stage_diff");

    const plain = new Discussions(root, { run: agent.run });
    const p = plain.start([], "no builds here");
    await p.done;
    expect(plain.get(p.id)!.free).toBeUndefined();
  });

  it("POST /api/discussions/free and /finish", async () => {
    const root = freshRepo();
    const builds = new Builds(root);
    const agent = editingAgent(root, () => []);
    const discussions = new Discussions(root, { run: agent.run, builds });
    const server = createServer({ root, uiDir: path.join(root, "no-ui"), port: 0, discussions, builds });
    const port = await listen(server, 5030);
    try {
      const { id, done } = discussions.start([], "hello");
      await done;
      const post = (action: string, body: unknown) =>
        fetch(`http://127.0.0.1:${port}/api/discussions/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      expect((await post("free", { id })).status).toBe(400);
      expect((await post("free", { id, free: false })).status).toBe(200);
      expect(discussions.get(id)!.free).toBe(false);
      // Nothing edited: nothing to finish.
      const r = await post("finish", { id });
      expect(r.status).toBe(409);
      expect((await r.json()).error).toMatch(/changed code/);
    } finally {
      server.close();
    }
  });
});
