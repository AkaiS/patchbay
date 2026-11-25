import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { extract } from "../src/extract/index.ts";
import { activeRequest, addIntent, actOnIntent, readIntent } from "../src/intent.ts";
import { actOnDiffs, readGraph } from "../src/server/server.ts";
import { writeTopology } from "../src/topology/write.ts";
import { patchbayTools } from "../src/mcp/tools.ts";

const FIXTURE = path.join(import.meta.dirname, "fixtures/basic");
const CLI = path.join(import.meta.dirname, "../src/cli.ts");

function freshRepo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-mcp-"));
  fs.cpSync(FIXTURE, root, { recursive: true });
  writeTopology(extract(root), { seed: true });
  return root;
}

describe("patchbay mcp over stdio", () => {
  let root: string;
  let client: Client;
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }>; isError?: boolean };
    return { text: r.content[0].text, error: !!r.isError };
  };

  beforeAll(async () => {
    root = freshRepo();
    client = new Client({ name: "test", version: "0" });
    await client.connect(new StdioClientTransport({ command: "npx", args: ["tsx", CLI, "mcp", root], stderr: "ignore" }));
  }, 30_000);
  afterAll(async () => {
    await client.close();
  });

  it("lists the SPEC §7.2 tools and says how to use them", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ["add_intent", "finish_request", "list_neighbors", "read_node", "read_source", "run_tests", "search_nodes", "stage_diff", "start_request", "typecheck"].sort(),
    );
    expect(client.getInstructions()).toContain("start_request");
  });

  it("reads, searches and lists neighbors of Contract Nodes", async () => {
    const node = JSON.parse((await call("read_node", { id: "src/store.ts" })).text) as { id: string; derived: { functions: Array<{ name: string }> } };
    expect(node).toMatchObject({ layer: "contract", source: "src/store.ts" });
    expect(node.derived.functions.map((f) => f.name)).toContain("save");
    const fn = JSON.parse((await call("read_node", { id: "src/store.ts#save" })).text);
    expect(fn.function.name).toBe("save");
    const hits = JSON.parse((await call("search_nodes", { query: "save" })).text) as Array<{ id: string }>;
    expect(hits.some((h) => h.id === node.id)).toBe(true);
    const neighbors = JSON.parse((await call("list_neighbors", { id: node.id, edge_kind: "imports" })).text);
    expect(neighbors.length).toBeGreaterThan(0);
    expect(await call("read_node", { id: "nope" })).toMatchObject({ error: true });
  });

  it("reads source with numbered lines, and refuses paths outside the repo and .env files", async () => {
    expect((await call("read_source", { path: "src/store.ts", range: "1-2" })).text).toMatch(/^1\t/);
    expect(await call("read_source", { path: "../outside.ts" })).toMatchObject({ error: true, text: "path is outside the repo" });
    fs.writeFileSync(path.join(root, ".env"), "SECRET=1");
    expect(await call("read_source", { path: ".env" })).toMatchObject({ error: true });
  });

  it("starts a request, stages a diff linked to it, and finishes it", async () => {
    expect((await call("start_request", { title: "Declare store writes", text: "store.save writes files" })).text).toContain("active request");
    const req = activeRequest(root)!;
    const id = readGraph(root).contracts.find((c) => c.source === "src/store.ts")!.id;
    const bad = await call("stage_diff", { node_id: id, field: "effects_declared", op: "add", value: "teleport", rationale: "x", unit: "save" });
    expect(bad.error).toBe(true);
    const ok = await call("stage_diff", { node_id: "src/store.ts", field: "intent", op: "add", value: "missing", rationale: "x" });
    expect(ok).toMatchObject({ error: true, text: 'no Intent Node "missing"' });
    expect((await call("finish_request")).text).toBe(`Done: ${req}.`);
    expect(activeRequest(root)).toBeNull();
  });
});

