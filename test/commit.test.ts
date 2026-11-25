import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { commitReady, uncommitted } from "../src/commit.ts";
import { commitContract, isGitRepo } from "../src/git.ts";
import { extract } from "../src/extract/index.ts";
import { actOnIntent, addIntent, readIntent, startRequest } from "../src/intent.ts";
import type { IntentNode } from "../src/server/api.ts";
import { actOnDiffs, createServer, listen, readGraph } from "../src/server/server.ts";
import { writeTopology } from "../src/topology/write.ts";
import { refresh } from "../src/watcher.ts";

const FIXTURE = path.join(import.meta.dirname, "fixtures/basic");

const git = (root: string, ...args: Array<string>) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

/** The basic fixture with contracts, committed to a fresh git repo. */
function gitRepo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-commit-"));
  fs.cpSync(FIXTURE, root, { recursive: true });
  writeTopology(extract(root), { seed: true });
  git(root, "init", "-q");
  git(root, "config", "user.name", "Test");
  git(root, "config", "user.email", "test@example.com");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "init");
  return root;
}

const editPure = (root: string, from: string, to: string) => {
  const file = path.join(root, "src/pure.ts");
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(from, to));
  refresh(root);
};

const request = (over: Partial<IntentNode>): IntentNode => ({
  id: "req-1",
  kind: "request",
  title: "R",
  file: ".topology/intent/req-1.request.md",
  body: "",
  rejected: [],
  invariants: [],
  ...over,
});

describe("uncommitted", () => {
  it("counts diffs and Intent Nodes accepted after the request's last commit", () => {
    const req = request({
      committedAt: "2026-11-16T10:00:00.000Z",
      acceptedDiffs: [
        { node: "src-a", field: "exports_declared", op: "add", value: "a", at: "2026-11-16T09:00:00.000Z" },
        { node: "src-b", field: "exports_declared", op: "add", value: "b", at: "2026-11-16T11:00:00.000Z" },
      ],
    });
    const adr = request({ id: "adr-1", kind: "adr", file: ".topology/intent/adr-1.adr.md", request: "req-1", accepted: "2026-11-16T11:30:00.000Z" });
    const old = request({ id: "adr-0", kind: "adr", file: ".topology/intent/adr-0.adr.md", request: "req-1", accepted: "2026-11-16T08:00:00.000Z" });
    const u = uncommitted([req, adr, old], "req-1");
    expect(u.diffs.map((d) => d.node)).toEqual(["src-b"]);
    expect(u.nodes.map((n) => n.id)).toEqual(["adr-1"]);
  });

  it("is ready once nothing linked to the request is staged", () => {
    const req = request({ acceptedDiffs: [{ node: "src-a", field: "exports_declared", op: "add", value: "a", at: "2026-11-16T09:00:00.000Z" }] });
    expect(commitReady([req], [], "req-1")).toBe(true);
    expect(commitReady([req], [{ request: "req-1" }], "req-1")).toBe(false);
    expect(commitReady([req, request({ id: "adr-1", kind: "adr", request: "req-1", staged: true })], [], "req-1")).toBe(false);
    expect(commitReady([request({})], [], "req-1")).toBe(false);
  });
});

