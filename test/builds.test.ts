import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { describe, expect, it } from "vitest";
import { stageAgentDiff } from "../src/agent-diffs.ts";
import { Builds, changedNodes } from "../src/builds.ts";
import type { BuildCheck, Checker } from "../src/builds.ts";
import { buildGoal, buildTickets, needsBuild } from "../src/commit.ts";
import { commitCode, commitContract } from "../src/git.ts";
import { extract } from "../src/extract/index.ts";
import { actOnIntent, activeRequest, addIntent, readIntent, startRequest } from "../src/intent.ts";
import { actOnDiffs, createServer, listen, readGraph } from "../src/server/server.ts";
import { writeTopology } from "../src/topology/write.ts";
import { refresh } from "../src/watcher.ts";

const FIXTURE = path.join(import.meta.dirname, "fixtures/basic");
const git = (root: string, ...args: Array<string>) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

/**
 * A git repo with a request whose committed contract says `add` in src/pure.ts reads the
 * clock: an agent's diff, accepted and committed, so there is something to build.
 */
function repoToBuild(): { root: string; request: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-build-"));
  fs.cpSync(FIXTURE, root, { recursive: true });
  writeTopology(extract(root), { seed: true });
  git(root, "init", "-q");
  git(root, "config", "user.name", "Test");
  git(root, "config", "user.email", "test@example.com");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "init");
  const request = startRequest(root, "Stamp add", "add should read the clock", new Date("2026-11-16T10:00:00Z"));
  const g = readGraph(root);
  const d = stageAgentDiff(root, { node: "src/pure.ts", field: "effects_declared", unit: "add", op: "add", value: "clock", rationale: "add stamps its result" }, g.contracts, g.intent, request);
  actOnDiffs(root, "accept", [d.id]);
  commitContract(root, request);
  return { root, request };
}

type Call = { prompt: string; options: Options };

/** A stand-in for `query`. `act` runs during the turn, with the session's options, as the agent's tool calls would. */
function fakeAgent(act: (call: Call, n: number) => Promise<void> | void = () => {}) {
  const calls: Array<Call> = [];
  const run = ((params: Call) => {
    calls.push(params);
    const n = calls.length;
    return (async function* () {
      yield { type: "system", subtype: "init", session_id: "sess-b" };
      await act(params, n);
      yield { type: "assistant", session_id: "sess-b", message: { content: [{ type: "text", text: `src/pure.ts: add reads the clock (turn ${n})` }] } };
      yield { type: "result", subtype: "success", is_error: false, result: "ok", session_id: "sess-b" };
    })();
  }) as never;
  return { run, calls };
}

/** The agent's Edit of src/pure.ts, through the permission check the session was given. */
async function editPure(root: string, call: Call) {
  const file = path.join(root, "src/pure.ts");
  const decision = await call.options.canUseTool!("Edit", { file_path: file }, { signal: new AbortController().signal } as never);
  expect(decision!.behavior).toBe("allow");
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("return a + b;", "return a + b + Date.now() * 0;"));
}

const pass: Array<BuildCheck> = [
  { name: "typecheck", ok: true, output: "OK" },
  { name: "tests", ok: true, output: "passed" },
  { name: "drift", ok: true, output: "matches" },
];

describe("buildGoal", () => {
  it("lists committed agent diffs that need code, until a Build finishes", () => {
    const { root, request } = repoToBuild();
    expect(buildGoal(readIntent(root).nodes, request)).toEqual([
      expect.objectContaining({ node: "src-pure", field: "effects_declared", unit: "add", value: "clock", source: "agent", rationale: "add stamps its result" }),
    ]);
  });
});