describe("agent diffs", () => {
  it("stage_diff proposes an intent link; Accept writes it, Revert deletes the proposal", async () => {
    const root = freshRepo();
    const { patchbayTools } = await import("../src/mcp/tools.ts");
    const tools = new Map(patchbayTools(root).map((t) => [t.name, t]));
    const ticket = addIntent(root, { kind: "ticket", title: "Store" });
    actOnIntent(root, "accept", [ticket]);
    await tools.get("start_request")!.handler({ title: "Link store", text: "link it" });
    const req = activeRequest(root);
    const c = readGraph(root).contracts.find((x) => x.source === "src/store.ts")!;
    await tools.get("stage_diff")!.handler({ node_id: c.id, field: "intent", op: "add", value: ticket, rationale: "store.ts implements the Store ticket" });
    await expect(tools.get("stage_diff")!.handler({ node_id: c.id, field: "invariants", op: "remove", value: "inv-x", rationale: "r" })).rejects.toThrow(
      "does not list inv-x",
    );
    const [d] = readGraph(root).drift.staged.filter((x) => x.source === "agent");
    expect(d).toMatchObject({ node: c.id, field: "intent", op: "add", value: ticket, request: req, rationale: "store.ts implements the Store ticket", breaks: false });
    actOnDiffs(root, "accept", [d.id]);
    const g = readGraph(root);
    expect(g.contracts.find((x) => x.id === c.id)!.intent).toEqual([ticket]);
    expect(g.drift.staged.filter((x) => x.source === "agent")).toEqual([]);
    expect(readIntent(root).nodes.find((n) => n.id === req)!.acceptedDiffs).toEqual([
      expect.objectContaining({ node: c.id, field: "intent", source: "agent", rationale: "store.ts implements the Store ticket" }),
    ]);

    await tools.get("stage_diff")!.handler({ node_id: c.id, field: "effects_declared", unit: "save", op: "add", value: "net_out", rationale: "r" });
    const [e] = readGraph(root).drift.staged.filter((x) => x.source === "agent");
    actOnDiffs(root, "revert", [e.id]);
    const after = readGraph(root);
    expect(after.drift.staged.filter((x) => x.source === "agent")).toEqual([]);
    expect(after.drift.broken).toEqual([]);
  });
});

describe("read_node of an Intent Node", () => {
  it("lists the staged diffs of the requests under it (SPEC §7.2)", async () => {
    const root = freshRepo();
    const tools = new Map(patchbayTools(root).map((t) => [t.name, t]));
    const read = async (id: string) => JSON.parse(await tools.get("read_node")!.handler({ id })) as { diffs?: Array<unknown> };
    await tools.get("start_request")!.handler({ title: "Store writes", text: "store.save writes" });
    const req = activeRequest(root)!;
    expect((await read(req)).diffs).toBeUndefined();
    await tools.get("stage_diff")!.handler({ node_id: "src/store.ts", field: "effects_declared", unit: "save", op: "add", value: "net_out", rationale: "save posts" });
    const c = readGraph(root).contracts.find((x) => x.source === "src/store.ts")!;
    expect((await read(req)).diffs).toEqual([
      expect.objectContaining({ state: "staged", node: c.id, field: "effects_declared", op: "add", value: "net_out", unit: "save", source: "agent", request: req, rationale: "save posts" }),
    ]);
    const parent = readIntent(root).nodes.find((n) => n.id === req)!.parent;
    if (parent) { expect((await read(parent)).diffs).toHaveLength(1); }
  });
});

describe("linking staged diffs to a request", () => {
  it("relinks extractor and agent diffs, and leaves other ids alone", async () => {
    const root = freshRepo();
    const { relinkAgentDiffs } = await import("../src/agent-diffs.ts");
    const { relinkOrigins, startRequest, setActiveRequest } = await import("../src/intent.ts");
    const { refresh } = await import("../src/watcher.ts");
    // A source change seen while no request is active.
    fs.appendFileSync(path.join(root, "src/store.ts"), "\nexport function stamp() { return Date.now(); }\n");
    refresh(root);
    const tools = new Map(patchbayTools(root).map((t) => [t.name, t]));
    await tools.get("stage_diff")!.handler({ node_id: "src/store.ts", field: "effects_declared", unit: "save", op: "add", value: "net_out", rationale: "r" });
    const before = readGraph(root).drift.staged;
    expect(before.length).toBeGreaterThan(1);
    expect(before.every((d) => d.request === null)).toBe(true);

    const req = startRequest(root, "Store stamps");
    setActiveRequest(root, null);
    const ids = new Set([...before.map((d) => d.id), "not-a-diff"]);
    const changed = [...relinkOrigins(root, ids, req), ...relinkAgentDiffs(root, ids, req)];
    expect(changed.sort()).toEqual(before.map((d) => d.id).sort());
    expect(readGraph(root).drift.staged.every((d) => d.request === req)).toBe(true);
    // Back to none.
    relinkOrigins(root, ids, null);
    relinkAgentDiffs(root, ids, null);
    expect(readGraph(root).drift.staged.every((d) => d.request === null)).toBe(true);
  });
});
