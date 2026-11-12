import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse as parseToml } from "smol-toml";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyDiffs, diffId, exportLine } from "../src/drift.ts";
import { extract } from "../src/extract/index.ts";
import type { GraphPayload } from "../src/server/api.ts";
import { EventHub } from "../src/server/events.ts";
import { actOnDiffs, createServer, listen, readGraph } from "../src/server/server.ts";
import { readReverted } from "../src/topology/streams.ts";
import { writeTopology } from "../src/topology/write.ts";
import { isRelevant, refresh, watchRepo } from "../src/watcher.ts";

const FIXTURE = path.join(import.meta.dirname, "fixtures/basic");

function freshRepo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-drift-"));
  fs.cpSync(FIXTURE, root, { recursive: true });
  writeTopology(extract(root), { seed: true });
  return root;
}

const contractToml = (root: string, id: string) =>
  parseToml(fs.readFileSync(path.join(root, ".topology/contracts", `${id}.contract.toml`), "utf8")) as Record<string, unknown>;

const PURE_WITH_FETCH = `export type JobState = "queued" | "running" | "done";

export enum Color {
  Red,
  Green,
}

export async function add(a: number, b: number): Promise<number> {
  await fetch("http://example.com");
  return a + b;
}

export function shuffle<T>(items: T[]): T[] {
  return [...items].sort(() => Math.random() - 0.5);
}
`;

describe("drift", () => {
  it("init seeds authored fields from derived fields, so a fresh repo has no drift", () => {
    const root = freshRepo();
    expect(readGraph(root).drift).toEqual({ staged: [], broken: [] });
    expect(contractToml(root, "src-net").side_effects_declared).toEqual(["net_out", "env_read"]);
    expect(contractToml(root, "src-pure").exports_declared).toEqual([
      "add(a: number, b: number): number",
      "enum Color",
      "shuffle<T>(items: T[]): T[]",
      "type JobState",
    ]);
  });

  it("stages a + diff for a new effect and a − / + pair for a changed signature", () => {
    const root = freshRepo();
    fs.writeFileSync(path.join(root, "src/pure.ts"), PURE_WITH_FETCH);
    refresh(root);
    const staged = readGraph(root).drift.staged.filter((d) => d.node === "src-pure");
    expect(staged.map((d) => [d.field, d.op, d.value])).toEqual([
      ["side_effects_declared", "add", "net_out"],
      ["exports_declared", "add", "add(a: number, b: number): Promise<number>"],
      ["exports_declared", "remove", "add(a: number, b: number): number"],
    ]);
    expect(staged.every((d) => d.source === "extractor" && d.breaks)).toBe(true);
    expect(staged[0].cause).toEqual({
      path: ["src/pure.ts#add", 'fetch() at src/pure.ts:9'],
      site: "fetch() at src/pure.ts:9",
    });
  });

  it("gives a barrel's effect diff the cause from the file it re-exports", () => {
    const root = freshRepo();
    const file = path.join(root, "src/service.ts");
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace('await save("/tmp/value", value);', 'await save("/tmp/value", value);\n  await fetch("http://example.com");'));
    refresh(root);
    const barrel = readGraph(root).drift.staged.find((d) => d.node === "src-index" && d.value === "net_out");
    expect(barrel?.cause).toEqual({
      path: ["src/index.ts re-exports src/service.ts", "src/service.ts#persist", "fetch() at src/service.ts:5"],
      site: "fetch() at src/service.ts:5",
    });
  });

  it("accept writes only the authored field and clears the diff", () => {
    const root = freshRepo();
    fs.writeFileSync(path.join(root, "src/pure.ts"), PURE_WITH_FETCH);
    refresh(root);
    const before = contractToml(root, "src-pure");
    const ids = readGraph(root).drift.staged.filter((d) => d.node === "src-pure").map((d) => d.id);
    expect(actOnDiffs(root, "accept", ids)).toEqual(["src-pure"]);
    const after = contractToml(root, "src-pure");
    expect(after.side_effects_declared).toEqual(["net_out", "random"]);
    expect(after.exports_declared).toContain("add(a: number, b: number): Promise<number>");
    expect(after.exports_declared).not.toContain("add(a: number, b: number): number");
    expect(after.derived).toEqual(before.derived);
    expect(readGraph(root).drift.staged).toEqual([]);
  });

  it("revert keeps the authored value and lists a contract-breaking diff as broken", () => {
    const root = freshRepo();
    fs.writeFileSync(path.join(root, "src/pure.ts"), PURE_WITH_FETCH);
    refresh(root);
    const id = diffId("src-pure", "side_effects_declared", "add", "net_out");
    actOnDiffs(root, "revert", [id]);
    const { drift } = readGraph(root);
    expect(drift.staged.map((d) => d.id)).not.toContain(id);
    expect(drift.broken.map((d) => d.id)).toEqual([id]);
    expect(contractToml(root, "src-pure").side_effects_declared).toEqual(["random"]);

    // Once the code stops doing net_out, the revert is forgotten; doing it again re-stages it.
    fs.copyFileSync(path.join(FIXTURE, "src/pure.ts"), path.join(root, "src/pure.ts"));
    refresh(root);
    expect(readGraph(root).drift).toEqual({ staged: [], broken: [] });
    expect(readReverted(root).size).toBe(0);
  });

  it("does not list a reverted removal of an effect as broken", () => {
    const root = freshRepo();
    fs.writeFileSync(path.join(root, "src/pure.ts"), "export function add(a: number, b: number): number {\n  return a + b;\n}\n");
    refresh(root);
    const id = diffId("src-pure", "side_effects_declared", "remove", "random");
    expect(readGraph(root).drift.staged.map((d) => d.id)).toContain(id);
    actOnDiffs(root, "revert", [id]);
    expect(readGraph(root).drift.broken.map((d) => d.id)).not.toContain(id);
  });

  it("a file created after init has every effect and export staged", () => {
    const root = freshRepo();
    fs.writeFileSync(path.join(root, "src/clock.ts"), "export function now(): number {\n  return Date.now();\n}\n");
    refresh(root);
    const staged = readGraph(root).drift.staged.filter((d) => d.node === "src-clock");
    expect(staged.map((d) => `${d.op} ${d.value}`)).toEqual(["add clock", "add now(): number"]);
  });

  it("re-reads a contract whose export signature holds an escaped backslash before an escaped quote", () => {
    // smol-toml 1.3.1 wrote this TOML but could not parse it back, which crashed serve.
    const root = freshRepo();
    fs.writeFileSync(path.join(root, "src/prompt.ts"), 'export const PROMPT = "say \\\\\\"hi\\\\\\"";\n');
    refresh(root);
    expect(() => refresh(root)).not.toThrow();
    expect(contractToml(root, "src-prompt").derived).toBeTruthy();
  });

  it("drops contracts whose source was deleted and reports them as stale", () => {
    const root = freshRepo();
    fs.rmSync(path.join(root, "src/pure.ts"));
    refresh(root);
    const g = readGraph(root);
    expect(g.stale).toEqual(["src/pure.ts"]);
    expect(g.contracts.some((c) => c.source === "src/pure.ts")).toBe(false);
  });
});

