import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse as parseToml } from "smol-toml";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { extract } from "../src/extract/index.ts";
import type { GraphPayload, Summary } from "../src/server/api.ts";
import { createServer, listen, readGraph } from "../src/server/server.ts";
import { applySummaryAction, FILE_KEY, pendingTargets, readModuleSummaries, summaryTargets, SummaryWorker } from "../src/summaries.ts";
import type { Summarize } from "../src/summaries.ts";
import { setSummariesEnabled, summariesEnabled } from "../src/settings.ts";
import { writeTopology } from "../src/topology/write.ts";
import { readUsage } from "../src/usage.ts";
import { refresh } from "../src/watcher.ts";

const FIXTURE = path.join(import.meta.dirname, "fixtures/basic");

function freshRepo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-summaries-"));
  fs.cpSync(FIXTURE, root, { recursive: true });
  writeTopology(extract(root), { seed: true });
  return root;
}

/**
 * Stands in for the model: returns `<current_purpose>` unchanged when there is one
 * (what the prompt asks for when the purpose is still accurate), otherwise a purpose
 * made from the first line of the input. Records every input it was sent.
 */
function fakeSummarizer(): { summarize: Summarize; inputs: Array<string> } {
  const inputs: Array<string> = [];
  const summarize: Summarize = async (input) => {
    inputs.push(input);
    const current = input.match(/<current_purpose>\n([\s\S]*?)\n<\/current_purpose>/)?.[1];
    return current ?? `P: ${input.split("\n")[0]}`;
  };
  return { summarize, inputs };
}

async function runWorker(root: string, summarize: Summarize): Promise<Array<string>> {
  const errors: Array<string> = [];
  const worker = new SummaryWorker(root, () => readGraph(root).contracts, summarize, {
    onProgress: () => {},
    onError: (m) => errors.push(m),
  });
  await worker.kick();
  return errors;
}

const contractSummaries = (root: string, id: string) =>
  (parseToml(fs.readFileSync(path.join(root, ".topology/contracts", `${id}.contract.toml`), "utf8")) as {
    summaries?: Record<string, Summary>;
  }).summaries ?? {};

const pendingIds = (root: string) => readGraph(root).summaries.pending;

