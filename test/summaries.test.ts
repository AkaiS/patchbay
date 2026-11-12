import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse as parseToml } from "smol-toml";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { extract } from "../src/extract/index.ts";
import type { GraphPayload, Summary } from "../src/server/api.ts";
import { createServer, listen, readGraph } from "../src/server/server.ts";
import { hasCredentials } from "../src/summarizer.ts";
import {
  applySummaryAction,
  FILE_KEY,
  pendingTargets,
  readModuleSummaries,
  summaryTargets,
  SummaryWorker,
  type Summarize,
} from "../src/summaries.ts";
import { writeTopology } from "../src/topology/write.ts";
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
function fakeSummarizer(): { summarize: Summarize; inputs: string[] } {
  const inputs: string[] = [];
  const summarize: Summarize = async (input) => {
    inputs.push(input);
    const current = input.match(/<current_purpose>\n([\s\S]*?)\n<\/current_purpose>/)?.[1];
    return current ?? `P: ${input.split("\n")[0]}`;
  };
  return { summarize, inputs };
}

async function runWorker(root: string, summarize: Summarize): Promise<string[]> {
  const errors: string[] = [];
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
      if (input.startsWith("Write the purpose of the file `src/pure.ts`")) throw new Error("overloaded");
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

describe("credentials", () => {
  it("finds an API key, a token or an `ant auth login` profile", () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-cfg-"));
    expect(hasCredentials({ ANTHROPIC_CONFIG_DIR: empty })).toBe(false);
    expect(hasCredentials({ ANTHROPIC_CONFIG_DIR: empty, ANTHROPIC_API_KEY: "x" })).toBe(true);
    fs.mkdirSync(path.join(empty, "configs"));
    fs.writeFileSync(path.join(empty, "configs/default.json"), "{}");
    expect(hasCredentials({ ANTHROPIC_CONFIG_DIR: empty })).toBe(true);
  });
});

describe("summary endpoint", () => {
  let root: string;
  let base: string;
  let server: ReturnType<typeof createServer>;
  let changes = 0;

  beforeAll(async () => {
    root = freshRepo();
    const uiDir = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-ui-"));
    fs.writeFileSync(path.join(uiDir, "index.html"), "<html>ui</html>");
    server = createServer({
      root,
      uiDir,
      port: 0,
      workerStatus: () => ({ worker: "no-credentials" }),
      onSummaryChange: () => changes++,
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
    expect(g.summaries.worker).toBe("no-credentials");
    expect(g.summaries.pending).toContain("mod:src");
  });

  it("rejects cross-origin and malformed requests", async () => {
    expect((await post({ target: "mod:src", action: "regenerate" }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post({ target: "mod:src", action: "delete" })).status).toBe(400);
    expect((await post({ target: "mod:src", action: "override", text: "  " })).status).toBe(404);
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
