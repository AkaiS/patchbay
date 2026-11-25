import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { stageAgentDiff } from "../agent-diffs.ts";
import { addIntent, INTENT_KINDS, setActiveRequest, setRequestStatus, activeRequest, startRequest } from "../intent.ts";
import type { NewIntent } from "../intent.ts";
import type { ContractDoc, GraphPayload, IntentKind, IntentNode } from "../server/api.ts";
import { readGraph } from "../server/server.ts";
import { detectRunner, runTests } from "../test-results.ts";

/**
 * The Patchbay MCP tools (SPEC §7.2), independent of the MCP library that serves them:
 * `src/mcp/server.ts` serves them over stdio for Claude Code and in process for
 * Discussions. Each handler returns text for the agent and throws with a message the
 * agent can act on.
 */
export interface PatchbayTool {
  name: string;
  description: string;
  shape: z.ZodRawShape;
  /** False for tools that write: Discussions get them only at Resolve. */
  readOnly: boolean;
  handler(args: Record<string, unknown>): Promise<string>;
}

const isNewIntentKind = (v: unknown): v is NewIntent["kind"] => v !== "request" && INTENT_KINDS.some((k) => k === v);

const MAX_TEXT = 20_000;
const clip = (s: string) => (s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}\n… (${s.length - MAX_TEXT} more characters)` : s);
const json = (v: unknown) => clip(JSON.stringify(v, null, 2));

/** A Contract Node by id, source path, or `<source>#<function>`. */
function findContract(graph: GraphPayload, id: string): { contract: ContractDoc; fn?: string } | undefined {
  const [file, fn] = id.split("#");
  const contract = graph.contracts.find((c) => c.id === file || c.source === file);
  return contract ? { contract, fn } : undefined;
}

function contractView(c: ContractDoc, fn?: string) {
  const d = c.derived;
  if (fn) {
    const f = d.functions.find((x) => x.name === fn);
    if (!f) { throw new Error(`${c.source} has no function ${fn}`); }
    return { layer: "contract", id: `${c.source}#${fn}`, file: c.id, function: f, effects_declared: c.effects_declared[fn] ?? [], purpose: c.summaries?.[fn]?.text };
  }
  return {
    layer: "contract",
    id: c.id,
    source: c.source,
    contract_file: c.contract_file,
    title: c.title || undefined,
    purpose: c.summaries?.["(file)"]?.text,
    authored: { intent: c.intent, invariants: c.invariants, effects_declared: c.effects_declared, exports_declared: c.exports_declared, locked: c.locked === true },
    derived: {
      exports: d.exports.map((e) => e.name),
      functions: d.functions.map((f) => ({ name: f.name, exported: f.exported, side_effects: f.side_effects })),
      side_effects: d.side_effects,
      imports: d.imports,
      external_imports: d.external_imports,
      state_types: d.state_types.map((s) => s.name),
      tests: d.tests,
    },
  };
}

/** The requests at or under an Intent Node, following `parent` (SPEC §4.4 intent focus). */
function requestsUnder(nodes: Array<IntentNode>, id: string): Set<string> {
  const out = new Set<string>();
  const seen = new Set<string>();
  const walk = (at: string) => {
    if (seen.has(at)) { return; }
    seen.add(at);
    const n = nodes.find((x) => x.id === at);
    if (n?.kind === "request") { out.add(at); }
    for (const c of nodes) { if (c.parent === at) { walk(c.id); } }
  };
  walk(id);
  return out;
}

const diff = (state: "staged" | "reverted") => (d: GraphPayload["drift"]["staged"][number]) => ({
  state,
  node: d.node,
  field: d.field,
  op: d.op,
  value: d.value,
  ...(d.unit ? { unit: d.unit } : {}),
  source: d.source,
  request: d.request,
  ...(d.rationale ? { rationale: d.rationale } : {}),
  ...(d.cause ? { cause: d.cause.edge ? `${d.cause.edge.from} -> ${d.cause.edge.to} (${d.cause.site})` : d.cause.site } : {}),
});