describe("summary queue", () => {
  it("queues every function, file and module of a fresh repo, functions first", () => {
    const root = freshRepo();
    const pending = pendingIds(root);
    expect(pending).toContain("fn:src/pure.ts#add");
    expect(pending).toContain("file:src/pure.ts");
    expect(pending).toContain("mod:src");
    const kinds = pending.map((id) => id.split(":")[0]);
    expect(kinds.lastIndexOf("fn")).toBeLessThan(kinds.indexOf("file"));
    expect(kinds.lastIndexOf("file")).toBeLessThan(kinds.indexOf("mod"));
  });

  it("the worker writes every pending purpose; contracts hold function and file purposes, modules their own file", async () => {
    const root = freshRepo();
    const { summarize } = fakeSummarizer();
    expect(await runWorker(root, summarize)).toEqual([]);
    expect(pendingIds(root)).toEqual([]);
    const pure = contractSummaries(root, "src-pure");
    expect(pure.add).toMatchObject({ text: "P: Write the purpose of the function `add` in `src/pure.ts`.", status: "unreviewed" });
    expect(pure[FILE_KEY].status).toBe("unreviewed");
    expect(readModuleSummaries(root).src.text).toContain("module (folder) `src`");
    expect(fs.existsSync(path.join(root, ".topology/modules/src.module.toml"))).toBe(true);
  });

  it("a file's input lists its functions' purposes, so functions are written first", async () => {
    const root = freshRepo();
    const { summarize, inputs } = fakeSummarizer();
    await runWorker(root, summarize);
    const fileInput = inputs.find((i) => i.startsWith("Write the purpose of the file `src/pure.ts`"))!;
    expect(fileInput).toContain("add(a: number, b: number): number (exported): P: Write the purpose of the function `add`");
  });

  it("changing one function queues it, its file and its module, and nothing else", async () => {
    const root = freshRepo();
    await runWorker(root, fakeSummarizer().summarize);
    const file = path.join(root, "src/pure.ts");
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("return a + b;", "return b + a;"));
    refresh(root);
    expect(pendingIds(root)).toEqual(["fn:src/pure.ts#add", "file:src/pure.ts", "mod:src"]);
  });

  it("keeps a confirmed purpose confirmed when the model returns the same text", async () => {
    const root = freshRepo();
    await runWorker(root, fakeSummarizer().summarize);
    expect(applySummaryAction(root, readGraph(root).contracts, { target: "fn:src/pure.ts#add", action: "confirm" })).toBe(true);
    const file = path.join(root, "src/pure.ts");
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("return a + b;", "return b + a;"));
    refresh(root);
    const before = contractSummaries(root, "src-pure").add;
    await runWorker(root, fakeSummarizer().summarize);
    const after = contractSummaries(root, "src-pure").add;
    expect(after.status).toBe("confirmed");
    expect(after.text).toBe(before.text);
    expect(after.basis).not.toBe(before.basis);
    expect(pendingIds(root)).toEqual([]);
  });

  it("marks a purpose unreviewed again when the model changes its text", async () => {
    const root = freshRepo();
    await runWorker(root, fakeSummarizer().summarize);
    applySummaryAction(root, readGraph(root).contracts, { target: "fn:src/pure.ts#add", action: "confirm" });
    const file = path.join(root, "src/pure.ts");
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("return a + b;", "return b + a;"));
    refresh(root);
    await runWorker(root, async () => "Adds two numbers in the other order.");
    expect(contractSummaries(root, "src-pure").add).toMatchObject({ text: "Adds two numbers in the other order.", status: "unreviewed" });
  });

  it("never rewrites an overridden purpose; it is reported stale when its basis changes, and confirm clears that", async () => {
    const root = freshRepo();
    await runWorker(root, fakeSummarizer().summarize);
    const target = "fn:src/pure.ts#add";
    applySummaryAction(root, readGraph(root).contracts, { target, action: "override", text: "Sums a and b." });
    const file = path.join(root, "src/pure.ts");
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("return a + b;", "return b + a;"));
    refresh(root);
    expect(pendingIds(root)).not.toContain(target);
    expect(readGraph(root).summaries.stale).toEqual([target]);
    const { summarize, inputs } = fakeSummarizer();
    await runWorker(root, summarize);
    expect(inputs.some((i) => i.includes("function `add`"))).toBe(false);
    expect(contractSummaries(root, "src-pure").add).toMatchObject({ text: "Sums a and b.", status: "overridden" });

    applySummaryAction(root, readGraph(root).contracts, { target, action: "confirm" });
    expect(readGraph(root).summaries.stale).toEqual([]);
    expect(contractSummaries(root, "src-pure").add.status).toBe("overridden");
  });

  it("regenerate drops the purpose so it is queued again", async () => {
    const root = freshRepo();
    await runWorker(root, fakeSummarizer().summarize);
    expect(applySummaryAction(root, readGraph(root).contracts, { target: "mod:src", action: "regenerate" })).toBe(true);
    expect(pendingIds(root)).toEqual(["mod:src"]);
    expect(applySummaryAction(root, readGraph(root).contracts, { target: "fn:nope#x", action: "confirm" })).toBe(false);
  });

  it("a refresh keeps [summaries] in the contract", async () => {
    const root = freshRepo();
    await runWorker(root, fakeSummarizer().summarize);
    const before = contractSummaries(root, "src-pure");
    fs.appendFileSync(path.join(root, "src/pure.ts"), "\nexport const ZERO = 0;\n");
    refresh(root);
    expect(contractSummaries(root, "src-pure")).toEqual(before);
  });

  it("a module waits for its files' purposes: a failed file call leaves the module unwritten", async () => {
    const root = freshRepo();
    const { summarize, inputs } = fakeSummarizer();
    const errors = await runWorker(root, async (input) => {
      if (input.startsWith("Write the purpose of the file `src/pure.ts`")) { throw new Error("overloaded"); }
      return summarize(input);
    });
    expect(errors).toHaveLength(1);
    expect(inputs.some((i) => i.includes("module (folder) `src`"))).toBe(false);
    expect(readModuleSummaries(root).src).toBeUndefined();

    await runWorker(root, summarize);
    const modInput = inputs.find((i) => i.includes("module (folder) `src`"))!;
    expect(modInput).toContain("- src/pure.ts: P: Write the purpose of the file `src/pure.ts`");
    expect(pendingIds(root)).toEqual([]);
  });

  it("a changed file purpose queues its module, and a changed function purpose queues its file", async () => {
    const root = freshRepo();
    await runWorker(root, fakeSummarizer().summarize);
    applySummaryAction(root, readGraph(root).contracts, { target: "fn:src/pure.ts#add", action: "override", text: "Sums a and b." });
    expect(pendingIds(root)).toContain("file:src/pure.ts");
    await runWorker(root, fakeSummarizer().summarize);
    applySummaryAction(root, readGraph(root).contracts, { target: "file:src/pure.ts", action: "override", text: "Pure math." });
    expect(pendingIds(root)).toEqual(["mod:src"]);
  });

  it("records each call's token usage and reports totals by kind in /api/graph", async () => {
    const root = freshRepo();
    const { summarize } = fakeSummarizer();
    const usage = { model: "m", input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 0, cost_usd: 0.001, duration_ms: 50 };
    await runWorker(root, async (input) => ({ text: (await summarize(input)) as string, usage }));
    const records = readUsage(root);
    const total = pendingTargets(summaryTargets(root, readGraph(root).contracts)).length;
    expect(total).toBe(0);
    expect(records.length).toBeGreaterThan(3);
    expect(records[0]).toMatchObject({ target: expect.stringMatching(/^fn:/), kind: "function", output_tokens: 5 });
    const u = readGraph(root).summaries.usage;
    expect(u.calls).toBe(records.length);
    expect(u.output_tokens).toBe(5 * records.length);
    expect(u.by_kind.module?.calls).toBe(records.filter((r) => r.kind === "module").length);
  });

  it("stops after a batch in which every call fails, and leaves the targets queued", async () => {
    const root = freshRepo();
    const total = pendingTargets(summaryTargets(root, readGraph(root).contracts)).length;
    let calls = 0;
    const errors = await runWorker(root, async () => {
      calls++;
      throw new Error("401 invalid x-api-key");
    });
    expect(calls).toBe(4);
    expect(errors[0]).toMatch(/401 invalid x-api-key/);
    expect(pendingIds(root)).toHaveLength(total);
  });
});

