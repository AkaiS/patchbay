import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse as parseToml } from "smol-toml";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyDiffs, applyEffectDiffs, diffId, exportLine } from "../src/drift.ts";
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
    expect(contractToml(root, "src-net").effects_declared).toEqual({ ping: ["net_out", "env_read"] });
    // Effects are declared per exported function; a barrel declares nothing it re-exports.
    expect(contractToml(root, "src-service").effects_declared).toEqual({
      "Archiver.archive": ["fs_write"],
      loadAll: ["fs_read"],
      persist: ["fs_write"],
      stamp: ["clock"],
    });
    expect(contractToml(root, "src-index").effects_declared).toEqual({});
    expect(contractToml(root, "src-net").side_effects_declared).toBeUndefined();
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
    expect(staged.map((d) => [d.field, d.op, d.value, d.unit])).toEqual([
      ["effects_declared", "add", "net_out", "add"],
      ["exports_declared", "add", "add(a: number, b: number): Promise<number>", undefined],
      ["exports_declared", "remove", "add(a: number, b: number): number", undefined],
    ]);
    expect(staged.every((d) => d.source === "extractor" && d.breaks)).toBe(true);
    expect(staged[0].cause).toEqual({
      path: ["src/pure.ts#add", 'fetch() at src/pure.ts:9'],
      site: "fetch() at src/pure.ts:9",
    });
  });

  it("stages a new effect on the function that gained it, not on the barrel that re-exports it", () => {
    const root = freshRepo();
    const file = path.join(root, "src/service.ts");
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace('await save("/tmp/value", value);', 'await save("/tmp/value", value);\n  await fetch("http://example.com");'));
    refresh(root);
    const net = readGraph(root).drift.staged.filter((d) => d.value === "net_out");
    expect(net.map((d) => `${d.node} ${d.unit}`)).toEqual(["src-service persist"]);
    expect(net[0].cause).toEqual({ path: ["src/service.ts#persist", "fetch() at src/service.ts:5"], site: "fetch() at src/service.ts:5" });
  });

  it("names the new call when the effect comes through a function that already declares it", () => {
    const root = freshRepo();
    const file = path.join(root, "src/pure.ts");
    fs.writeFileSync(
      file,
      'import { persist } from "./service.ts";\n' + fs.readFileSync(file, "utf8").replace("return a + b;", 'void persist("x");\n  return a + b;'),
    );
    refresh(root);
    const [d] = readGraph(root).drift.staged.filter((x) => x.node === "src-pure" && x.value === "fs_write");
    expect(d.cause!.path.slice(0, 2)).toEqual(["src/pure.ts#add", "src/service.ts#persist"]);
    // The write in store.ts is old code; the change is add's new call into persist.
    expect(d.cause!.edge).toEqual({ from: "src/pure.ts#add", to: "src/service.ts#persist" });
  });

  it("stages an effect a second function picks up, even when another function in the file declares it", () => {
    const root = freshRepo();
    const file = path.join(root, "src/pure.ts");
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("return a + b;", "return a + b + Math.random();"));
    refresh(root);
    const staged = readGraph(root).drift.staged.filter((d) => d.field === "effects_declared");
    expect(staged.map((d) => d.id)).toEqual([diffId("src-pure", "effects_declared", "add", "random", "add")]);
  });

  it("declares effects of top-level code and exported values under (file)", () => {
    const root = freshRepo();
    fs.writeFileSync(path.join(root, "src/boot.ts"), "export const STARTED = Date.now();\n");
    refresh(root);
    const staged = readGraph(root).drift.staged.filter((d) => d.node === "src-boot" && d.field === "effects_declared");
    expect(staged.map((d) => `${d.unit} ${d.op} ${d.value}`)).toEqual(["(file) add clock"]);
  });

  it("moves a file-level side_effects_declared onto its functions, keeping undeclared effects staged", () => {
    const root = freshRepo();
    const file = path.join(root, ".topology/contracts/src-net.contract.toml");
    const text = fs.readFileSync(file, "utf8").replace(/\[effects_declared\]\nping = .*\n/, "").replace('id = "src-net"', 'id = "src-net"\nside_effects_declared = [ "net_out" ]');
    fs.writeFileSync(file, text);
    refresh(root);
    expect(contractToml(root, "src-net").effects_declared).toEqual({ ping: ["net_out"] });
    expect(contractToml(root, "src-net").side_effects_declared).toBeUndefined();
    expect(readGraph(root).drift.staged.map((d) => d.id)).toEqual([diffId("src-net", "effects_declared", "add", "env_read", "ping")]);
  });

  it("accept writes only the authored field and clears the diff", () => {
    const root = freshRepo();
    fs.writeFileSync(path.join(root, "src/pure.ts"), PURE_WITH_FETCH);
    refresh(root);
    const before = contractToml(root, "src-pure");
    const ids = readGraph(root).drift.staged.filter((d) => d.node === "src-pure").map((d) => d.id);
    expect(actOnDiffs(root, "accept", ids)).toEqual(["src-pure"]);
    const after = contractToml(root, "src-pure");
    expect(after.effects_declared).toEqual({ add: ["net_out"], shuffle: ["random"] });
    expect(after.exports_declared).toContain("add(a: number, b: number): Promise<number>");
    expect(after.exports_declared).not.toContain("add(a: number, b: number): number");
    expect(after.derived).toEqual(before.derived);
    expect(readGraph(root).drift.staged).toEqual([]);
  });

  it("revert keeps the authored value and lists a contract-breaking diff as broken", () => {
    const root = freshRepo();
    fs.writeFileSync(path.join(root, "src/pure.ts"), PURE_WITH_FETCH);
    refresh(root);
    const id = diffId("src-pure", "effects_declared", "add", "net_out", "add");
    actOnDiffs(root, "revert", [id]);
    const { drift } = readGraph(root);
    expect(drift.staged.map((d) => d.id)).not.toContain(id);
    expect(drift.broken.map((d) => d.id)).toEqual([id]);
    expect(contractToml(root, "src-pure").effects_declared).toEqual({ shuffle: ["random"] });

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
    const id = diffId("src-pure", "effects_declared", "remove", "random", "shuffle");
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

  it("keeps declared effects in vocabulary order and drops a function left with none", () => {
    const d = { id: "", node: "n", field: "effects_declared" as const, source: "extractor" as const, breaks: true };
    expect(applyDiffs(["random"], "effects_declared", [{ ...d, op: "add", value: "db_read" }])).toEqual(["db_read", "random"]);
    const next = applyEffectDiffs({ a: ["random"], b: ["clock"] }, [
      { ...d, unit: "a", op: "remove", value: "random" },
      { ...d, unit: "c", op: "add", value: "net_out" },
    ]);
    expect(next).toEqual({ b: ["clock"], c: ["net_out"] });
  });

  it("watches only files that change the extraction", () => {
    expect(isRelevant("src/a.ts")).toBe(true);
    expect(isRelevant("types/x.d.ts")).toBe(true);
    expect(isRelevant("packages/a/tsconfig.json")).toBe(true);
    expect(isRelevant(".topology/effects.toml")).toBe(true);
    expect(isRelevant(".topology/contracts/a.contract.toml")).toBe(false);
    expect(isRelevant("node_modules/x/index.ts")).toBe(false);
    expect(isRelevant("README.md")).toBe(true); // may be an Intent Node source doc
  });
});

describe("watcher", () => {
  it("re-extracts after a source file changes", async () => {
    const root = freshRepo();
    const done = new Promise<Array<string>>((resolve, reject) => {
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
