import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { Builds } from "../src/builds.ts";
import { Discussions, ISSUE_PROMPT } from "../src/discussions.ts";
import { extract } from "../src/extract/index.ts";
import { addIntent, readIntent, setIssueStatus, writeIssue } from "../src/intent.ts";
import { patchbayTools } from "../src/mcp/tools.ts";
import { createServer, listen } from "../src/server/server.ts";
import { writeTopology } from "../src/topology/write.ts";

const FIXTURE = path.join(import.meta.dirname, "fixtures/basic");

function freshRepo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-issues-"));
  fs.cpSync(FIXTURE, root, { recursive: true });
  writeTopology(extract(root), { seed: true });
  return root;
}

const node = (root: string, id: string) => readIntent(root).nodes.find((n) => n.id === id);

type Call = { prompt: string; options: Options };
function answering() {
  const calls: Array<Call> = [];
  const run = ((params: Call) => {
    calls.push(params);
    return (async function* () {
      yield { type: "system", subtype: "init", session_id: "sess-i" };
      yield { type: "assistant", session_id: "sess-i", message: { content: [{ type: "text", text: "Issue: save drops writes" }] } };
      yield { type: "result", subtype: "success", is_error: false, result: "ok", session_id: "sess-i" };
    })();
  }) as never;
  return { run, calls };
}

describe("Issues (SPEC §3.2)", () => {
  it("writeIssue writes an open issue that is not staged; setIssueStatus closes and reopens it", () => {
    const root = freshRepo();
    const id = writeIssue(root, "Save drops writes", "Two saves in a row lose the first.");
    expect(id).toBe("issue-save-drops-writes");
    expect(fs.existsSync(path.join(root, ".topology/intent/issue-save-drops-writes.issue.md"))).toBe(true);
    expect(node(root, id)).toMatchObject({ kind: "issue", status: "open", body: "Two saves in a row lose the first." });
    expect(node(root, id)!.staged).toBeUndefined();
    expect(node(root, id)!.created).toBeDefined();
    expect(setIssueStatus(root, id, "done")).toBe(true);
    expect(node(root, id)!.status).toBe("done");
    expect(setIssueStatus(root, id, "open")).toBe(true);
    expect(node(root, id)!.status).toBe("open");
    expect(setIssueStatus(root, "issue-nope", "done")).toBe(false);
    expect(() => writeIssue(root, "x", "", new Date(), "nope")).toThrow(/unknown parent/);
  });

  it("add_intent proposes a staged issue; Resolve as issue may only write issues", () => {
    const root = freshRepo();
    const id = addIntent(root, { kind: "issue", title: "Slow extract" });
    expect(node(root, id)).toMatchObject({ kind: "issue", status: "open", staged: true });
    const kinds = (opts?: Parameters<typeof patchbayTools>[1]) =>
      (patchbayTools(root, opts).find((t) => t.name === "add_intent")!.shape.kind as unknown as { options: Array<string> }).options;
    expect(kinds()).toContain("issue");
    expect(kinds({ intentKinds: ["issue"] })).toEqual(["issue"]);
  });

  it("POST /api/issues and /api/issues/status", async () => {
    const root = freshRepo();
    const server = createServer({ root, uiDir: path.join(root, "no-ui"), port: 0 });
    const port = await listen(server, 5095);
    const post = (url: string, body: unknown) =>
      fetch(`http://127.0.0.1:${port}${url}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    try {
      expect((await post("/api/issues", { title: " " })).status).toBe(400);
      const res = await post("/api/issues", { title: "Flaky watcher", text: "Restarts lose deletions." });
      expect(res.status).toBe(200);
      const { id } = (await res.json()) as { id: string };
      expect(node(root, id)).toMatchObject({ kind: "issue", status: "open" });
      expect((await post("/api/issues/status", { id, status: "done" })).status).toBe(200);
      expect(node(root, id)!.status).toBe("done");
      expect((await post("/api/issues/status", { id: "issue-nope", status: "done" })).status).toBe(404);
    } finally {
      server.close();
    }
  });
});

describe("Resolve as issue (SPEC §7.3)", () => {
  it("runs ISSUE_PROMPT with add_intent and no stage_diff or code tools, then ends like Resolve", async () => {
    const root = freshRepo();
    const a = answering();
    const deleted: Array<string> = [];
    const ds = new Discussions(root, { run: a.run, builds: new Builds(root), deleteSession: async (s) => void deleted.push(s) });
    // A whole-project Discussion starts in free mode, with the code tools.
    const { id, done } = ds.start([], "saves get lost sometimes");
    await done;
    expect(a.calls[0].options.tools).not.toEqual([]);

    expect(await ds.resolve(id, "issue")).toEqual({ ok: true });
    const call = a.calls[1];
    expect(call.prompt).toBe(ISSUE_PROMPT);
    expect(call.options.tools).toEqual([]);
    expect(call.options.canUseTool).toBeUndefined();
    expect(call.options.allowedTools).toContain("mcp__patchbay__add_intent");
    expect(call.options.allowedTools).not.toContain("mcp__patchbay__stage_diff");
    expect(ds.get(id)).toBeNull();
    expect(deleted).toEqual(["sess-i"]);
    const req = readIntent(root).nodes.find((n) => n.kind === "request" && n.title.startsWith("Discussion:"))!;
    expect(req).toMatchObject({ status: "done" });
    expect(req.body).toContain("Resolved:\n\nIssue: save drops writes");
  });
});