describe("turning purpose generation off", () => {
  it("is saved per repo in a settings file outside the repo, and on by default", () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-cfg-")), "patchbay/settings.json");
    expect(summariesEnabled("/repo/a", file)).toBe(true);
    setSummariesEnabled("/repo/a", false, file);
    expect(summariesEnabled("/repo/a", file)).toBe(false);
    expect(summariesEnabled("/repo/b", file)).toBe(true);
    setSummariesEnabled("/repo/a", true, file);
    expect(summariesEnabled("/repo/a", file)).toBe(true);
  });

  it("stops the worker after the calls in flight, ignores kicks while off, and resumes when turned on", async () => {
    const root = freshRepo();
    const total = pendingTargets(summaryTargets(root, readGraph(root).contracts)).length;
    const states: Array<string> = [];
    let calls = 0;
    let worker!: SummaryWorker;
    worker = new SummaryWorker(
      root,
      () => readGraph(root).contracts,
      async (input) => {
        if (++calls === 1) { void worker.setEnabled(false); }
        return fakeSummarizer().summarize(input);
      },
      { onProgress: (_n, state) => states.push(state), onError: () => {} },
      2,
    );
    await worker.kick();
    expect(calls).toBe(2);
    expect(states.at(-1)).toBe("paused");
    expect(pendingIds(root)).toHaveLength(total - 2);

    await worker.kick();
    expect(calls).toBe(2);

    await worker.setEnabled(true);
    expect(pendingIds(root)).toEqual([]);
    expect(states.at(-1)).toBe("idle");
  });
});

describe("summary endpoint", () => {
  let root: string;
  let base: string;
  let server: ReturnType<typeof createServer>;
  let changes = 0;
  const toggles: Array<boolean> = [];

  beforeAll(async () => {
    root = freshRepo();
    const uiDir = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-ui-"));
    fs.writeFileSync(path.join(uiDir, "index.html"), "<html>ui</html>");
    server = createServer({
      root,
      uiDir,
      port: 0,
      workerStatus: () => ({ worker: "no-login" }),
      onSummaryChange: () => changes++,
      setSummariesEnabled: (enabled) => {
        toggles.push(enabled);
        return true;
      },
    });
    base = `http://127.0.0.1:${await listen(server, 5010)}`;
  });
  afterAll(() => {
    server.close();
  });

  const post = (body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${base}/api/summaries`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });

  it("reports the queue and worker state in /api/graph", async () => {
    const g = (await (await fetch(`${base}/api/graph`)).json()) as GraphPayload;
    expect(g.summaries.worker).toBe("no-login");
    expect(g.summaries.pending).toContain("mod:src");
  });

  it("rejects cross-origin and malformed requests", async () => {
    expect((await post({ target: "mod:src", action: "regenerate" }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post({ target: "mod:src", action: "delete" })).status).toBe(400);
    expect((await post({ target: "mod:src", action: "override", text: "  " })).status).toBe(404);
  });

  it("turns generation on and off, and rejects anything but a boolean", async () => {
    const toggle = (body: unknown) =>
      fetch(`${base}/api/summaries/enabled`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await toggle({ enabled: false })).status).toBe(200);
    expect((await toggle({ enabled: "no" })).status).toBe(400);
    expect(toggles).toEqual([false]);
  });

  it("stores an override and tells the worker", async () => {
    const res = await post({ target: "mod:src", action: "override", text: "Example service and store." });
    expect(res.status).toBe(200);
    expect(changes).toBe(1);
    expect(readModuleSummaries(root).src).toMatchObject({ text: "Example service and store.", status: "overridden" });
    const g = (await (await fetch(`${base}/api/graph`)).json()) as GraphPayload;
    expect(g.summaries.pending).not.toContain("mod:src");
    expect(g.summaries.modules.src.text).toBe("Example service and store.");
  });
});