describe("Builds", () => {
  it("runs the agent with edit tools limited to the repo, checks, and records the build on its request", async () => {
    const { root, request } = repoToBuild();
    const mine = startRequest(root, "Unrelated work");
    const agent = fakeAgent((c) => editPure(root, c));
    let seenActive: string | null = null;
    const check: Checker = async () => ((seenActive = activeRequest(root)), pass);
    const builds = new Builds(root, { run: agent.run, check });
    const { id, done } = builds.start(request);
    await done;

    const b = builds.get(id)!;
    expect(b.state).toBe("done");
    expect(b.edited).toEqual(["src/pure.ts"]);
    expect(b.attempts).toBe(1);
    expect(b.checks).toEqual(pass);
    // The build's request is active while it runs, so its drift is linked to it; then the old one is back.
    expect(seenActive).toBe(request);
    expect(activeRequest(root)).toBe(mine);

    const opts = agent.calls[0].options;
    expect(opts.tools).toEqual(["Read", "Glob", "Grep", "Edit", "Write"]);
    expect(opts.permissionMode).toBe("default");
    expect(opts.allowedTools).not.toContain("Edit");
    expect(opts.allowedTools).toContain("mcp__patchbay__stage_diff");
    expect(opts.allowedTools).not.toContain("mcp__patchbay__add_intent");
    expect(opts.settingSources).toEqual([]);
    expect(agent.calls[0].prompt).toContain("add stamps its result");
    expect(agent.calls[0].prompt).toContain('<node id="src-pure">');

    const req = readIntent(root).nodes.find((n) => n.id === request)!;
    expect(req.builtAt).toEqual(expect.any(String));
    expect(req.body).toContain("Built:");
    expect(buildGoal(readIntent(root).nodes, request)).toEqual([]);
  });

  it("refuses edits outside the repo, in .topology/, and tools it was not given", async () => {
    const { root, request } = repoToBuild();
    const builds = new Builds(root, { run: fakeAgent().run, check: async () => pass });
    const can = builds.canUseTool("build-x");
    const ask = (name: string, input: Record<string, unknown>) => can(name, input, { signal: new AbortController().signal } as never).then((r) => r!);
    expect((await ask("Edit", { file_path: path.join(root, ".topology/contracts/src-pure.contract.toml") })).behavior).toBe("deny");
    expect((await ask("Write", { file_path: path.join(os.tmpdir(), "elsewhere.ts") })).behavior).toBe("deny");
    expect((await ask("Write", { file_path: path.join(root, "../escape.ts") })).behavior).toBe("deny");
    expect((await ask("Edit", { file_path: path.join(root, ".git/config") })).behavior).toBe("deny");
    expect((await ask("Bash", { command: "rm -rf ." })).behavior).toBe("deny");
    expect((await ask("Read", { file_path: "/etc/hosts" })).behavior).toBe("deny");
    expect((await ask("Read", { file_path: path.join(root, "src/pure.ts") })).behavior).toBe("allow");
    expect((await ask("Write", { file_path: path.join(root, "src/new.ts") })).behavior).toBe("allow");
    void request;
  });

  it("sends failed checks back to the agent on the same session, and gives up after 4 runs", async () => {
    const { root, request } = repoToBuild();
    const fail: Array<BuildCheck> = [{ name: "typecheck", ok: false, output: "src/pure.ts(9,3): error TS2322" }, ...pass.slice(1)];
    let runs = 0;
    const agent = fakeAgent();
    const builds = new Builds(root, { run: agent.run, check: async () => (++runs < 3 ? fail : pass) });
    const first = builds.start(request);
    await first.done;
    expect(builds.get(first.id)!.state).toBe("done");
    expect(builds.get(first.id)!.attempts).toBe(3);
    expect(agent.calls[1].prompt).toContain("error TS2322");
    expect(agent.calls[1].options.resume).toBe("sess-b");

    const { root: root2, request: request2 } = repoToBuild();
    const stuck = new Builds(root2, { run: fakeAgent().run, check: async () => fail });
    const second = stuck.start(request2);
    await second.done;
    expect(stuck.get(second.id)).toMatchObject({ state: "error", attempts: 4, error: "checks still fail after 4 runs: typecheck" });
  });

  it("stops as proposed when the agent stages a contract change", async () => {
    const { root, request } = repoToBuild();
    const agent = fakeAgent(async (c) => {
      const server = (c.options.mcpServers!.patchbay as unknown as { instance: { _registeredTools: Record<string, { handler(a: unknown, extra: unknown): Promise<CallToolResult> }> } }).instance;
      await server._registeredTools.stage_diff.handler({ node_id: "src/pure.ts", field: "effects_declared", unit: "add", op: "add", value: "random", rationale: "needs a seed" }, {});
    });
    let checked = false;
    const builds = new Builds(root, { run: agent.run, check: async () => ((checked = true), pass) });
    const { id, done } = builds.start(request);
    await done;
    expect(builds.get(id)!.state).toBe("proposed");
    expect(checked).toBe(false);
    expect(readGraph(root).drift.staged.filter((d) => d.source === "agent" && d.request === request)).toHaveLength(1);
  });

  it("refuses a request with nothing to build, and a second build while one runs", async () => {
    const { root, request } = repoToBuild();
    const other = startRequest(root, "Nothing here");
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const builds = new Builds(root, { run: fakeAgent(() => gate).run, check: async () => pass });
    expect(() => builds.start(other)).toThrow(/nothing to build/);
    const { done } = builds.start(request);
    expect(() => builds.start(request)).toThrow(/another build is running/);
    release();
    await done;
  });
});

/** A git repo with a request whose committed ticket asks for a code change no contract field records. */
function ticketToBuild(): { root: string; request: string; ticket: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-ticket-"));
  fs.cpSync(FIXTURE, root, { recursive: true });
  writeTopology(extract(root), { seed: true });
  git(root, "init", "-q");
  git(root, "config", "user.name", "Test");
  git(root, "config", "user.email", "test@example.com");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "init");
  const request = startRequest(root, "Discussion: add rounds", "add should round its result", new Date("2026-11-16T10:00:00Z"));
  const ticket = addIntent(root, { kind: "ticket", title: "add rounds its result", purpose: "Sums are whole numbers.", body: "Done when: add(0.4, 0.4) returns 1." }, request);
  actOnIntent(root, "accept", [ticket]);
  commitContract(root, request);
  return { root, request, ticket };
}

