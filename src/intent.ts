import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import type { StagedDiff } from "./drift.ts";
import type { AcceptedDiff, IntentNode, IntentKind } from "./server/api.ts";
import { TOPOLOGY_DIR } from "./topology/write.ts";

/**
 * Intent Nodes (SPEC §3.2): `.topology/intent/<id>.<kind>.md`, YAML frontmatter plus a
 * Markdown body. A request (§3.2.1) is the smallest one: something the user asked for,
 * in their words. While a request is active, every staged diff first seen is linked to
 * it, so the Staged list can group diffs by the request that caused them.
 */

export const INTENT_KINDS: ReadonlyArray<IntentKind> = ["request", "adr", "prd", "ticket", "issue", "invariant"];

const isIntentKind = (v: string): v is IntentKind => INTENT_KINDS.some((k) => k === v);

const intentDir = (root: string) => path.join(root, TOPOLOGY_DIR, "intent");
const streamsFile = (root: string, name: string) => path.join(root, TOPOLOGY_DIR, ".streams", name);

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

const strings = (v: unknown): Array<string> => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
// oxlint-disable-next-line @nkzw/no-instanceof -- smol-toml parses TOML datetimes into Date objects.
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : v instanceof Date ? v.toISOString() : undefined);

/** The frontmatter match of an Intent Node file that `readIntent` already parsed. */
function readFrontmatter(file: string): RegExpMatchArray {
  const m = fs.readFileSync(file, "utf8").match(FRONTMATTER);
  if (!m) { throw new Error(`expected YAML frontmatter in ${file}`); }
  return m;
}

/** Parse one Intent Node file. `name` is its file name, which gives the id and kind when the frontmatter does not. */
export function parseIntent(name: string, text: string): IntentNode {
  const m = text.match(FRONTMATTER);
  if (!m) { throw new Error("no YAML frontmatter (--- ... ---)"); }
  const meta = (parseYaml(m[1]) ?? {}) as Record<string, unknown>;
  const fromName = name.match(/^(.+)\.([a-z]+)\.md$/);
  const kind = str(meta.kind) ?? fromName?.[2];
  if (kind === undefined || !isIntentKind(kind)) { throw new Error(`unknown kind "${kind}" (expected ${INTENT_KINDS.join(", ")})`); }
  const id = str(meta.id) ?? fromName?.[1];
  if (!id) { throw new Error("no id"); }
  const invariants = Array.isArray(meta.invariants)
    ? (meta.invariants as Array<Record<string, unknown>>).flatMap((inv) =>
        inv && typeof inv.id === "string" ? [{ id: inv.id, rule: str(inv.rule) ?? "", enforced_by: strings(inv.enforced_by) }] : [],
      )
    : [];
  // An invariant node states its own rule and tests at the top level.
  if (kind === "invariant" && (meta.rule !== undefined || meta.enforced_by !== undefined)) {
    invariants.unshift({ id, rule: str(meta.rule) ?? "", enforced_by: strings(meta.enforced_by) });
  }
  return {
    id,
    kind,
    title: str(meta.title) ?? id,
    file: `${TOPOLOGY_DIR}/intent/${name}`,
    body: m[2].trim(),
    purpose: str(meta.purpose),
    chosen: str(meta.chosen),
    rejected: strings(meta.rejected),
    invariants,
    drop_dead: str(meta.drop_dead),
    parent: str(meta.parent),
    source: str(meta.source),
    section: meta.section === undefined ? undefined : String(meta.section),
    staged: meta.staged === true ? true : undefined,
    request: str(meta.request),
    accepted: str(meta.accepted),
    status: meta.status === "done" ? "done" : kind === "request" || kind === "issue" ? "open" : undefined,
    created: str(meta.created),
    committedAt: str(meta.committed_at),
    builtAt: str(meta.built_at),
    ...(Array.isArray(meta.accepted_diffs) ? { acceptedDiffs: (meta.accepted_diffs as Array<Record<string, unknown>>).flatMap(acceptedDiff) } : {}),
  };
}

function acceptedDiff(v: Record<string, unknown>): Array<AcceptedDiff> {
  if (!v || typeof v.node !== "string" || typeof v.field !== "string" || typeof v.value !== "string") { return []; }
  if (v.op !== "add" && v.op !== "remove") { return []; }
  return [
    {
      node: v.node,
      field: v.field,
      ...(typeof v.unit === "string" ? { unit: v.unit } : {}),
      op: v.op,
      value: v.value,
      at: str(v.at) ?? "",
      ...(v.source === "agent" || v.source === "extractor" ? { source: v.source } : {}),
      ...(typeof v.rationale === "string" ? { rationale: v.rationale } : {}),
    },
  ];
}

