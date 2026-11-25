import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { uncommitted } from "./commit.ts";
import { readIntent, setRequestMeta } from "./intent.ts";
import type { IntentNode } from "./server/api.ts";
import { contractFile, contractId, TOPOLOGY_DIR } from "./topology/write.ts";

/** Commit contract refused: `status` is the HTTP status the server answers with. */
export class CommitRefused extends Error {
  constructor(
    message: string,
    readonly status: 404 | 409,
  ) {
    super(message);
  }
}

const git = (root: string, args: Array<string>) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

const gitRepos = new Map<string, boolean>();

/** True when `root` is inside a git work tree. Cached per root: it is read on every graph request. */
export function isGitRepo(root: string): boolean {
  let known = gitRepos.get(root);
  if (known === undefined) {
    try {
      known = git(root, ["rev-parse", "--is-inside-work-tree"]) === "true";
    } catch {
      known = false;
    }
    gitRepos.set(root, known);
  }
  return known;
}

/**
 * Set `inGit` on each Intent Node in a git repo: true when its file has no change git has
 * not committed (SPEC §7.5). In a repo with no commit yet, every file is uncommitted.
 */
export function withGitState(root: string, nodes: Array<IntentNode>): Array<IntentNode> {
  if (!isGitRepo(root)) { return nodes; }
  const dir = `${TOPOLOGY_DIR}/intent`;
  let changed: Set<string>;
  try {
    const diff = git(root, ["diff", "--name-only", "--relative", "HEAD", "--", dir]);
    const untracked = git(root, ["ls-files", "--others", "--exclude-standard", "--", dir]);
    changed = new Set(`${diff}\n${untracked}`.split("\n").filter(Boolean));
  } catch {
    return nodes.map((n) => ({ ...n, inGit: false }));
  }
  return nodes.map((n) => ({ ...n, inGit: !changed.has(n.file) }));
}

/** The repo-relative contract file of a Contract Node, or an Intent Node's file, for `node`. */
function nodeFile(root: string, nodes: Array<IntentNode>, node: string): string | undefined {
  const contract = contractFile(root, node);
  if (contract) { return path.relative(root, contract); }
  return nodes.find((n) => n.id === node)?.file;
}

/**
 * Write `fields` into the request file, then commit exactly `files` (which include it) with
 * `git commit --only`, so nothing else in the working tree or the git index is committed.
 * On failure the request file is put back as it was.
 */
function commitFiles(root: string, req: IntentNode, files: Array<string>, message: string, fields: Record<string, unknown>): { hash: string; files: Array<string> } {
  const list = [...new Set(files)].sort();
  const reqFile = path.join(root, req.file);
  const before = fs.readFileSync(reqFile, "utf8");
  setRequestMeta(root, req.id, fields);
  try {
    git(root, ["add", "-A", "--", ...list]);
    git(root, ["commit", "-q", "--only", "-m", message, "--", ...list]);
    return { hash: git(root, ["rev-parse", "HEAD"]), files: list };
  } catch (error) {
    fs.writeFileSync(reqFile, before);
    try {
      git(root, ["reset", "-q", "--", ...list]);
    } catch {
      // The index may be locked; leave it.
    }
    const stderr = typeof error === "object" && error !== null && "stderr" in error && typeof error.stderr === "string" ? error.stderr.trim() : undefined;
    throw new Error(`git commit failed${stderr ? `: ${stderr}` : ""}`, { cause: error });
  }
}

function needRequest(root: string, id: string): { nodes: Array<IntentNode>; req: IntentNode } {
  const nodes = withGitState(root, readIntent(root).nodes);
  const req = nodes.find((n) => n.id === id && n.kind === "request");
  if (!req) { throw new CommitRefused(`unknown request "${id}"`, 404); }
  if (!isGitRepo(root)) { throw new CommitRefused("not a git repository", 409); }
  return { nodes, req };
}

/**
 * Commit contract (SPEC §7.5, step 1): commit exactly the contract files named by the
 * request's uncommitted accepted diffs, the Intent Nodes accepted under it, and the request
 * file, which first gets `committed_at`.
 */
export function commitContract(root: string, id: string, now = new Date()): { hash: string; files: Array<string> } {
  const { nodes, req } = needRequest(root, id);
  const u = uncommitted(nodes, id);
  if (u.diffs.length + u.nodes.length === 0) { throw new CommitRefused("nothing accepted since the last commit", 409); }
  const files = [req.file, ...u.nodes.map((n) => n.file), ...u.diffs.flatMap((d) => nodeFile(root, nodes, d.node) ?? [])];
  return commitFiles(root, req, files, `Contract: ${req.title}`, { committed_at: now.toISOString() });
}

/**
 * Commit code (SPEC §7.5, step 3): commit the files a Build edited, their contract files,
 * the contracts of drift accepted since the last commit, `graph.json` and the request file,
 * which is marked done. Files the agent edited and then deleted are committed as deleted.
 */
export function commitCode(root: string, id: string, edited: Array<string>, now = new Date()): { hash: string; files: Array<string> } {
  const { nodes, req } = needRequest(root, id);
  const tracked = (f: string) => fs.existsSync(path.join(root, f)) || git(root, ["ls-files", "--", f]) !== "";
  const code = edited.filter(tracked);
  if (code.length === 0) { throw new CommitRefused("the build changed no files", 409); }
  const contracts = code.flatMap((f) => {
    const file = contractFile(root, contractId(f));
    return file ? [path.relative(root, file)] : [];
  });
  const u = uncommitted(nodes, id);
  const graph = `${TOPOLOGY_DIR}/graph.json`;
  const files = [req.file, ...code, ...contracts, ...u.nodes.map((n) => n.file), ...u.diffs.flatMap((d) => nodeFile(root, nodes, d.node) ?? []), graph];
  return commitFiles(root, req, files, req.title, { committed_at: now.toISOString(), status: "done" });
}
