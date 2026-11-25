import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { Discussions, readTarget } from "../src/discussions.ts";
import { extract } from "../src/extract/index.ts";
import { createServer, listen } from "../src/server/server.ts";
import { writeTopology } from "../src/topology/write.ts";

const FIXTURE = path.join(import.meta.dirname, "fixtures/basic");

function freshRepo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-touched-"));
  fs.cpSync(FIXTURE, root, { recursive: true });
  writeTopology(extract(root), { seed: true });
  return root;
}

type Call = { prompt: string; options: Options };

/** A stand-in for `query` whose answer is a list of tool calls. */
function readingAgent(tools: (call: Call) => Array<{ name: string; input: Record<string, unknown> }>) {
  const calls: Array<Call> = [];
  const run = ((params: Call) => {
    calls.push(params);
    return (async function* () {
      yield { type: "system", subtype: "init", session_id: "sess-t" };
      const content = tools(params).map((t, i) => ({ type: "tool_use", id: `tu-${i}`, name: t.name, input: t.input }));
      yield { type: "assistant", session_id: "sess-t", message: { content: [...content, { type: "text", text: "read them" }] } };
      yield { type: "result", subtype: "success", is_error: false, result: "ok", session_id: "sess-t" };
    })();
  }) as never;
  return { run, calls };
}

describe("Touched nodes (SPEC §7.3)", () => {
  it("readTarget maps read_node, read_source and Read to a Contract Node", () => {
    const root = freshRepo();
    const bySource = new Map([
      ["src/store.ts", "src-store"],
      ["src/pure.ts", "src-pure"],
    ]);
    expect(readTarget(root, "mcp__patchbay__read_node", { id: "src-store" }, bySource)).toBe("src-store");
    expect(readTarget(root, "mcp__patchbay__read_node", { id: "src/store.ts#save" }, bySource)).toBe("src-store");
    expect(readTarget(root, "mcp__patchbay__read_node", { id: "prd-x" }, bySource)).toBeUndefined();
    expect(readTarget(root, "mcp__patchbay__read_source", { path: "src/pure.ts", range: "1-5" }, bySource)).toBe("src-pure");
    expect(readTarget(root, "Read", { file_path: path.join(root, "src/pure.ts") }, bySource)).toBe("src-pure");
    expect(readTarget(root, "Read", { file_path: "/etc/hosts" }, bySource)).toBeUndefined();
    expect(readTarget(root, "mcp__patchbay__search_nodes", { query: "store" }, bySource)).toBeUndefined();
  });

  it("a Discussion records the Contract Nodes it read, once each", async () => {
    const root = freshRepo();
    const agent = readingAgent(() => [
      { name: "mcp__patchbay__read_node", input: { id: "src/store.ts" } },
      { name: "mcp__patchbay__read_source", input: { path: "src/pure.ts" } },
      { name: "Read", input: { file_path: path.join(root, "src/store.ts") } },
      { name: "mcp__patchbay__search_nodes", input: { query: "x" } },
    ]);
    const ds = new Discussions(root, { run: agent.run });
    const { id, done } = ds.start([], "what does save do?");
    await done;
    expect(ds.get(id)!.read).toEqual(["src-pure", "src-store"]);
  });

  it("Narrow to these binds the Discussion and the next prompt carries their read_node, once", async () => {
    const root = freshRepo();
    const agent = readingAgent(() => []);
    const ds = new Discussions(root, { run: agent.run });
    const { id, done } = ds.start([], "look around");
    await done;
    expect(() => ds.narrow(id, [])).toThrow(/at least one/);
    expect(() => ds.narrow(id, ["src-store", "nope"])).toThrow(/not Contract Nodes: nope/);
    ds.narrow(id, ["src-store", "src-store"]);
    expect(ds.get(id)).toMatchObject({ nodes: ["src-store"], narrowed: true });
    await ds.say(id, "now about the store");
    expect(agent.calls[1].prompt).toMatch(/^The developer narrowed this discussion to these nodes[^\n]*\n<node id="src-store">\n[\s\S]*src\/store\.ts[\s\S]*<\/node>\n\nnow about the store$/);
    expect(ds.get(id)!.narrowed).toBeUndefined();
    await ds.say(id, "and again");
    expect(agent.calls[2].prompt).toBe("and again");
  });

  it("POST /api/discussions/narrow", async () => {
    const root = freshRepo();
    const agent = readingAgent(() => []);
    const discussions = new Discussions(root, { run: agent.run });
    const { id, done } = discussions.start([], "hello");
    await done;
    const server = createServer({ root, uiDir: path.join(root, "no-ui"), port: 0, discussions });
    const port = await listen(server, 5050);
    const post = (body: unknown) => fetch(`http://127.0.0.1:${port}/api/discussions/narrow`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    try {
      expect((await post({ id, nodes: ["src-store"] })).status).toBe(200);
      expect(discussions.get(id)!.nodes).toEqual(["src-store"]);
      expect((await post({ id, nodes: "src-store" })).status).toBe(400);
      expect((await post({ id, nodes: ["nope"] })).status).toBe(409);
    } finally {
      server.close();
    }
  });
});