/**
 * Keep accepted diffs on the request they came from (`accepted_diffs` in its frontmatter),
 * so a request, and the ticket or PRD it is nested under, still lists them after Accept.
 * Diffs without a request, or whose request file is missing, are not recorded.
 */
export function recordAccepted(root: string, diffs: Array<StagedDiff>, now = new Date()): void {
  const { nodes } = readIntent(root);
  const at = now.toISOString();
  for (const req of new Set(diffs.flatMap((d) => (d.request ? [d.request] : [])))) {
    const node = nodes.find((n) => n.id === req && n.kind === "request");
    if (!node) { continue; }
    const file = path.join(root, node.file);
    const m = readFrontmatter(file);
    const meta = (parseYaml(m[1]) ?? {}) as Record<string, unknown>;
    const list = Array.isArray(meta.accepted_diffs) ? (meta.accepted_diffs as Array<unknown>) : [];
    for (const d of diffs.filter((x) => x.request === req)) {
      list.push({
        node: d.node,
        field: d.field,
        ...(d.unit !== undefined ? { unit: d.unit } : {}),
        op: d.op,
        value: d.value,
        at,
        source: d.source,
        ...(d.rationale ? { rationale: d.rationale } : {}),
      });
    }
    meta.accepted_diffs = list;
    fs.writeFileSync(file, `---\n${stringifyYaml(meta)}---\n${m[2]}`);
  }
}

/** Every Intent Node in the repo, plus files that could not be read. */
export function readIntent(root: string): { nodes: Array<IntentNode>; errors: Array<{ file: string; message: string }> } {
  const dir = intentDir(root);
  const nodes: Array<IntentNode> = [];
  const errors: Array<{ file: string; message: string }> = [];
  if (!fs.existsSync(dir)) { return { nodes, errors }; }
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith(".md")) { continue; }
    try {
      const node = parseIntent(name, fs.readFileSync(path.join(dir, name), "utf8"));
      if (node.source) { node.body = readSource(root, node.source); }
      nodes.push(node);
    } catch (error) {
      errors.push({ file: `${TOPOLOGY_DIR}/intent/${name}`, message: error instanceof Error ? error.message : String(error) });
    }
  }
  const ids = new Set(nodes.map((n) => n.id));
  for (const n of nodes) {
    if (n.parent && !ids.has(n.parent)) { errors.push({ file: n.file, message: `parent "${n.parent}" does not exist; shown at the top level` }); }
    else if (n.parent && cyclic(nodes, n)) { errors.push({ file: n.file, message: `parent "${n.parent}" leads back to ${n.id}; shown at the top level` }); }
  }
  return { nodes, errors };
}

/** True when following `parent` from `node` comes back to it. */
function cyclic(nodes: Array<IntentNode>, node: IntentNode): boolean {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const seen = new Set<string>([node.id]);
  for (let p = node.parent; p; p = byId.get(p)?.parent) {
    if (seen.has(p)) { return true; }
    seen.add(p);
  }
  return false;
}

/**
 * The parent each node is nested under in the Intent tab, or undefined for a top-level
 * node. A missing or cyclic parent puts the node at the top level.
 */
export function nestingParent(nodes: Array<IntentNode>, node: IntentNode): string | undefined {
  if (!node.parent || !nodes.some((n) => n.id === node.parent) || cyclic(nodes, node)) { return undefined; }
  return node.parent;
}