function intentView(n: IntentNode, graph: GraphPayload) {
  const reqs = requestsUnder(graph.intent, n.id);
  const mine = (d: { request?: string | null }) => !!d.request && reqs.has(d.request);
  const diffs = [...graph.drift.staged.filter(mine).map(diff("staged")), ...graph.drift.broken.filter(mine).map(diff("reverted"))];
  return {
    layer: "intent",
    ...n,
    body: clip(n.body),
    nested: graph.intent.filter((x) => x.parent === n.id).map((x) => ({ id: x.id, kind: x.kind, title: x.title })),
    ...(diffs.length > 0 ? { diffs } : {}),
  };
}

/** `"10-40"` → lines 10..40 (1-based, inclusive). */
function lineRange(text: string, range?: string): string {
  if (!range) { return text; }
  const m = range.match(/^(\d+)(?:-(\d+))?$/);
  if (!m) { throw new Error('range must look like "10-40" or "10"'); }
  const lines = text.split("\n");
  const from = Math.max(1, Number(m[1]));
  const to = Math.min(lines.length, Number(m[2] ?? m[1]));
  return lines
    .slice(from - 1, to)
    .map((l, i) => `${from + i}\t${l}`)
    .join("\n");
}

/** Repo-relative path inside `root`, or throw. Secrets and dependencies are not served. */
function repoFile(root: string, rel: string): string {
  const abs = path.resolve(root, rel);
  const inside = path.relative(root, abs);
  if (inside.startsWith("..") || path.isAbsolute(inside)) { throw new Error("path is outside the repo"); }
  const parts = inside.split(path.sep);
  if (parts.some((p) => p === ".git" || p === "node_modules") || /^\.env/.test(parts.at(-1) ?? "")) {
    throw new Error("this path is not served (.git, node_modules, .env files)");
  }
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) { throw new Error(`no file ${rel}`); }
  return abs;
}

function run(cmd: string, args: Array<string>, cwd: string): Promise<{ code: number; out: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (b) => (out += b));
    child.stderr.on("data", (b) => (out += b));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, out }));
  });
}

const str = (v: unknown) => (typeof v === "string" ? v : undefined);

export interface ToolOptions {
  /**
   * The request that `stage_diff` and `add_intent` link to. Unset: the active request.
   * A Discussion's Resolve sets it to the Discussion's own request; a free-mode Discussion
   * passes a function that writes that request on first use (SPEC §7.3).
   */
  request?: string | (() => string);
  /** The kinds `add_intent` may write. Unset: every kind but request. "Resolve as issue" passes `["issue"]`. */
  intentKinds?: Array<Exclude<IntentKind, "request">>;
}

