import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { Builds } from "../src/builds.ts";
import { Discussions } from "../src/discussions.ts";
import { extract } from "../src/extract/index.ts";
import { createServer, listen } from "../src/server/server.ts";
import { writeTopology } from "../src/topology/write.ts";

const FIXTURE = path.join(import.meta.dirname, "fixtures/basic");

function freshRepo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-stop-"));
  fs.cpSync(FIXTURE, root, { recursive: true });
  writeTopology(extract(root), { seed: true });
  return root;
}

type Call = { prompt: string; options: Options };
const signal = { signal: new AbortController().signal } as never;
const tick = () => new Promise((r) => { setTimeout(r, 10); });

/**
 * A stand-in for `query`. A prompt with "hang" waits until the turn is aborted; a prompt with
 * "edit" edits src/store.ts and creates src/new.ts through `canUseTool`, twice each.
 */
function agent(root: string) {
  const calls: Array<Call> = [];
  const run = ((params: Call) => {
    calls.push(params);
    return (async function* () {
      yield { type: "system", subtype: "init", session_id: "sess-stop" };
      if (params.prompt.includes("hang")) {
        const s = params.options.abortController!.signal;
        await new Promise((r) => { if (s.aborted) { r(null); } else { s.addEventListener("abort", r); } });
        throw new Error("aborted");
      }
      if (params.prompt.includes("edit")) {
        for (let i = 0; i < 2; i++) {
          for (const f of ["src/store.ts", "src/new.ts"]) {
            const decision = await params.options.canUseTool!("Write", { file_path: path.join(root, f) }, signal);
            if (decision?.behavior === "allow") { fs.appendFileSync(path.join(root, f), `// edit ${i}\n`); }
          }
        }
      }
      yield { type: "assistant", session_id: "sess-stop", message: { content: [{ type: "text", text: `turn ${calls.length}` }] } };
      yield { type: "result", subtype: "success", is_error: false, result: "ok", session_id: "sess-stop" };
    })();
  }) as never;
  return { run, calls };
}

describe("Stop and Revert (SPEC §7.3)", () => {
  it("Stop ends the running turn, keeps the transcript, and the next message resumes the session", async () => {
    const root = freshRepo();
    const a = agent(root);
    const ds = new Discussions(root, { run: a.run });
    const { id, done } = ds.start([], "hang please");
    await tick();
    expect(ds.get(id)!.state).toBe("running");
    expect(() => ds.say(id, "more")).toThrow(/still answering/);
    ds.stop(id);
    await done;
    expect(ds.get(id)).toMatchObject({ state: "awaiting_review", sessionId: "sess-stop" });
    expect(ds.get(id)!.messages.at(-1)).toMatchObject({ role: "tool", text: "Stopped." });
    expect(() => ds.stop(id)).toThrow(/no turn is running/);
    await ds.say(id, "go on");
    expect(a.calls[1].options.resume).toBe("sess-stop");
    expect(ds.get(id)).toMatchObject({ state: "awaiting_review" });
    expect(ds.get(id)!.messages.at(-1)).toMatchObject({ role: "assistant", text: "turn 2" });
  });

  it("Stop during Resolve keeps the Discussion", async () => {
    const root = freshRepo();
    const a = agent(root);
    const ds = new Discussions(root, { run: a.run });
    const { id, done } = ds.start([], "hello");
    await done;
    // The Resolve prompt has no "hang", so hang the stub on the resolving turn instead.
    const hanging = ((params: Call) => (a.run as unknown as (p: Call) => unknown)({ ...params, prompt: `hang ${params.prompt}` })) as never;
    const ds2 = new Discussions(root, { run: hanging });
    const resolved = ds2.resolve(id);
    await tick();
    ds2.stop(id);
    expect(await resolved).toEqual({ ok: false, error: "stopped" });
    expect(ds2.get(id)).toMatchObject({ state: "awaiting_review" });
  });

  it("Revert puts back the edited files as they were before the Discussion's first edit", async () => {
    const root = freshRepo();
    const a = agent(root);
    const builds = new Builds(root);
    const ds = new Discussions(root, { run: a.run, builds });
    const store = path.join(root, "src/store.ts");
    const before = fs.readFileSync(store, "utf8");
    const { id, done } = ds.start([], "hello");
    await done;
    expect(() => ds.revert(id)).toThrow(/not changed code/);
    await ds.say(id, "edit the store");
    expect(ds.get(id)!.edited).toEqual(["src/new.ts", "src/store.ts"]);
    expect(fs.readFileSync(store, "utf8")).toBe(`${before}// edit 0\n// edit 1\n`);

    expect(ds.revert(id)).toEqual(["src/new.ts", "src/store.ts"]);
    expect(fs.readFileSync(store, "utf8")).toBe(before);
    expect(fs.existsSync(path.join(root, "src/new.ts"))).toBe(false);
    expect(ds.get(id)).toMatchObject({ edited: [], reverted: ["src/new.ts", "src/store.ts"] });
    expect(ds.get(id)!.messages.at(-1)).toMatchObject({ role: "tool", text: "Reverted: src/new.ts, src/store.ts" });
    // The code-change task is free again.
    expect(builds.hold("someone-else")).toBe(true);
    builds.release("someone-else");

    // The agent hears about it on its next turn, once.
    await ds.say(id, "what now?");
    expect(a.calls[2].prompt).toMatch(/^The developer reverted your edits: these files are back as they were before you edited them: src\/new.ts, src\/store.ts\.\n\nwhat now\?$/);
    await ds.say(id, "and now?");
    expect(a.calls[3].prompt).toBe("and now?");
  });

  it("POST /api/discussions/stop and /revert", async () => {
    const root = freshRepo();
    const a = agent(root);
    const discussions = new Discussions(root, { run: a.run, builds: new Builds(root) });
    const { id, done } = discussions.start([], "hello");
    await done;
    const server = createServer({ root, uiDir: path.join(root, "no-ui"), port: 0, discussions });
    const port = await listen(server, 5090);
    const post = (action: string) =>
      fetch(`http://127.0.0.1:${port}/api/discussions/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });
    try {
      expect((await post("stop")).status).toBe(409);
      expect((await post("revert")).status).toBe(409);
      await discussions.say(id, "edit");
      expect((await post("revert")).status).toBe(200);
      expect(discussions.get(id)!.edited).toEqual([]);
    } finally {
      server.close();
    }
  });
});