/** The text of a node's `source` doc. It must be a file inside the repo. */
function readSource(root: string, source: string): string {
  const file = path.resolve(root, source);
  if (path.relative(root, file).startsWith("..")) { throw new Error(`source "${source}" is outside the repo`); }
  if (!fs.existsSync(file)) { throw new Error(`source "${source}" does not exist`); }
  return fs.readFileSync(file, "utf8").trim();
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");

/**
 * Write a new request and make it the active one. `text` is what the user asked, in
 * their words; `title` is a short name for it. Returns the new request's id.
 */
export function startRequest(root: string, title: string, text = "", now = new Date(), parent?: string): string {
  const id = writeRequest(root, title, text, now, parent);
  setActiveRequest(root, id);
  return id;
}

/** Write an open request without making it active, e.g. for a Discussion's Resolve. Returns its id. */
export function writeRequest(root: string, title: string, text = "", now = new Date(), parent?: string): string {
  const base = `req-${now.toISOString().slice(0, 10).replaceAll('-', "")}-${slug(title) || "request"}`;
  return writeNode(root, base, "request", { title, status: "open", created: now.toISOString(), ...(parent ? { parent } : {}) }, text);
}

/**
 * Write an open issue (SPEC §3.2): a problem the user noticed, in their words, with no fix
 * chosen. Not staged, since the words are the user's. Returns its id.
 */
export function writeIssue(root: string, title: string, text = "", now = new Date(), parent?: string): string {
  if (parent && !readIntent(root).nodes.some((x) => x.id === parent)) { throw new Error(`unknown parent "${parent}"`); }
  return writeNode(root, `issue-${slug(title) || "issue"}`, "issue", { title, status: "open", created: now.toISOString(), ...(parent ? { parent } : {}) }, text);
}

/** Mark an issue open or done. False for an unknown issue. */
export function setIssueStatus(root: string, id: string, status: "open" | "done"): boolean {
  const file = path.join(intentDir(root), `${id}.issue.md`);
  if (!fs.existsSync(file)) { return false; }
  const m = fs.readFileSync(file, "utf8").match(FRONTMATTER);
  if (!m) { return false; }
  const meta = { ...((parseYaml(m[1]) ?? {}) as Record<string, unknown>), status };
  fs.writeFileSync(file, `---\n${stringifyYaml(meta)}---\n${m[2]}`);
  return true;
}

/** Append a paragraph to a request's body. Returns false for an unknown request. */
export function appendRequestBody(root: string, id: string, text: string): boolean {
  const file = requestFile(root, id);
  if (!file) { return false; }
  const m = fs.readFileSync(file, "utf8").match(FRONTMATTER);
  if (!m) { return false; }
  const body = m[2].trim();
  fs.writeFileSync(file, `---\n${m[1]}\n---\n${body ? `${body}\n\n` : ""}${text.trim()}\n`);
  return true;
}

/** Write `<id>.<kind>.md`, adding -2, -3... to `base` until the file name is free. Returns the id. */
function writeNode(root: string, base: string, kind: IntentKind, fields: Record<string, unknown>, body: string): string {
  const dir = intentDir(root);
  fs.mkdirSync(dir, { recursive: true });
  let id = base;
  for (let n = 2; fs.existsSync(path.join(dir, `${id}.${kind}.md`)); n++) { id = `${base}-${n}`; }
  const meta = { id, kind, ...fields };
  fs.writeFileSync(path.join(dir, `${id}.${kind}.md`), `---\n${stringifyYaml(meta)}---\n${body.trim() ? body.trim() + "\n" : ""}`);
  return id;
}

export interface NewIntent {
  kind: Exclude<IntentKind, "request">;
  title: string;
  parent?: string;
  section?: string;
  purpose?: string;
  body?: string;
}

/**
 * Write a proposed Intent Node (a ticket broken out of a PRD, say). It is staged: the
 * Staged list shows it under the active request until the user accepts or reverts it.
 * Throws on an unknown parent. Returns the new id.
 */
export function addIntent(root: string, n: NewIntent, request: string | null = activeRequest(root)): string {
  const { nodes } = readIntent(root);
  if (n.parent && !nodes.some((x) => x.id === n.parent)) { throw new Error(`unknown parent "${n.parent}"`); }
  const fields = {
    title: n.title,
    ...(n.parent ? { parent: n.parent } : {}),
    ...(n.section ? { section: n.section } : {}),
    ...(n.purpose ? { purpose: n.purpose } : {}),
    ...(n.kind === "issue" ? { status: "open", created: new Date().toISOString() } : {}),
    staged: true,
    ...(request ? { request } : {}),
  };
  return writeNode(root, `${n.kind}-${slug(n.title) || n.kind}`, n.kind, fields, n.body ?? "");
}

/**
 * Why an Intent Node cannot go back to staged, or undefined when it can. Only a node that
 * was staged and accepted in Patchbay (`accepted` or `request` is set) can, and only while nothing is built on it: no
 * node nested under it is accepted (a request is never staged, so any nested request
 * counts), and no Contract Node lists it in `intent`. `linked` holds the Intent Node ids
 * that Contract Nodes list.
 */
export function unacceptBlocker(nodes: Array<IntentNode>, id: string, linked: Set<string>): string | undefined {
  const node = nodes.find((n) => n.id === id);
  if (!node) { return "unknown Intent Node"; }
  if (node.staged) { return "already staged"; }
  if (!node.accepted && !node.request) { return "never staged: written by hand, not accepted in Patchbay"; }
  const built = nodes.filter((n) => n.parent === id && !n.staged);
  if (built.length > 0) { return `built on by ${built.map((n) => n.id).join(", ")}`; }
  if (linked.has(id)) { return "listed in a Contract Node's intent"; }
  return undefined;
}

/**
 * Undo accepting Intent Nodes: set `staged` again, so they are back in the Staged list
 * where Revert deletes them. Nodes with an `unacceptBlocker` are left as they are.
 */
export function unacceptIntent(root: string, ids: Array<string>, linked: Set<string>): { unaccepted: Array<string>; refused: Array<{ id: string; reason: string }> } {
  const { nodes } = readIntent(root);
  const unaccepted: Array<string> = [];
  const refused: Array<{ id: string; reason: string }> = [];
  for (const id of ids) {
    const reason = unacceptBlocker(nodes, id, linked);
    if (reason) {
      refused.push({ id, reason });
      continue;
    }
    const node = nodes.find((n) => n.id === id);
    if (!node) { throw new Error(`expected Intent Node ${id}: unacceptBlocker passed it`); }
    const file = path.join(root, node.file);
    const m = readFrontmatter(file);
    const meta: Record<string, unknown> = { ...((parseYaml(m[1]) ?? {}) as Record<string, unknown>), staged: true };
    delete meta.accepted;
    fs.writeFileSync(file, `---\n${stringifyYaml(meta)}---\n${m[2]}`);
    unaccepted.push(id);
  }
  return { unaccepted, refused };
}

/**
 * Accept `enforced_by` diffs: remove the missing tests from each invariant's list, in
 * `invariants[].enforced_by` or, for an invariant node, its top-level `enforced_by`.
 * Returns the Intent Node ids written.
 */
export function acceptEnforcedBy(root: string, diffs: Array<StagedDiff>): Array<string> {
  const { nodes } = readIntent(root);
  const written: Array<string> = [];
  for (const id of new Set(diffs.map((d) => d.node))) {
    const node = nodes.find((n) => n.id === id);
    if (!node) { continue; }
    const drop = (inv: string, tests: unknown) =>
      strings(tests).filter((t) => !diffs.some((d) => d.node === id && d.unit === inv && d.value === t));
    const file = path.join(root, node.file);
    const m = readFrontmatter(file);
    const meta = (parseYaml(m[1]) ?? {}) as Record<string, unknown>;
    if (Array.isArray(meta.invariants)) {
      for (const inv of meta.invariants as Array<Record<string, unknown>>) { if (inv && typeof inv.id === "string") { inv.enforced_by = drop(inv.id, inv.enforced_by); } }
    }
    if (node.kind === "invariant" && meta.enforced_by !== undefined) { meta.enforced_by = drop(node.id, meta.enforced_by); }
    fs.writeFileSync(file, `---\n${stringifyYaml(meta)}---\n${m[2]}`);
    written.push(id);
  }
  return written.sort();
}

/** The file of a staged Intent Node, or undefined. */
function stagedFile(root: string, id: string): string | undefined {
  const node = readIntent(root).nodes.find((n) => n.id === id && n.staged);
  return node && path.join(root, node.file);
}

/**
 * Accept (clear `staged`) or revert (delete the file) staged Intent Nodes. Accepting a
 * node also accepts its staged parents; reverting one also reverts the staged nodes
 * nested under it, so no node is left without its parent.
 * Returns the ids acted on; ids that are not staged are skipped.
 */
export function actOnIntent(root: string, action: "accept" | "revert", ids: Array<string>): Array<string> {
  const { nodes } = readIntent(root);
  const targets = new Set(ids.filter((id) => stagedFile(root, id)));
  if (action === "accept") {
    // Accepting a node accepts its staged parents too, so no accepted node hangs off a staged one.
    const byId = new Map(nodes.map((n) => [n.id, n]));
    // The ids asked for, copied: the loop adds parents to `targets`.
    const asked = [...targets];
    for (const id of asked) { for (let p = byId.get(id)?.parent; p && byId.get(p)?.staged && !targets.has(p); p = byId.get(p)?.parent) { targets.add(p); } }
  }
  if (action === "revert") {
    for (let grew = true; grew; ) {
      grew = false;
      for (const n of nodes) {
        if (n.staged && n.parent && targets.has(n.parent) && !targets.has(n.id)) {
          targets.add(n.id);
          grew = true;
        }
      }
    }
  }
  for (const id of targets) {
    const file = stagedFile(root, id);
    if (!file) { throw new Error(`expected Intent Node ${id} to be staged`); }
    if (action === "revert") {
      fs.rmSync(file);
      continue;
    }
    const m = readFrontmatter(file);
    const meta = (parseYaml(m[1]) ?? {}) as Record<string, unknown>;
    delete meta.staged;
    meta.accepted = new Date().toISOString();
    fs.writeFileSync(file, `---\n${stringifyYaml(meta)}---\n${m[2]}`);
  }
  return [...targets].sort();
}

/** Whether a request with this id exists. */
export const requestExists = (root: string, id: string): boolean => requestFile(root, id) !== undefined;

function requestFile(root: string, id: string): string | undefined {
  const file = path.join(intentDir(root), `${id}.request.md`);
  return fs.existsSync(file) ? file : undefined;
}

/** Mark a request open or done. Marking the active request done also stops it. Returns false for an unknown id. */
export function setRequestStatus(root: string, id: string, status: "open" | "done"): boolean {
  const file = requestFile(root, id);
  if (!file) { return false; }
  const m = fs.readFileSync(file, "utf8").match(FRONTMATTER);
  if (!m) { return false; }
  const meta = { ...((parseYaml(m[1]) ?? {}) as Record<string, unknown>), status };
  fs.writeFileSync(file, `---\n${stringifyYaml(meta)}---\n${m[2]}`);
  if (status === "done" && activeRequest(root) === id) { setActiveRequest(root, null); }
  return true;
}

/** Merge fields into a request's frontmatter, e.g. `committed_at` (SPEC §7.5). False for an unknown request. */
export function setRequestMeta(root: string, id: string, fields: Record<string, unknown>): boolean {
  const file = requestFile(root, id);
  if (!file) { return false; }
  const m = fs.readFileSync(file, "utf8").match(FRONTMATTER);
  if (!m) { return false; }
  const meta = { ...((parseYaml(m[1]) ?? {}) as Record<string, unknown>), ...fields };
  fs.writeFileSync(file, `---\n${stringifyYaml(meta)}---\n${m[2]}`);
  return true;
}

/** The active request's id, or null. Kept in `.streams/` because it is one person's working state. */
export function activeRequest(root: string): string | null {
  try {
    const { id } = JSON.parse(fs.readFileSync(streamsFile(root, "active-request.json"), "utf8")) as { id?: unknown };
    return typeof id === "string" && requestFile(root, id) ? id : null;
  } catch {
    return null;
  }
}

/** Set (or with null, clear) the active request. Returns false for an unknown id. */
export function setActiveRequest(root: string, id: string | null): boolean {
  if (id !== null && !requestFile(root, id)) { return false; }
  const file = streamsFile(root, "active-request.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ id }, null, 2) + "\n");
  return true;
}

/**
 * Link extractor diffs to another request (or to none), e.g. diffs first seen while no
 * request was active. Only ids already in `.streams/diff-origins.json` change, so an
 * id that is not a current diff is ignored. Returns the ids changed.
 */
export function relinkOrigins(root: string, ids: Set<string>, request: string | null): Array<string> {
  const file = streamsFile(root, "diff-origins.json");
  let origins: Record<string, string | null>;
  try {
    origins = (JSON.parse(fs.readFileSync(file, "utf8")) as { origins?: Record<string, string | null> }).origins ?? {};
  } catch {
    return [];
  }
  const changed = Object.keys(origins).filter((id) => ids.has(id) && origins[id] !== request);
  if (changed.length > 0) {
    for (const id of changed) { origins[id] = request; }
    fs.writeFileSync(file, JSON.stringify({ origins }, null, 2) + "\n");
  }
  return changed;
}

/**
 * Link diffs to requests. `ids` are the drift diff ids that exist now. A diff seen for
 * the first time is linked to the active request, or to null when none is active, so a
 * request started later does not claim it. Ids no longer present are forgotten: if the
 * same drift comes back, it is linked to whatever is active then. Stored in
 * `.streams/diff-origins.json`. Returns diff id -> request id (or null).
 */
export function recordOrigins(root: string, ids: Array<string>): Map<string, string | null> {
  const file = streamsFile(root, "diff-origins.json");
  let stored: Record<string, string | null> = {};
  try {
    stored = (JSON.parse(fs.readFileSync(file, "utf8")) as { origins?: Record<string, string | null> }).origins ?? {};
  } catch {
    /* none yet */
  }
  const active = activeRequest(root);
  const next = new Map<string, string | null>();
  for (const id of ids) { next.set(id, id in stored ? stored[id] : active); }
  const changed = next.size !== Object.keys(stored).length || [...next].some(([id, r]) => stored[id] !== r);
  if (changed) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const origins = Object.fromEntries([...next].sort(([a], [b]) => a.localeCompare(b)));
    fs.writeFileSync(file, JSON.stringify({ origins }, null, 2) + "\n");
  }
  return next;
}