describe("commitContract", () => {
  it("commits the accepted contract and the request file, and leaves code out", () => {
    const root = gitRepo();
    const id = startRequest(root, "Async add", undefined, new Date("2026-11-16T10:00:00Z"));
    editPure(root, "export function add(a: number, b: number): number {", "export async function add(a: number, b: number): Promise<number> {");
    const staged = readGraph(root).drift.staged.filter((d) => d.request === id);
    expect(staged.length).toBeGreaterThan(0);
    actOnDiffs(root, "accept", staged.map((d) => d.id));
    fs.writeFileSync(path.join(root, "notes.txt"), "unrelated\n");

    const { hash, files } = commitContract(root, id);

    const committed = git(root, "show", "--name-only", "--format=%s", hash).split("\n");
    expect(committed[0]).toBe("Contract: Async add");
    expect(committed.slice(1).filter(Boolean).sort()).toEqual(files);
    expect(files).toContain(".topology/intent/req-20261116-async-add.request.md");
    expect(files.some((f) => f.startsWith(".topology/contracts/"))).toBe(true);
    expect(files).not.toContain("src/pure.ts");
    // Code and unrelated files stay in the working tree.
    expect(git(root, "status", "--porcelain")).toContain("src/pure.ts");
    expect(git(root, "status", "--porcelain")).toContain("notes.txt");
    const req = readIntent(root).nodes.find((n) => n.id === id)!;
    expect(req.committedAt).toEqual(expect.any(String));
    expect(uncommitted(readIntent(root).nodes, id).diffs).toEqual([]);
  });

  it("includes Intent Nodes accepted under the request", () => {
    const root = gitRepo();
    const id = startRequest(root, "Decide", undefined, new Date("2026-11-16T10:00:00Z"));
    addIntent(root, { kind: "adr", title: "Use git for commits" });
    actOnIntent(root, "accept", ["adr-use-git-for-commits"]);
    const { files } = commitContract(root, id);
    expect(files).toEqual([".topology/intent/adr-use-git-for-commits.adr.md", ".topology/intent/req-20261116-decide.request.md"]);
  });

  it("refuses a request with nothing uncommitted, and a folder that is not a git repo", () => {
    const root = gitRepo();
    const id = startRequest(root, "Nothing", undefined, new Date("2026-11-16T10:00:00Z"));
    expect(() => commitContract(root, id)).toThrow(/nothing accepted/);
    expect(() => commitContract(root, "req-missing")).toThrow(/unknown request/);
    const plain = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-nogit-"));
    expect(isGitRepo(root)).toBe(true);
    expect(isGitRepo(plain)).toBe(false);
  });

  it("keeps the request file as it was when the commit fails", () => {
    const root = gitRepo();
    const id = startRequest(root, "Async add", undefined, new Date("2026-11-16T10:00:00Z"));
    editPure(root, "export function add(a: number, b: number): number {", "export async function add(a: number, b: number): Promise<number> {");
    actOnDiffs(root, "accept", readGraph(root).drift.staged.filter((d) => d.request === id).map((d) => d.id));
    const file = path.join(root, ".topology/intent/req-20261116-async-add.request.md");
    const before = fs.readFileSync(file, "utf8");
    fs.writeFileSync(path.join(root, ".git/index.lock"), "");
    expect(() => commitContract(root, id)).toThrow();
    expect(fs.readFileSync(file, "utf8")).toBe(before);
  });
});

describe("POST /api/requests/commit", () => {
  it("commits a request's contract, and answers 409 when there is nothing to commit", async () => {
    const root = gitRepo();
    const id = startRequest(root, "Async add", undefined, new Date("2026-11-16T10:00:00Z"));
    editPure(root, "export function add(a: number, b: number): number {", "export async function add(a: number, b: number): Promise<number> {");
    actOnDiffs(root, "accept", readGraph(root).drift.staged.filter((d) => d.request === id).map((d) => d.id));
    const uiDir = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-ui-"));
    const server = createServer({ root, uiDir, port: 0 });
    const url = `http://127.0.0.1:${await listen(server, 4975)}`;
    try {
      const post = (body: unknown) =>
        fetch(`${url}/api/requests/commit`, { method: "POST", headers: { "content-type": "application/json", origin: url }, body: JSON.stringify(body) });
      expect((await (await fetch(`${url}/api/graph`)).json()).git).toBe(true);
      const ok = await post({ id });
      expect(ok.status).toBe(200);
      const body = (await ok.json()) as { hash: string; files: Array<string> };
      expect(git(root, "log", "-1", "--format=%H")).toBe(body.hash);
      expect((await post({ id })).status).toBe(409);
      expect((await post({})).status).toBe(400);
    } finally {
      server.close();
    }
  });
});

describe("a request committed by hand", () => {
  it("has nothing uncommitted once git has its file, though it has no committed_at", () => {
    const root = gitRepo();
    const id = startRequest(root, "Stamp add");
    editPure(root, "return a + b;", "return a + b + Date.now() * 0;");
    actOnDiffs(root, "accept", readGraph(root).drift.staged.map((d) => d.id));
    const ticket = addIntent(root, { kind: "ticket", title: "Later" }, id);
    actOnIntent(root, "accept", [ticket]);
    const before = uncommitted(readGraph(root).intent, id);
    expect(before.diffs.length).toBeGreaterThan(0);
    expect(before.nodes.map((n) => n.id)).toEqual([ticket]);

    git(root, "add", "-A");
    git(root, "commit", "-qm", "by hand");
    const g = readGraph(root);
    expect(g.intent.find((n) => n.id === id)!.committedAt).toBeUndefined();
    expect(uncommitted(g.intent, id)).toEqual({ diffs: [], nodes: [] });
    expect(commitReady(g.intent, g.drift.staged, id)).toBe(false);
  });
});
