import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { uncommitted } from "./commit.ts";
import { readIntent, setCommittedAt } from "./intent.ts";
import { contractFile } from "./topology/write.ts";

/** Commit contract refused: `status` is the HTTP status the server answers with. */
export class CommitRefused extends Error {
  constructor(
    message: string,
    readonly status: 404 | 409,
  ) {
    super(message);
  }
}

const git = (root: string, args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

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
 * Commit contract (SPEC §7.5, step 1): commit exactly the contract files named by the
 * request's uncommitted accepted diffs, the Intent Nodes accepted under it, and the request
 * file, which first gets `committed_at`. Nothing else in the working tree is committed, even
 * files already in the git index. On failure the request file is put back as it was.
 */
export function commitContract(root: string, id: string, now = new Date()): { hash: string; files: string[] } {
  const { nodes } = readIntent(root);
  const req = nodes.find((n) => n.id === id && n.kind === "request");
  if (!req) throw new CommitRefused(`unknown request "${id}"`, 404);
  if (!isGitRepo(root)) throw new CommitRefused("not a git repository", 409);
  const u = uncommitted(nodes, id);
  if (u.diffs.length + u.nodes.length === 0) throw new CommitRefused("nothing accepted since the last commit", 409);

  const files = new Set<string>([req.file, ...u.nodes.map((n) => n.file)]);
  for (const node of new Set(u.diffs.map((d) => d.node))) {
    const contract = contractFile(root, node);
    const intent = nodes.find((n) => n.id === node);
    if (contract) files.add(path.relative(root, contract));
    else if (intent) files.add(intent.file);
  }
  const list = [...files].sort();

  const reqFile = path.join(root, req.file);
  const before = fs.readFileSync(reqFile, "utf8");
  setCommittedAt(root, id, now);
  try {
    git(root, ["add", "--", ...list]);
    git(root, ["commit", "-q", "--only", "-m", `Contract: ${req.title}`, "--", ...list]);
    return { hash: git(root, ["rev-parse", "HEAD"]), files: list };
  } catch (err) {
    fs.writeFileSync(reqFile, before);
    try {
      git(root, ["reset", "-q", "--", ...list]);
    } catch {
      // The index may be locked; leave it.
    }
    const stderr = (err as { stderr?: string }).stderr?.trim();
    throw new Error(`git commit failed${stderr ? `: ${stderr}` : ""}`);
  }
}
