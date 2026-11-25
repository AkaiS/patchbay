import { execFileSync } from "node:child_process";
import { parse as parseToml } from "smol-toml";
import type { ContractDoc, NewCall } from "./server/api.ts";
import { TOPOLOGY_DIR } from "./topology/write.ts";
import type { FunctionContract } from "./types.ts";

// New calls (SPEC §4.4): call pairs the code has that the committed contract files do not.

/** The part of a contract new calls are worked out from. */
export interface CallSource {
  source: string;
  derived: { functions: Array<Pick<FunctionContract, "name" | "calls"> & { side_effects?: Array<string> }> };
}

type CallPair = Pick<NewCall, "from" | "to">;
const pairKey = (c: CallPair) => `${c.from}->${c.to}`;

/** A parsed TOML value's own fields, or none when it is not a table. */
const table = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v)) : {});
const strings = (v: unknown): Array<string> => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Every (caller, callee) function pair of one contract whose callee is in another file. */
export function callPairs(c: CallSource): Array<CallPair> {
  const out: Array<CallPair> = [];
  for (const fn of c.derived.functions) {
    for (const to of fn.calls) {
      if (to.slice(0, to.lastIndexOf("#")) === c.source) { continue; }
      out.push({ from: `${c.source}#${fn.name}`, to });
    }
  }
  return out;
}

/**
 * Call pairs in `current` that the committed copies do not have. `committed` holds an entry
 * only for contract files that differ from `HEAD`, keyed by `contract_file`: the `HEAD`
 * copy, or null when the file is not in `HEAD` (every pair of it is new). A contract file
 * with no entry is unchanged, so none of its pairs are new. Each new call carries its
 * callee's `side_effects` from `current` (SPEC §4.4, effects on new calls).
 */
export function newCalls(current: Array<CallSource & { contract_file: string }>, committed: Map<string, CallSource | null>): Array<NewCall> {
  const effectsOf = new Map<string, Array<string>>(current.flatMap((c) => c.derived.functions.map((fn) => [`${c.source}#${fn.name}`, fn.side_effects ?? []] as const)));
  const out: Array<NewCall> = [];
  for (const c of current) {
    if (!committed.has(c.contract_file)) { continue; }
    const base = committed.get(c.contract_file);
    const old = new Set(base ? callPairs(base).map(pairKey) : []);
    const seen = new Set<string>();
    for (const p of callPairs(c)) {
      const k = pairKey(p);
      if (old.has(k) || seen.has(k)) { continue; }
      seen.add(k);
      out.push({ ...p, effects: [...(effectsOf.get(p.to) ?? [])] });
    }
  }
  return out;
}

const git = (root: string, args: Array<string>) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });

/** `HEAD` copies parsed so far, by `<HEAD sha>:<path>`; a committed file never changes. */
const headCache = new Map<string, CallSource | null>();

/**
 * The `HEAD` copy of every contract file that differs from `HEAD` (see `newCalls`). Empty
 * outside a git repo, or when git fails, so nothing counts as new.
 */
export function committedContracts(root: string): Map<string, CallSource | null> {
  const out = new Map<string, CallSource | null>();
  const dir = `${TOPOLOGY_DIR}/contracts`;
  let head: string | null;
  try {
    git(root, ["rev-parse", "--is-inside-work-tree"]);
  } catch {
    return out;
  }
  try {
    head = git(root, ["rev-parse", "--verify", "-q", "HEAD"]).trim();
  } catch {
    head = null; // No commit yet: every contract file is new.
  }
  try {
    const changed = head ? git(root, ["diff", "--name-only", "--relative", "HEAD", "--", dir]) : "";
    const untracked = git(root, ["ls-files", "--others", "--exclude-standard", "--", dir]);
    const tracked = head ? "" : git(root, ["ls-files", "--", dir]);
    for (const file of `${changed}\n${untracked}\n${tracked}`.split("\n").filter(Boolean)) {
      if (!head) {
        out.set(file, null);
        continue;
      }
      const key = `${head}:./${file}`;
      let cached = headCache.get(key);
      if (cached === undefined) {
        cached = readAt(root, key);
        headCache.set(key, cached);
      }
      out.set(file, cached);
    }
  } catch {
    return new Map();
  }
  return out;
}

function readAt(root: string, spec: string): CallSource | null {
  let text: string;
  try {
    text = git(root, ["show", spec]);
  } catch {
    return null; // Not in HEAD.
  }
  const doc = parseToml(text);
  if (typeof doc.source !== "string" || !doc.derived) { return null; }
  const fns = table(doc.derived).functions;
  const functions = Array.isArray(fns)
    ? fns.flatMap((f) => {
        const fn = table(f);
        return typeof fn.name === "string" ? [{ name: fn.name, calls: strings(fn.calls) }] : [];
      })
    : [];
  return { source: doc.source, derived: { functions } };
}

/** New calls for the contracts `GET /api/graph` returns. */
export function readNewCalls(root: string, contracts: Array<ContractDoc>): Array<NewCall> {
  const committed = committedContracts(root);
  return committed.size === 0 ? [] : newCalls(contracts, committed);
}