describe("drift helpers", () => {
  it("formats export lines", () => {
    expect(exportLine({ name: "f", kind: "function", signature: "(a: string): void" })).toBe("f(a: string): void");
    expect(exportLine({ name: "X", kind: "const", signature: "number" })).toBe("const X: number");
    expect(exportLine({ name: "T", kind: "type" })).toBe("type T");
  });

  it("keeps declared effects in vocabulary order", () => {
    const d = { id: "", node: "n", field: "side_effects_declared" as const, source: "extractor" as const, breaks: true };
    expect(applyDiffs(["random"], "side_effects_declared", [{ ...d, op: "add", value: "db_read" }])).toEqual(["db_read", "random"]);
  });

  it("watches only files that change the extraction", () => {
    expect(isRelevant("src/a.ts")).toBe(true);
    expect(isRelevant("types/x.d.ts")).toBe(true);
    expect(isRelevant("packages/a/tsconfig.json")).toBe(true);
    expect(isRelevant(".topology/effects.toml")).toBe(true);
    expect(isRelevant(".topology/contracts/a.contract.toml")).toBe(false);
    expect(isRelevant("node_modules/x/index.ts")).toBe(false);
    expect(isRelevant("README.md")).toBe(false);
  });
});

describe("watcher", () => {
  it("re-extracts after a source file changes", async () => {
    const root = freshRepo();
    const done = new Promise<string[]>((resolve, reject) => {
      const w = watchRepo(root, {
        onStart: () => {},
        onDone: (r) => {
          w.close();
          resolve(r.changed);
        },
        onError: reject,
      }, 50);
      setTimeout(() => fs.writeFileSync(path.join(root, "src/pure.ts"), PURE_WITH_FETCH), 100);
    });
    expect(await done).toContain("src-pure");
    expect(readGraph(root).drift.staged.some((d) => d.node === "src-pure")).toBe(true);
  }, 10_000);
});

describe("diff endpoints", () => {
  let root: string;
  let base: string;
  let server: ReturnType<typeof createServer>;
  const events = new EventHub();

  beforeAll(async () => {
    root = freshRepo();
    fs.writeFileSync(path.join(root, "src/pure.ts"), PURE_WITH_FETCH);
    refresh(root);
    const uiDir = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-ui-"));
    fs.writeFileSync(path.join(uiDir, "index.html"), "<html>ui</html>");
    server = createServer({ root, uiDir, port: 0, events });
    base = `http://127.0.0.1:${await listen(server, 4990)}`;
  });
  afterAll(() => {
    events.close();
    server.close();
  });

  const post = (action: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${base}/api/diffs/${action}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });

  it("rejects cross-origin and non-JSON requests", async () => {
    expect((await post("accept", { ids: [] }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await fetch(`${base}/api/diffs/accept`, { method: "POST", body: "ids=x" })).status).toBe(405);
  });

  it("accepts diffs over HTTP", async () => {
    const g = (await (await fetch(`${base}/api/graph`)).json()) as GraphPayload;
    const ids = g.drift.staged.map((d) => d.id);
    expect(ids.length).toBeGreaterThan(0);
    const res = await post("accept", { ids });
    expect(await res.json()).toEqual({ touched: ["src-pure"] });
    const after = (await (await fetch(`${base}/api/graph`)).json()) as GraphPayload;
    expect(after.drift.staged).toEqual([]);
  });
});