export function patchbayTools(root: string, opts: ToolOptions = {}): Array<PatchbayTool> {
  const linkTo = () => (typeof opts.request === "function" ? opts.request() : opts.request !== undefined ? opts.request : activeRequest(root));
  const graph = () => readGraph(root);
  return [
    {
      name: "read_node",
      description:
        "Read one node: a Contract Node by contract id, source path, or `<source>#<function>`; or an Intent Node (PRD, ADR, ticket, issue, invariant, request) by id. Returns its authored and derived fields as JSON; an Intent Node also lists the staged and reverted diffs of the requests under it.",
      shape: { id: z.string().describe("Contract id (src-cli), source path (src/cli.ts), `src/cli.ts#init`, or Intent Node id") },
      readOnly: true,
      async handler({ id }) {
        const g = graph();
        const n = g.intent.find((x) => x.id === id);
        if (n) { return json(intentView(n, g)); }
        const c = findContract(g, String(id));
        if (!c) { throw new Error(`no node "${id}"; use search_nodes to find ids`); }
        return json(contractView(c.contract, c.fn));
      },
    },
    {
      name: "search_nodes",
      description:
        "Find nodes whose id, path, title, purpose, function names or (for Intent Nodes) body contain the query, case-insensitive. Returns up to 30 matches with their ids.",
      shape: { query: z.string(), layer: z.enum(["contract", "intent"]).optional() },
      readOnly: true,
      async handler({ query, layer }) {
        const q = String(query).toLowerCase();
        const g = graph();
        const out: Array<{ id: string; layer: string; title: string; match: string }> = [];
        if (layer !== "intent") {
          for (const c of g.contracts) {
            const fns = c.derived.functions.filter((f) => f.name.toLowerCase().includes(q)).map((f) => f.name);
            const purpose = c.summaries?.["(file)"]?.text ?? "";
            const hit = [c.id, c.source, c.title].some((s) => s?.toLowerCase().includes(q))
              ? "path"
              : fns.length
                ? `functions: ${fns.join(", ")}`
                : purpose.toLowerCase().includes(q)
                  ? "purpose"
                  : undefined;
            if (hit) { out.push({ id: c.id, layer: "contract", title: c.source, match: hit }); }
          }
        }
        if (layer !== "contract") {
          for (const n of g.intent) {
            const hit = [n.id, n.title].some((s) => s.toLowerCase().includes(q))
              ? "title"
              : [n.purpose, n.body].some((s) => s?.toLowerCase().includes(q))
                ? "body"
                : undefined;
            if (hit) { out.push({ id: n.id, layer: "intent", title: `${n.kind}: ${n.title}`, match: hit }); }
          }
        }
        return out.length ? json(out.slice(0, 30)) : "No matches.";
      },
    },
    {
      name: "list_neighbors",
      description:
        "List a node's neighbors. Contract Nodes: `imports` (files it imports and files importing it) and `calls` (cross-file function calls), plus the Intent Nodes it lists (`constrains`). Intent Nodes: parent, nested nodes, and Contract Nodes that list them.",
      shape: { id: z.string(), edge_kind: z.enum(["imports", "calls", "constrains", "nesting"]).optional() },
      readOnly: true,
      async handler({ id, edge_kind }) {
        const g = graph();
        const n = g.intent.find((x) => x.id === id);
        const out: Array<{ kind: string; direction: string; id: string }> = [];
        const want = (k: string) => !edge_kind || edge_kind === k;
        if (n) {
          if (want("nesting") && n.parent) { out.push({ kind: "nesting", direction: "parent", id: n.parent }); }
          if (want("nesting")) { for (const x of g.intent.filter((x) => x.parent === n.id)) { out.push({ kind: "nesting", direction: "nested", id: x.id }); } }
          if (want("constrains")) {
            const invs = new Set(n.invariants.map((i) => i.id));
            for (const c of g.contracts) { if (c.intent.includes(n.id) || c.invariants.some((i) => invs.has(i))) { out.push({ kind: "constrains", direction: "contract", id: c.id }); } }
          }
          return out.length ? json(out) : "No neighbors.";
        }
        const c = findContract(g, String(id));
        if (!c) { throw new Error(`no node "${id}"`); }
        const cid = c.contract.id;
        for (const e of g.edges) {
          if (!want(e.kind)) { continue; }
          if (e.from === cid) { out.push({ kind: e.kind, direction: "out", id: e.to }); }
          if (e.to === cid) { out.push({ kind: e.kind, direction: "in", id: e.from }); }
        }
        if (want("constrains")) {
          for (const i of c.contract.intent) { out.push({ kind: "constrains", direction: "intent", id: i }); }
          for (const inv of c.contract.invariants) {
            const holder = g.intent.find((x) => x.invariants.some((i) => i.id === inv));
            out.push({ kind: "constrains", direction: "invariant", id: holder ? `${holder.id} (${inv})` : inv });
          }
        }
        const seen = new Set<string>();
        const unique = out.filter((o) => !seen.has(JSON.stringify(o)) && seen.add(JSON.stringify(o)));
        return unique.length ? json(unique) : "No neighbors.";
      },
    },
    {
      name: "read_source",
      description: "Read a file in the repo by repo-relative path, optionally a line range like \"10-40\". Lines are numbered. .git, node_modules and .env files are not served.",
      shape: { path: z.string(), range: z.string().optional() },
      readOnly: true,
      async handler({ path: rel, range }) {
        const text = fs.readFileSync(repoFile(root, String(rel)), "utf8");
        return clip(lineRange(text, str(range)) || "(empty)");
      },
    },
    {
      name: "run_tests",
      description:
        "Run the repo's vitest or jest tests (optionally only files matching `filter`) and store results for the canvas. Returns pass/fail counts and the failed tests with their first error line.",
      shape: { filter: z.string().optional().describe("Test file path or pattern passed to the runner") },
      readOnly: true,
      async handler({ filter }) {
        const runner = detectRunner(root);
        if (!runner) { throw new Error("package.json lists neither vitest nor jest"); }
        const { results, exitCode } = await runTests(root, runner, str(filter) ? [String(filter)] : []);
        const all = Object.entries(results.results);
        const failed = all.filter(([, r]) => r.status === "failed").map(([id, r]) => `✗ ${id}\n  ${r.message?.split("\n")[0] ?? ""}`);
        const count = (s: string) => all.filter(([, r]) => r.status === s).length;
        const broken = Object.entries(results.failedFiles).map(([f, m]) => `✗ ${f} failed to load: ${m.split("\n")[0]}`);
        return [`${runner} exited ${exitCode}: ${count("passed")} passed, ${count("failed")} failed, ${count("skipped")} skipped`, ...failed, ...broken].join("\n");
      },
    },
    {
      name: "typecheck",
      description: "Run `tsc --noEmit` in the repo. Returns OK or the first 60 lines of errors.",
      shape: {},
      readOnly: true,
      async handler() {
        const { code, out } = await run("npx", ["--no-install", "tsc", "--noEmit"], root);
        if (code === 0) { return "OK: tsc found no errors."; }
        return clip(out.split("\n").slice(0, 60).join("\n"));
      },
    },
    {
      name: "stage_diff",
      description:
        "Propose a change to a Contract Node's authored field, staged for the user to Accept or Revert (the only way an agent changes an authored field). Fields: `effects_declared` (with `unit`: an exported function or \"(file)\"; value: an effect such as fs_write), `intent` (value: an Intent Node id), `invariants` (value: an invariant id), `locked` (value: \"true\" or \"false\"; op is ignored; a locked file's code changes only contract-first). The diff is linked to the active request.",
      shape: {
        node_id: z.string().describe("Contract id or source path"),
        field: z.enum(["effects_declared", "intent", "invariants", "locked"]),
        op: z.enum(["add", "remove"]),
        value: z.string(),
        rationale: z.string().describe("Why the change is wanted, in one or two sentences"),
        unit: z.string().optional(),
      },
      readOnly: false,
      async handler(a) {
        const g = graph();
        const d = stageAgentDiff(
          root,
          { node: String(a.node_id), field: String(a.field), op: String(a.op), value: String(a.value), rationale: String(a.rationale), unit: str(a.unit) },
          g.contracts,
          g.intent,
          linkTo(),
        );
        return `Staged ${d.id}${d.request ? ` (request ${d.request})` : ""}. The user accepts or reverts it in Patchbay.`;
      },
    },
    {
      name: "add_intent",
      description:
        "Propose a new Intent Node, staged until the user accepts it, linked to the active request: a prd, an adr (a decision), a ticket (work to do), an issue (a problem, with no fix chosen) or an invariant. Use `parent` (an Intent Node id) and `section` (a heading number of the parent's doc, e.g. \"4.1\") to nest it.",
      shape: {
        kind: z.enum(opts.intentKinds ?? INTENT_KINDS.filter((k) => k !== "request")),
        title: z.string(),
        purpose: z.string().optional(),
        body: z.string().optional(),
        parent: z.string().optional(),
        section: z.string().optional(),
      },
      readOnly: false,
      async handler(a) {
        if (!isNewIntentKind(a.kind)) { throw new Error(`kind must be one of ${INTENT_KINDS.filter((k) => k !== "request").join(", ")}`); }
        const id = addIntent(root, {
          kind: a.kind,
          title: String(a.title),
          purpose: str(a.purpose),
          body: str(a.body),
          parent: str(a.parent),
          section: str(a.section),
        }, linkTo());
        return `Staged Intent Node ${id}. The user accepts or reverts it in Patchbay.`;
      },
    },
    {
      name: "start_request",
      description:
        "Start a request before changing code: an Intent Node holding what the user asked for, in their words. It becomes active, so staged diffs first seen while it is active are linked to it. Nest it under a ticket with `parent`.",
      shape: { title: z.string().describe("A short name for the change"), text: z.string().describe("The user's words"), parent: z.string().optional() },
      readOnly: false,
      async handler(a) {
        const id = startRequest(root, String(a.title), String(a.text), new Date(), str(a.parent));
        return `Started ${id}; it is the active request.`;
      },
    },
    {
      name: "finish_request",
      description: "Mark a request done (default: the active one) and stop it being active.",
      shape: { id: z.string().optional() },
      readOnly: false,
      async handler(a) {
        const id = str(a.id) ?? activeRequest(root);
        if (!id) { throw new Error("no active request"); }
        setRequestStatus(root, id, "done");
        if (activeRequest(root) === id) { setActiveRequest(root, null); }
        return `Done: ${id}.`;
      },
    },
  ];
}
