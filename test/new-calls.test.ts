import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extract } from "../src/extract/index.ts";
import { committedContracts, newCalls } from "../src/new-calls.ts";
import type { CallSource } from "../src/new-calls.ts";
import { readGraph } from "../src/server/server.ts";
import { writeTopology } from "../src/topology/write.ts";
import { refresh } from "../src/watcher.ts";

const contract = (source: string, fns: Record<string, Array<string>>): CallSource & { contract_file: string } => ({
  source,
  contract_file: `.topology/contracts/${source}.contract.toml`,
  derived: { functions: Object.entries(fns).map(([name, calls]) => ({ name, calls })) },
});

describe("newCalls", () => {
  it("lists cross-file call pairs the committed copy does not have", () => {
    const now = contract("src/a.ts", { run: ["src/b.ts#load", "src/c.ts#save", "src/a.ts#helper"], helper: [] });
    const head = contract("src/a.ts", { run: ["src/b.ts#load"], helper: [] });
    expect(newCalls([now], new Map([[now.contract_file, head]]))).toEqual([{ from: "src/a.ts#run", to: "src/c.ts#save", effects: [] }]);
  });

  it("treats every pair of a contract file missing from HEAD as new, and an unchanged file as having none", () => {
    const added = contract("src/new.ts", { go: ["src/b.ts#load"] });
    const same = contract("src/old.ts", { go: ["src/b.ts#load"] });
    expect(newCalls([added, same], new Map([[added.contract_file, null]]))).toEqual([{ from: "src/new.ts#go", to: "src/b.ts#load", effects: [] }]);
  });

  it("counts a renamed caller's pairs as new", () => {
    const now = contract("src/a.ts", { start: ["src/b.ts#load"] });
    const head = contract("src/a.ts", { run: ["src/b.ts#load"] });
    expect(newCalls([now], new Map([[now.contract_file, head]]))).toEqual([{ from: "src/a.ts#start", to: "src/b.ts#load", effects: [] }]);
  });
});

describe("effects on new calls", () => {
  it("carries the callee's side effects, even when the caller already declares them", () => {
    // saveUser already does fs_write, so gaining writeCache stages no effect diff.
    const now: CallSource & { contract_file: string } = {
      source: "src/a.ts",
      contract_file: ".topology/contracts/src-a.contract.toml",
      derived: { functions: [{ name: "saveUser", calls: ["src/b.ts#writeCache", "src/c.ts#format"], side_effects: ["fs_write"] }] },
    };
    const b = { source: "src/b.ts", contract_file: ".topology/contracts/src-b.contract.toml", derived: { functions: [{ name: "writeCache", calls: [], side_effects: ["fs_write", "clock"] }] } };
    const c = { source: "src/c.ts", contract_file: ".topology/contracts/src-c.contract.toml", derived: { functions: [{ name: "format", calls: [], side_effects: [] }] } };
    const head = contract("src/a.ts", { saveUser: [] });
    expect(newCalls([now, b, c], new Map([[now.contract_file, head]]))).toEqual([
      { from: "src/a.ts#saveUser", to: "src/b.ts#writeCache", effects: ["fs_write", "clock"] },
      { from: "src/a.ts#saveUser", to: "src/c.ts#format", effects: [] },
    ]);
  });
});

describe("new calls from git", () => {
  const git = (root: string, ...args: Array<string>) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

  it("marks a call added after the last commit, until the contract files are committed", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-newcalls-"));
    fs.mkdirSync(path.join(root, "src"));
    fs.writeFileSync(path.join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, module: "nodenext" }, include: ["src"] }));
    fs.writeFileSync(path.join(root, "src/b.ts"), "export function load(): number {\n  return 1;\n}\n");
    fs.writeFileSync(path.join(root, "src/a.ts"), "export function run(): number {\n  return 2;\n}\n");
    writeTopology(extract(root), { seed: true });
    git(root, "init", "-q");
    git(root, "config", "user.name", "Test");
    git(root, "config", "user.email", "test@example.com");
    git(root, "add", "-A");
    git(root, "commit", "-qm", "init");
    expect(readGraph(root).newCalls).toEqual([]);

    fs.writeFileSync(path.join(root, "src/a.ts"), 'import { load } from "./b.ts";\nexport function run(): number {\n  return load() + 1;\n}\n');
    refresh(root);
    expect(readGraph(root).newCalls).toEqual([{ from: "src/a.ts#run", to: "src/b.ts#load", effects: [] }]);

    git(root, "add", "-A");
    git(root, "commit", "-qm", "call load");
    expect(readGraph(root).newCalls).toEqual([]);
  });

  it("finds none outside a git repo", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-newcalls-"));
    expect(committedContracts(root).size).toBe(0);
  });
});
