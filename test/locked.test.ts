import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import { parse as parseToml } from "smol-toml";
import { describe, expect, it } from "vitest";
import { stageAgentDiff } from "../src/agent-diffs.ts";
import { Builds, pathPermission } from "../src/builds.ts";
import { Discussions } from "../src/discussions.ts";
import { extract } from "../src/extract/index.ts";
import { readIntent, recordAccepted, setRequestMeta } from "../src/intent.ts";
import { patchbayTools } from "../src/mcp/tools.ts";
import { createServer, listen, readGraph } from "../src/server/server.ts";
import { acceptDiffs, contractFile, lockedSources, setLocked, writeTopology } from "../src/topology/write.ts";

const FIXTURE = path.join(import.meta.dirname, "fixtures/basic");

function freshRepo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-locked-"));
  fs.cpSync(FIXTURE, root, { recursive: true });
  writeTopology(extract(root), { seed: true });
  return root;
}

const contract = (root: string, id: string) => parseToml(fs.readFileSync(contractFile(root, id)!, "utf8")) as Record<string, unknown>;
const signal = { signal: new AbortController().signal } as never;

describe("Locked contracts (SPEC §3.1)", () => {
  it("Lock and Unlock write the field directly, and a re-extract keeps it", () => {
    const root = freshRepo();
    expect(setLocked(root, "src-store", true)).toBe(true);
    expect(contract(root, "src-store").locked).toBe(true);
    expect(lockedSources(root)).toEqual(new Map([["src/store.ts", "src-store"]]));
    writeTopology(extract(root), { seed: false });
    expect(readGraph(root).contracts.find((c) => c.id === "src-store")!.locked).toBe(true);
    setLocked(root, "src-store", false);
    expect("locked" in contract(root, "src-store")).toBe(false);
    expect(setLocked(root, "nope", true)).toBe(false);
  });

  it("an agent proposes it with stage_diff(field: locked); Accept writes it", async () => {
    const root = freshRepo();
    const stage = patchbayTools(root).find((t) => t.name === "stage_diff")!;
    const out = await stage.handler({ node_id: "src/store.ts", field: "locked", op: "add", value: "true", rationale: "It guards the data on disk." });
    expect(out).toMatch(/^Staged agent:/);
    const g = readGraph(root);
    const d = g.drift.staged.find((x) => x.field === "locked")!;
    expect(d).toMatchObject({ node: "src-store", op: "add", value: "locked", source: "agent" });
    acceptDiffs(root, [d]);
    expect(contract(root, "src-store").locked).toBe(true);
    const locked = readGraph(root);
    expect(() => stageAgentDiff(root, { node: "src-store", field: "locked", op: "add", value: "true", rationale: "x" }, locked.contracts, locked.intent)).toThrow(/already locked/);
    expect(() => stageAgentDiff(root, { node: "src-store", field: "locked", op: "add", value: "yes", rationale: "x" }, locked.contracts, locked.intent)).toThrow(/"true" or "false"/);
    const unlock = stageAgentDiff(root, { node: "src-store", field: "locked", op: "add", value: "false", rationale: "Not sensitive." }, locked.contracts, locked.intent);
    acceptDiffs(root, [unlock]);
    expect("locked" in contract(root, "src-store")).toBe(false);
  });

  it("an edit to a locked file is refused unless the task has a contract change on its node", () => {
    const root = freshRepo();
    setLocked(root, "src-store", true);
    const edit = { file_path: path.join(root, "src/store.ts") };
    const refused = pathPermission(root, "Edit", edit);
    expect(refused).toMatchObject({ allow: false, locked: "src-store" });
    expect(!refused.allow && refused.message).toMatch(/src\/store\.ts is locked.*stage_diff on src-store.*the build ends as proposed/);
    expect(pathPermission(root, "Edit", edit, "a build", new Set(["src-store"]))).toEqual({ allow: true, edit: "src/store.ts" });
    // Other files and reads are unaffected.
    expect(pathPermission(root, "Read", edit)).toEqual({ allow: true });
    expect(pathPermission(root, "Write", { file_path: path.join(root, "src/new.ts") })).toEqual({ allow: true, edit: "src/new.ts" });
  });

  it("a Build may edit a locked file its goal changes", async () => {
    const root = freshRepo();
    setLocked(root, "src-store", true);
    const builds = new Builds(root);
    fs.mkdirSync(path.join(root, ".topology/.streams/builds"), { recursive: true });
    const b = { id: "build-b1", request: "r", state: "running", goal: [], tickets: [], edited: [], attempts: 0, checks: [], messages: [], sessionId: null, started: "", error: null };
    fs.writeFileSync(path.join(root, ".topology/.streams/builds/build-b1.json"), JSON.stringify(b));
    const edit = { file_path: path.join(root, "src/store.ts") };
    expect((await builds.canUseTool("build-b1")("Edit", edit, signal))!.behavior).toBe("deny");
    fs.writeFileSync(path.join(root, ".topology/.streams/builds/build-b1.json"), JSON.stringify({ ...b, goal: [{ node: "src-store", field: "effects_declared", op: "add", value: "fs_write", at: "", source: "agent" }] }));
    expect((await builds.canUseTool("build-b1")("Edit", edit, signal))!.behavior).toBe("allow");
  });

  it("free mode: a refused locked edit shows Waiting for contract until the commit, then the edit is allowed", async () => {
    const root = freshRepo();
    setLocked(root, "src-store", true);
    const decisions: Array<string> = [];
    const run = ((params: { prompt: string; options: Options }) =>
      (async function* () {
        yield { type: "system", subtype: "init", session_id: "s" };
        // Edit an unlocked file first (so the request exists), then the locked one.
        for (const f of ["src/util.ts", "src/store.ts"]) {
          const d = await params.options.canUseTool!("Edit", { file_path: path.join(root, f) }, signal);
          decisions.push(`${f}: ${d!.behavior}`);
        }
        yield { type: "result", subtype: "success", is_error: false, result: "ok", session_id: "s" };
      })()) as never;
    fs.writeFileSync(path.join(root, "src/util.ts"), "export const x = 1;\n");
    const ds = new Discussions(root, { run, builds: new Builds(root) });
    const { id, done } = ds.start([], "make save async");
    await done;
    expect(decisions).toEqual(["src/util.ts: allow", "src/store.ts: deny"]);
    const d = ds.get(id)!;
    expect(d.waitingContract).toEqual(["src-store"]);

    // The agent stages a contract change; the user accepts it and commits the contract.
    const g = readGraph(root);
    const diff = stageAgentDiff(root, { node: "src-store", field: "effects_declared", op: "add", value: "fs_write", rationale: "save writes", unit: "(file)" }, g.contracts, g.intent, d.request!);
    recordAccepted(root, [diff], new Date("2026-01-01T00:00:00Z"));
    setRequestMeta(root, d.request!, { committed_at: "2026-01-01T00:00:01Z" });
    expect(readIntent(root).nodes.find((n) => n.id === d.request)!.committedAt).toBeDefined();
    expect(ds.get(id)!.waitingContract).toBeUndefined();
    await ds.say(id, "continue");
    expect(decisions.slice(2)).toEqual(["src/util.ts: allow", "src/store.ts: allow"]);
  });

  it("POST /api/contracts/locked", async () => {
    const root = freshRepo();
    const server = createServer({ root, uiDir: path.join(root, "no-ui"), port: 0 });
    const port = await listen(server, 5040);
    const post = (body: unknown) => fetch(`http://127.0.0.1:${port}/api/contracts/locked`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    try {
      expect((await post({ id: "src-store", locked: true })).status).toBe(200);
      expect(contract(root, "src-store").locked).toBe(true);
      expect((await post({ id: "src-store", locked: "yes" })).status).toBe(400);
      expect((await post({ id: "nope", locked: true })).status).toBe(404);
    } finally {
      server.close();
    }
  });
});
