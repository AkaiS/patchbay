import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Builds } from "../src/builds.ts";
import type { BuildCheck } from "../src/builds.ts";
import { extract } from "../src/extract/index.ts";
import { activeRequest, readIntent, startRequest } from "../src/intent.ts";
import { finishRequest, outsideEdited, readEdits, recordEdit } from "../src/outside.ts";
import { createServer, listen } from "../src/server/server.ts";
import { writeTopology } from "../src/topology/write.ts";

const FIXTURE = path.join(import.meta.dirname, "fixtures/basic");
const git = (root: string, ...args: Array<string>) => execFileSync("git", args, { cwd: root, encoding: "utf8" });

/** The basic fixture as a git repo with one commit. */
function freshRepo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-outside-"));
  fs.cpSync(FIXTURE, root, { recursive: true });
  writeTopology(extract(root), { seed: true });
  git(root, "init", "-q");
  git(root, "-c", "user.name=t", "-c", "user.email=t@example.com", "add", "-A");
  git(root, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "init");
  git(root, "config", "user.name", "t");
  git(root, "config", "user.email", "t@example.com");
  return root;
}

const pass = async (): Promise<Array<BuildCheck>> => [{ name: "typecheck", ok: true, output: "OK" }];
const fail = async (): Promise<Array<BuildCheck>> => [{ name: "typecheck", ok: false, output: "src/store.ts(1,1): error" }];
const status = (root: string, id: string) => readIntent(root).nodes.find((n) => n.id === id)!;

describe("Outside edits (SPEC §3.2.1)", () => {
  it("recordEdit records files changed under the active request, and skips the rest", () => {
    const root = freshRepo();
    expect(recordEdit(root, "src/store.ts")).toBe(false);
    const id = startRequest(root, "Change the store", "");
    expect(recordEdit(root, "src/store.ts")).toBe(true);
    expect(recordEdit(root, "src/store.ts")).toBe(false);
    fs.writeFileSync(path.join(root, "styles.css"), "a {}\n");
    expect(recordEdit(root, "styles.css")).toBe(true);
    expect(recordEdit(root, ".topology/graph.json")).toBe(false);
    expect(recordEdit(root, "node_modules/x/index.js")).toBe(false);
    expect(recordEdit(root, "src")).toBe(false);
    // An editor's temp file comes and goes; a deleted tracked file stays an edit.
    fs.writeFileSync(path.join(root, "src/store.ts.tmp"), "x");
    expect(recordEdit(root, "src/store.ts.tmp")).toBe(true);
    fs.rmSync(path.join(root, "src/store.ts.tmp"));
    expect(recordEdit(root, "src/store.ts.tmp")).toBe(false);
    fs.rmSync(path.join(root, "src/pure.ts"));
    expect(recordEdit(root, "src/pure.ts")).toBe(true);
    expect(readEdits(root)).toEqual({ [id]: ["src/pure.ts", "src/store.ts", "styles.css"] });
  });

  it("outsideEdited keeps the recorded files that still differ from HEAD", () => {
    const root = freshRepo();
    const id = startRequest(root, "Change the store", "");
    const store = path.join(root, "src/store.ts");
    const before = fs.readFileSync(store, "utf8");
    fs.appendFileSync(store, "\n// changed\n");
    fs.writeFileSync(path.join(root, "notes.md"), "new\n");
    fs.appendFileSync(path.join(root, "src/pure.ts"), "\n// not recorded\n");
    for (const f of ["src/store.ts", "notes.md", "src/util.ts"]) { recordEdit(root, f); }
    expect(outsideEdited(root, id)).toEqual(["notes.md", "src/store.ts"]);
    fs.writeFileSync(store, before);
    expect(outsideEdited(root, id)).toEqual(["notes.md"]);
  });

  it("request done checks outside edits: a failure records nothing, a pass records an outside Build", async () => {
    const root = freshRepo();
    const id = startRequest(root, "Change the store", "");
    fs.appendFileSync(path.join(root, "src/store.ts"), "\n// changed\n");
    recordEdit(root, "src/store.ts");

    expect(await finishRequest(root, id, new Builds(root, { check: fail }))).toMatchObject({ state: "failed" });
    expect(activeRequest(root)).toBe(id);
    expect(new Builds(root).list()).toEqual([]);

    const done = await finishRequest(root, id, new Builds(root, { check: pass }));
    expect(done).toMatchObject({ state: "built", build: { request: id, source: "outside", state: "done", edited: ["src/store.ts"] } });
    expect(activeRequest(root)).toBeNull();
    expect(status(root, id).status).toBe("open");
    expect(readEdits(root)[id]).toBeUndefined();
  });

  it("request done without outside edits marks the request done", async () => {
    const root = freshRepo();
    const id = startRequest(root, "Only contracts", "");
    expect(await finishRequest(root, id, new Builds(root, { check: fail }))).toEqual({ state: "done" });
    expect(status(root, id).status).toBe("done");
  });

  it("POST /api/requests/done, then Commit code with a subset of the files", async () => {
    const root = freshRepo();
    const id = startRequest(root, "Change the store", "");
    for (const f of ["src/store.ts", "src/pure.ts"]) {
      fs.appendFileSync(path.join(root, f), "\n// changed\n");
      recordEdit(root, f);
    }
    const builds = new Builds(root, { check: pass });
    const server = createServer({ root, uiDir: path.join(root, "no-ui"), port: 0, builds });
    const port = await listen(server, 5080);
    const post = (url: string, body: unknown) => fetch(`http://127.0.0.1:${port}${url}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    try {
      expect((await post("/api/requests/done", { id: "nope" })).status).toBe(404);
      const res = await post("/api/requests/done", { id });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ state: "built", build: { edited: ["src/pure.ts", "src/store.ts"] } });
      expect((await post("/api/requests/commit-code", { id, files: ["src/other.ts"] })).status).toBe(400);
      const commit = await post("/api/requests/commit-code", { id, files: ["src/store.ts"] });
      expect(commit.status).toBe(200);
      expect(git(root, "show", "--name-only", "--format=", "HEAD").split("\n")).toContain("src/store.ts");
      expect(git(root, "status", "--porcelain", "--", "src")).toBe(" M src/pure.ts\n");
      expect(status(root, id).status).toBe("done");
    } finally {
      server.close();
    }
  });

  it("POST /api/requests/done answers 422 with the failing checks", async () => {
    const root = freshRepo();
    const id = startRequest(root, "Change the store", "");
    fs.appendFileSync(path.join(root, "src/store.ts"), "\n// changed\n");
    recordEdit(root, "src/store.ts");
    const server = createServer({ root, uiDir: path.join(root, "no-ui"), port: 0, builds: new Builds(root, { check: fail }) });
    const port = await listen(server, 5070);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/requests/done`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });
      expect(res.status).toBe(422);
      expect(await res.json()).toMatchObject({ checks: [{ name: "typecheck", ok: false }] });
    } finally {
      server.close();
    }
  });
});