describe("Build from a ticket", () => {
  it("lists a committed ticket accepted under the request until a Build finishes", async () => {
    const { root, request, ticket } = ticketToBuild();
    expect(buildGoal(readIntent(root).nodes, request)).toEqual([]);
    expect(buildTickets(readIntent(root).nodes, request).map((t) => t.id)).toEqual([ticket]);
    expect(needsBuild(readIntent(root).nodes, request)).toBe(true);

    const agent = fakeAgent((c) => editPure(root, c));
    let checked: Array<string> = [];
    const builds = new Builds(root, { run: agent.run, check: async (_r, nodes) => ((checked = nodes), pass) });
    const { id, done } = builds.start(request);
    await done;
    expect(builds.get(id)).toMatchObject({ state: "done", goal: [], tickets: [ticket], edited: ["src/pure.ts"] });
    // The checks run on the Contract Nodes of the files the agent edited.
    expect(checked).toEqual(["src-pure"]);
    expect(agent.calls[0].prompt).toContain(`<ticket id="${ticket}" title="add rounds its result">`);
    expect(agent.calls[0].prompt).toContain("Purpose: Sums are whole numbers.");
    expect(agent.calls[0].prompt).toContain("Done when: add(0.4, 0.4) returns 1.");
    expect(agent.calls[0].prompt).not.toContain("Accepted contract changes");
    expect(needsBuild(readIntent(root).nodes, request)).toBe(false);
  });

  it("leaves out a ticket that is not committed yet", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-ticket-"));
    fs.cpSync(FIXTURE, root, { recursive: true });
    writeTopology(extract(root), { seed: true });
    const request = startRequest(root, "Discussion");
    actOnIntent(root, "accept", [addIntent(root, { kind: "ticket", title: "Later" }, request)]);
    expect(buildTickets(readIntent(root).nodes, request)).toEqual([]);
    expect(() => new Builds(root, { run: fakeAgent().run }).start(request)).toThrow(/nothing to build/);
  });
});

describe("changedNodes", () => {
  it("joins the goal's nodes and the Contract Nodes of edited files", () => {
    const goal = [{ node: "src-pure", field: "effects_declared", op: "add", value: "clock", at: "" }] as never;
    expect(changedNodes(goal, ["src/pure.ts", "src/io.ts"])).toEqual(["src-io", "src-pure"]);
  });
});

describe("commitCode", () => {
  it("commits the edited files, their contracts and the request, and marks the request done", async () => {
    const { root, request } = repoToBuild();
    const builds = new Builds(root, { run: fakeAgent((c) => editPure(root, c)).run, check: async () => pass });
    const { id, done } = builds.start(request);
    await done;
    fs.writeFileSync(path.join(root, "notes.txt"), "unrelated\n");
    const { hash, files } = commitCode(root, request, builds.get(id)!.edited);
    expect(files).toEqual([".topology/contracts/src-pure.contract.toml", ".topology/graph.json", ".topology/intent/req-20261116-stamp-add.request.md", "src/pure.ts"]);
    expect(git(root, "log", "-1", "--format=%s", hash)).toBe("Stamp add");
    expect(git(root, "status", "--porcelain")).toContain("notes.txt");
    expect(readIntent(root).nodes.find((n) => n.id === request)!.status).toBe("done");
  });
});

describe("Build endpoints", () => {
  it("starts a build, lists it, and commits its code", async () => {
    const { root, request } = repoToBuild();
    // Like the real checks, re-run the extractor, so the edit's drift is gone.
    const builds = new Builds(root, { run: fakeAgent((c) => editPure(root, c)).run, check: async () => (refresh(root), pass) });
    const uiDir = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-ui-"));
    const server = createServer({ root, uiDir, port: 0, builds });
    const url = `http://127.0.0.1:${await listen(server, 4976)}`;
    try {
      const post = (p: string, body: unknown) => fetch(`${url}${p}`, { method: "POST", headers: { "content-type": "application/json", origin: url }, body: JSON.stringify(body) });
      expect((await post("/api/builds", {})).status).toBe(400);
      const started = await post("/api/builds", { request });
      expect(started.status).toBe(200);
      const { id } = (await started.json()) as { id: string };
      for (let i = 0; i < 50 && builds.get(id)?.state !== "done"; i++) { await new Promise((r) => { setTimeout(r, 20); }); }
      const list = (await (await fetch(`${url}/api/builds`)).json()) as { builds: Array<{ id: string; state: string }> };
      expect(list.builds.map((b) => [b.id, b.state])).toEqual([[id, "done"]]);
      const committed = await post("/api/requests/commit-code", { id: request });
      expect(committed.status).toBe(200);
      expect(builds.get(id)).toBeNull();
      expect((await post("/api/requests/commit-code", { id: request })).status).toBe(409);
    } finally {
      server.close();
    }
  });
});
