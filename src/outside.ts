import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { changedNodes } from "./builds.ts";
import type { Builds } from "./builds.ts";
import { activeRequest, requestExists, setActiveRequest, setRequestMeta, setRequestStatus } from "./intent.ts";
import type { Build, BuildCheck } from "./server/api.ts";
import { TOPOLOGY_DIR } from "./topology/write.ts";
import { SKIP_SEGMENTS } from "./watcher.ts";

/** `.topology/.streams/request-edits.json`: `{ "<request id>": [paths] }`, the outside edits of SPEC §3.2.1. */
export const editsFile = (root: string) => path.join(root, TOPOLOGY_DIR, ".streams", "request-edits.json");

/** `.topology/.streams/server.json`: the running server's port, so `patchbay request done` can ask it. */
export const serverFile = (root: string) => path.join(root, TOPOLOGY_DIR, ".streams", "server.json");

const git = (root: string, args: Array<string>) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

function tracked(root: string, rel: string): boolean {
  try {
    return git(root, ["ls-files", "--", rel]).trim() !== "";
  } catch {
    return false;
  }
}

export function readEdits(root: string): Record<string, Array<string>> {
  try {
    const all = JSON.parse(fs.readFileSync(editsFile(root), "utf8")) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(all).filter((e): e is [string, Array<string>] => Array.isArray(e[1])));
  } catch {
    return {};
  }
}

function writeEdits(root: string, all: Record<string, Array<string>>) {
  fs.mkdirSync(path.dirname(editsFile(root)), { recursive: true });
  fs.writeFileSync(editsFile(root), JSON.stringify(all, null, 2) + "\n");
}

/**
 * Record that `rel` (repo-relative, `/`-separated) changed under the active request. Skips
 * `.topology/`, `node_modules/` and the other skipped folders, and folders themselves.
 * Returns true when the path was new for the request.
 */
export function recordEdit(root: string, rel: string): boolean {
  const parts = rel.split("/");
  if (!rel || parts.some((p) => SKIP_SEGMENTS.has(p) || p === TOPOLOGY_DIR)) { return false; }
  const id = activeRequest(root);
  if (!id) { return false; }
  const all = readEdits(root);
  const list = all[id] ?? [];
  let exists = true;
  try {
    if (fs.statSync(path.join(root, rel)).isDirectory()) { return false; }
  } catch {
    exists = false;
  }
  // Deleting a tracked file is an edit; a deleted file git never had (an editor's temp file) is dropped.
  if (!exists && !tracked(root, rel)) {
    if (list.includes(rel)) { writeEdits(root, { ...all, [id]: list.filter((p) => p !== rel) }); }
    return false;
  }
  if (list.includes(rel)) { return false; }
  all[id] = [...list, rel].sort();
  writeEdits(root, all);
  return true;
}

function clearEdits(root: string, id: string) {
  const all = readEdits(root);
  if (!(id in all)) { return; }
  delete all[id];
  writeEdits(root, all);
}


/** The recorded edits of a request that still differ from `HEAD`, ignored files left out. Sorted. */
export function outsideEdited(root: string, id: string): Array<string> {
  const recorded = readEdits(root)[id] ?? [];
  if (recorded.length === 0) { return []; }
  let out: string;
  let prefix: string;
  try {
    prefix = git(root, ["rev-parse", "--show-prefix"]).trim();
    out = git(root, ["status", "--porcelain", "-z", "--untracked-files=all", "--", ...recorded]);
  } catch {
    return [];
  }
  const changed = new Set<string>();
  const entries = out.split("\0");
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.length < 4) { continue; }
    // A rename or copy is followed by its old path.
    if (e[0] === "R" || e[0] === "C") { i++; }
    const p = e.slice(3);
    if (p.startsWith(prefix)) { changed.add(p.slice(prefix.length)); }
  }
  return recorded.filter((r) => changed.has(r));
}

export type DoneResult = { state: "done" } | { state: "built"; build: Build } | { state: "failed"; checks: Array<BuildCheck> };

/**
 * `patchbay request done` (SPEC §3.2.1, outside edits). A request with outside edits and no
 * `done` Build is checked as in §7.5; when the checks pass it gets a `done` Build with
 * `source: "outside"`, so Commit code works, and stays open. Otherwise it is marked done.
 */
export async function finishRequest(root: string, id: string, builds: Builds): Promise<DoneResult> {
  if (!requestExists(root, id)) { throw new Error(`unknown request ${id}`); }
  const built = builds.list().some((b) => b.request === id && b.state === "done");
  const edited = built ? [] : outsideEdited(root, id);
  if (edited.length === 0) {
    setRequestStatus(root, id, "done");
    clearEdits(root, id);
    return { state: "done" };
  }
  const checks = await builds.checks(changedNodes([], edited));
  if (checks.some((c) => !c.ok)) { return { state: "failed", checks }; }
  const build = builds.record({ request: id, source: "outside", edited, checks, attempts: 1, messages: [] });
  setRequestMeta(root, id, { built_at: new Date().toISOString() });
  if (activeRequest(root) === id) { setActiveRequest(root, null); }
  clearEdits(root, id);
  return { state: "built", build };
}

/** The running server's port from `server.json`, or undefined when no server for this repo is alive. */
export function runningServerPort(root: string): number | undefined {
  try {
    const { port, pid } = JSON.parse(fs.readFileSync(serverFile(root), "utf8")) as { port?: unknown; pid?: unknown };
    if (typeof port !== "number" || typeof pid !== "number") { return undefined; }
    process.kill(pid, 0);
    return port;
  } catch {
    return undefined;
  }
}

export function writeServerFile(root: string, port: number) {
  fs.mkdirSync(path.dirname(serverFile(root)), { recursive: true });
  fs.writeFileSync(serverFile(root), JSON.stringify({ port, pid: process.pid }) + "\n");
}
