import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { parse as parseToml } from "smol-toml";
import { computeDrift } from "../drift.ts";
import { applySummaryAction, pendingTargets, readModuleSummaries, staleOverrides, summaryTargets } from "../summaries.ts";
import { readReverted, writeReverted } from "../topology/streams.ts";
import { readUsage, usageTotals } from "../usage.ts";
import { dropAgentDiffs, readAgentDiffs, relinkAgentDiffs } from "../agent-diffs.ts";
import type { Discussions } from "../discussions.ts";
import type { Builds } from "../builds.ts";
import { readTestResults } from "../test-results.ts";
import { acceptEnforcedBy, recordAccepted, relinkOrigins, requestExists, activeRequest, actOnIntent, readIntent, unacceptIntent, recordOrigins, setActiveRequest, setIssueStatus, setRequestStatus, startRequest, writeIssue } from "../intent.ts";
import { acceptDiffs, setLocked, TOPOLOGY_DIR } from "../topology/write.ts";
import { commitCode, commitContract, CommitRefused, isGitRepo, withGitState } from "../git.ts";
import { finishRequest } from "../outside.ts";
import { readNewCalls } from "../new-calls.ts";
import type { ContractDoc, DiffAction, GraphEdge, GraphPayload, IntentNode, RawPayload, StartRequest, SummaryAction, SummaryState } from "./api.ts";
import type { EventHub } from "./events.ts";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
};

/** State of the summary worker in the serving process. Without a worker it is `off`. */
export type WorkerStatus = Pick<SummaryState, "worker" | "error">;

export function readGraph(root: string, worker: WorkerStatus = { worker: "off" }): GraphPayload {
  const dir = path.join(root, TOPOLOGY_DIR);
  const contractsDir = path.join(dir, "contracts");
  const contracts: Array<ContractDoc> = [];
  const stale: Array<string> = [];
  for (const name of fs.readdirSync(contractsDir).sort()) {
    if (!name.endsWith(".contract.toml")) { continue; }
    // oxlint-disable-next-line quality/no-chained-type-assertions -- contract files are written by writeTopology; no ContractDoc schema to validate against.
    const doc = parseToml(fs.readFileSync(path.join(contractsDir, name), "utf8")) as unknown as ContractDoc;
    if (!fs.existsSync(path.join(root, doc.source))) {
      stale.push(doc.source);
      continue;
    }
    contracts.push({
      ...doc,
      effects_declared: doc.effects_declared ?? {},
      exports_declared: doc.exports_declared ?? [],
      contract_file: `${TOPOLOGY_DIR}/contracts/${name}`,
    });
  }
  const graph = JSON.parse(fs.readFileSync(path.join(dir, "graph.json"), "utf8")) as { edges: Array<GraphEdge>; tests?: Array<string> };
  // A graph.json written before `tests` was stored lists only the tests credited to some contract.
  const tests = graph.tests ?? [...new Set(contracts.flatMap((c) => c.derived.tests))].sort();
  const intent = readIntent(root);
  return {
    root,
    name: path.basename(root),
    contracts,
    edges: graph.edges,
    tests,
    drift: readDrift(root, contracts, intent.nodes, tests),
    newCalls: readNewCalls(root, contracts),
    stale,
    summaries: readSummaries(root, contracts, worker),
    intent: withGitState(root, intent.nodes),
    intentErrors: intent.errors,
    activeRequest: activeRequest(root),
    testResults: readTestResults(root),
    git: isGitRepo(root),
  };
}

/** The summary queue is recomputed from basis hashes on every read; it is not stored. */
function readSummaries(root: string, contracts: Array<ContractDoc>, worker: WorkerStatus): SummaryState {
  const targets = summaryTargets(root, contracts);
  return {
    modules: readModuleSummaries(root),
    pending: pendingTargets(targets).map((t) => t.id),
    stale: staleOverrides(targets),
    usage: usageTotals(readUsage(root)),
    ...worker,
  };
}

/**
 * Drift for `contracts`. Forgets reverted ids whose drift is gone, so a recurrence is
 * staged again, and links each diff to the request active when it was first seen.
 */
function readDrift(root: string, contracts: Array<ContractDoc>, intent: Array<IntentNode>, tests: Array<string>) {
  const reverted = readReverted(root);
  const current = computeDrift(contracts, new Set(), intent, tests).staged.map((d) => d.id);
  const kept = new Set(current.filter((id) => reverted.has(id)));
  if (kept.size !== reverted.size) { writeReverted(root, kept); }
  const origins = recordOrigins(root, current);
  const drift = computeDrift(contracts, kept, intent, tests);
  for (const d of [...drift.staged, ...drift.broken]) { d.request = origins.get(d.id) ?? null; }
  // Agent diffs carry the request active when they were staged.
  drift.staged.push(...readAgentDiffs(root));
  return drift;
}

/** Accept or revert staged diffs by id. Unknown ids are ignored. Returns contract ids touched. */
export function actOnDiffs(root: string, action: "accept" | "revert", ids: Array<string>): Array<string> {
  const wanted = new Set(ids);
  const { drift } = readGraph(root);
  // A reverted diff that breaks the contract can still be accepted later.
  const diffs = [...drift.staged, ...drift.broken].filter((d) => wanted.has(d.id));
  if (action === "accept") {
    const written = [...acceptDiffs(root, diffs.filter((d) => d.field !== "enforced_by")), ...acceptEnforcedBy(root, diffs.filter((d) => d.field === "enforced_by"))];
    recordAccepted(root, diffs);
    dropAgentDiffs(root, new Set(diffs.flatMap((d) => (d.source === "agent" ? [d.id] : []))));
    const reverted = readReverted(root);
    diffs.forEach((d) => reverted.delete(d.id));
    writeReverted(root, reverted);
    return written;
  }
  // Reverting an agent's diff deletes it: it never breaks the contract.
  dropAgentDiffs(root, new Set(diffs.flatMap((d) => (d.source === "agent" ? [d.id] : []))));
  const reverted = readReverted(root);
  diffs.filter((d) => d.source !== "agent").forEach((d) => reverted.add(d.id));
  writeReverted(root, reverted);
  return [...new Set(diffs.map((d) => d.node))].sort();
}

export interface ServerOptions {
  root: string;
  /** Directory holding the built UI (`index.html` + assets). */
  uiDir: string;
  port: number;
  host?: string;
  /** Server-sent events for `/api/events`. Without it, the endpoint returns 404. */
  events?: EventHub;
  /** Current summary worker state, reported in `/api/graph`. */
  workerStatus?: () => WorkerStatus;
  /** Called after `POST /api/summaries` changes a purpose, so the worker can recompute its queue. */
  onSummaryChange?: () => void;
  /**
   * Turns purpose generation on or off for this repo (`POST /api/summaries/enabled`).
   * Returns false when it cannot be changed: patchbay was started with `--no-summaries`.
   */
  setSummariesEnabled?: (enabled: boolean) => boolean;
  /** Discussions (SPEC §7.3). Without it, `/api/discussions*` returns 404. */
  discussions?: Discussions;
  /** Builds (SPEC §7.5). Without it, `/api/builds*` and `/api/requests/commit-code` return 404. */
  builds?: Builds;
}

/**
 * HTTP server for one target directory.
 * `/api/raw` serves only files named by a Contract Node (its contract file or its source),
 * so the server never reads arbitrary paths. The only writes are `POST /api/diffs/accept`
 * (authored fields in contract files), `POST /api/diffs/revert` (`.streams/reverted.json`)
 * and `POST /api/summaries` (`[summaries]` in contract files, `.topology/modules/`), the
 * `POST /api/requests*` endpoints and `POST /api/intent/accept|revert|unaccept`, which write or
 * delete files in `.topology/intent/` and `.topology/.streams/`.
 * `POST /api/summaries/enabled` writes the user's settings file outside the repo.
 * `POST /api/discussions*` write `.streams/discussions/` and start Agent SDK turns.
 */
export function createServer(opts: ServerOptions): http.Server {
  const root = path.resolve(opts.root);
  const uiDir = path.resolve(opts.uiDir);

  const send = (res: http.ServerResponse, status: number, body: string | Buffer, type: string) => {
    res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
    res.end(body);
  };
  const json = (res: http.ServerResponse, status: number, value: unknown) =>
    send(res, status, JSON.stringify(value), MIME[".json"]);
  /**
   * Every write endpoint is JSON-only and same-origin: a page on another site cannot send
   * this request without a CORS preflight, which this server never answers.
   */
  const postJson = (req: http.IncomingMessage, res: http.ServerResponse, handle: (body: unknown) => void) => {
    if (req.method !== "POST" || !req.headers["content-type"]?.startsWith("application/json")) {
      return json(res, 405, { error: "POST application/json only" });
    }
    const origin = req.headers.origin;
    if (origin && origin !== `http://${req.headers.host}`) { return json(res, 403, { error: "cross-origin request" }); }
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        handle(JSON.parse(body));
      } catch (error) {
        json(res, 500, { error: error instanceof Error ? error.message : String(error) });
      }
    });
  };

  return http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      if (url.pathname === "/api/graph") { return json(res, 200, readGraph(root, opts.workerStatus?.())); }

      if (url.pathname === "/api/events" && opts.events) {
        opts.events.attach(res);
        return;
      }

      const diffAction = url.pathname.match(/^\/api\/diffs\/(accept|revert)$/)?.[1] as "accept" | "revert" | undefined;
      if (diffAction) {
        return postJson(req, res, (body) => {
          const { ids } = body as DiffAction;
          if (!Array.isArray(ids) || !ids.every((i) => typeof i === "string")) {
            return json(res, 400, { error: "expected { ids: string[] }" });
          }
          const touched = actOnDiffs(root, diffAction, ids);
          opts.events?.send({ type: "updated", at: new Date().toISOString(), ms: 0, changed: touched });
          json(res, 200, { touched });
        });
      }

      if (url.pathname === "/api/discussions" && opts.discussions && req.method === "GET") {
        return json(res, 200, { discussions: opts.discussions.list() });
      }
      const discussions = opts.discussions;
      if (url.pathname === "/api/discussions" && discussions) {
        return postJson(req, res, (body) => {
          const { nodes, text } = body as { nodes?: unknown; text?: unknown };
          // No nodes: a discussion about the whole project.
          if (!Array.isArray(nodes) || !nodes.every((n) => typeof n === "string") || typeof text !== "string" || !text.trim()) {
            return json(res, 400, { error: "expected { nodes: string[] (empty for the whole project), text: string }" });
          }
          const { id } = discussions.start(nodes, text);
          json(res, 200, { id });
        });
      }
      const discussionAction = url.pathname.match(/^\/api\/discussions\/(say|resolve|resolve-issue|clear|finish|free|narrow|stop|revert)$/)?.[1];
      if (discussionAction && discussions) {
        return postJson(req, res, (body) => {
          const { id, text, free, nodes } = body as { id?: unknown; text?: unknown; free?: unknown; nodes?: unknown };
          if (typeof id !== "string" || !discussions.get(id)) { return json(res, 404, { error: "unknown discussion" }); }
          if (discussionAction === "say" && (typeof text !== "string" || !text.trim())) { return json(res, 400, { error: "expected { id, text: string }" }); }
          if (discussionAction === "free" && typeof free !== "boolean") { return json(res, 400, { error: "expected { id, free: boolean }" }); }
          if (discussionAction === "narrow" && !(Array.isArray(nodes) && nodes.every((n) => typeof n === "string"))) {
            return json(res, 400, { error: "expected { id, nodes: string[] }" });
          }
          try {
            // Turns run in the background; the UI follows them through `discussions` events.
            const work =
              discussionAction === "say"
                ? discussions.say(id, text as string)
                : discussionAction === "resolve"
                  ? discussions.resolve(id)
                  : discussionAction === "resolve-issue"
                    ? discussions.resolve(id, "issue")
                  : discussionAction === "finish"
                    ? discussions.finish(id)
                    : discussionAction === "free"
                      ? discussions.setFree(id, free as boolean)
                      : discussionAction === "narrow"
                        ? discussions.narrow(id, nodes as Array<string>)
                        : discussionAction === "stop"
                          ? discussions.stop(id)
                          : discussionAction === "revert"
                            ? discussions.revert(id)
                            : discussions.clear(id);
            // oxlint-disable-next-line no-console -- the server logs to the terminal `patchbay` runs in.
            void Promise.resolve(work).catch((error: unknown) => console.error(`  discussion ${id}: ${error}`));
          } catch (error) {
            return json(res, 409, { error: (error as Error).message });
          }
          json(res, 200, { ok: true });
        });
      }

      if (url.pathname === "/api/contracts/locked") {
        return postJson(req, res, (body) => {
          const { id, locked } = body as { id?: unknown; locked?: unknown };
          if (typeof id !== "string" || typeof locked !== "boolean") { return json(res, 400, { error: "expected { id: string, locked: boolean }" }); }
          if (!setLocked(root, id, locked)) { return json(res, 404, { error: "unknown contract" }); }
          opts.events?.send({ type: "updated", at: new Date().toISOString(), ms: 0, changed: [id] });
          json(res, 200, { ok: true });
        });
      }

      if (url.pathname === "/api/diffs/link") {
        return postJson(req, res, (body) => {
          const { ids, request } = body as { ids?: unknown; request?: unknown };
          if (!Array.isArray(ids) || !ids.every((i) => typeof i === "string") || (request !== null && typeof request !== "string")) {
            return json(res, 400, { error: "expected { ids: string[], request: string | null }" });
          }
          if (request !== null && !requestExists(root, request)) { return json(res, 404, { error: "unknown request" }); }
          const set = new Set(ids);
          const linked = [...relinkOrigins(root, set, request), ...relinkAgentDiffs(root, set, request)];
          opts.events?.send({ type: "updated", at: new Date().toISOString(), ms: 0, changed: [] });
          json(res, 200, { linked });
        });
      }

      if (url.pathname === "/api/summaries") {
        return postJson(req, res, (body) => {
          const action = body as SummaryAction;
          if (typeof action.target !== "string" || !["confirm", "override", "regenerate"].includes(action.action)) {
            return json(res, 400, { error: "expected { target: string, action: confirm|override|regenerate, text? }" });
          }
          if (!applySummaryAction(root, readGraph(root).contracts, action)) {
            return json(res, 404, { error: "unknown target, no purpose to confirm, or empty override text" });
          }
          opts.onSummaryChange?.();
          opts.events?.send({ type: "updated", at: new Date().toISOString(), ms: 0, changed: [] });
          json(res, 200, { ok: true });
        });
      }

      if (url.pathname === "/api/summaries/enabled") {
        return postJson(req, res, (body) => {
          const { enabled } = body as { enabled?: unknown };
          if (typeof enabled !== "boolean") { return json(res, 400, { error: "expected { enabled: boolean }" }); }
          if (!opts.setSummariesEnabled?.(enabled)) { return json(res, 409, { error: "patchbay was started with --no-summaries" }); }
          json(res, 200, { ok: true });
        });
      }

      if (url.pathname === "/api/requests") {
        return postJson(req, res, (body) => {
          const { title, text } = body as StartRequest;
          if (typeof title !== "string" || !title.trim() || (text !== undefined && typeof text !== "string")) {
            return json(res, 400, { error: "expected { title: string, text?: string }" });
          }
          const id = startRequest(root, title.trim(), text ?? "");
          opts.events?.send({ type: "updated", at: new Date().toISOString(), ms: 0, changed: [] });
          json(res, 200, { id });
        });
      }

      if (url.pathname === "/api/issues") {
        return postJson(req, res, (body) => {
          const { title, text, parent } = body as { title?: unknown; text?: unknown; parent?: unknown };
          if (typeof title !== "string" || !title.trim() || (text !== undefined && typeof text !== "string") || (parent !== undefined && typeof parent !== "string")) {
            return json(res, 400, { error: "expected { title: string, text?: string, parent?: string }" });
          }
          try {
            const id = writeIssue(root, title.trim(), text ?? "", new Date(), parent);
            opts.events?.send({ type: "updated", at: new Date().toISOString(), ms: 0, changed: [] });
            json(res, 200, { id });
          } catch (error) {
            json(res, 409, { error: (error as Error).message });
          }
        });
      }

      if (url.pathname === "/api/issues/status") {
        return postJson(req, res, (body) => {
          const { id, status } = body as { id?: unknown; status?: unknown };
          if (typeof id !== "string" || (status !== "open" && status !== "done")) { return json(res, 400, { error: 'expected { id: string, status: "open" | "done" }' }); }
          if (!setIssueStatus(root, id, status)) { return json(res, 404, { error: "unknown issue" }); }
          opts.events?.send({ type: "updated", at: new Date().toISOString(), ms: 0, changed: [] });
          json(res, 200, { ok: true });
        });
      }

      const intentAction = url.pathname.match(/^\/api\/intent\/(accept|revert)$/)?.[1] as "accept" | "revert" | undefined;
      if (intentAction) {
        return postJson(req, res, (body) => {
          const { ids } = body as { ids?: unknown };
          if (!Array.isArray(ids) || !ids.every((x) => typeof x === "string")) { return json(res, 400, { error: "expected { ids: string[] }" }); }
          const done = actOnIntent(root, intentAction, ids);
          opts.events?.send({ type: "updated", at: new Date().toISOString(), ms: 0, changed: [] });
          json(res, 200, { [intentAction === "accept" ? "accepted" : "reverted"]: done });
        });
      }

      if (url.pathname === "/api/intent/unaccept") {
        return postJson(req, res, (body) => {
          const { ids } = body as { ids?: unknown };
          if (!Array.isArray(ids) || !ids.every((x) => typeof x === "string")) { return json(res, 400, { error: "expected { ids: string[] }" }); }
          const linked = new Set(readGraph(root).contracts.flatMap((c) => c.intent ?? []));
          const result = unacceptIntent(root, ids, linked);
          opts.events?.send({ type: "updated", at: new Date().toISOString(), ms: 0, changed: [] });
          if (result.unaccepted.length === 0 && result.refused.length > 0) {
            return json(res, 409, { error: result.refused.map((r) => `${r.id}: ${r.reason}`).join("; "), ...result });
          }
          json(res, 200, result);
        });
      }

      if (url.pathname === "/api/requests/active") {
        return postJson(req, res, (body) => {
          const { id } = body as { id?: unknown };
          if (id !== null && typeof id !== "string") { return json(res, 400, { error: "expected { id: string | null }" }); }
          if (!setActiveRequest(root, id)) { return json(res, 404, { error: "unknown request" }); }
          opts.events?.send({ type: "updated", at: new Date().toISOString(), ms: 0, changed: [] });
          json(res, 200, { ok: true });
        });
      }

      const builds = opts.builds;
      if (url.pathname === "/api/builds" && builds && req.method === "GET") {
        return json(res, 200, { builds: builds.list() });
      }
      if (url.pathname === "/api/builds" && builds) {
        return postJson(req, res, (body) => {
          const { request } = (body ?? {}) as { request?: unknown };
          if (typeof request !== "string") { return json(res, 400, { error: "expected { request: string }" }); }
          try {
            // The build runs in the background; the UI follows it through `builds` events.
            const { id, done } = builds.start(request);
            void done.catch(() => {});
            json(res, 200, { id });
          } catch (error) {
            json(res, 409, { error: (error as Error).message });
          }
        });
      }
      if (url.pathname === "/api/builds/stop" && builds) {
        return postJson(req, res, (body) => {
          const { id } = (body ?? {}) as { id?: unknown };
          if (typeof id !== "string" || !builds.get(id)) { return json(res, 404, { error: "unknown build" }); }
          builds.stop(id);
          json(res, 200, { ok: true });
        });
      }
      if (url.pathname === "/api/requests/commit-code" && builds) {
        return postJson(req, res, (body) => {
          const { id, files } = (body ?? {}) as { id?: unknown; files?: unknown };
          if (typeof id !== "string") { return json(res, 400, { error: "expected { id: string, files?: string[] }" }); }
          if (files !== undefined && (!Array.isArray(files) || !files.every((f) => typeof f === "string"))) { return json(res, 400, { error: "expected { id: string, files?: string[] }" }); }
          const build = builds.list().find((b) => b.request === id && b.state === "done");
          if (!build) { return json(res, 409, { error: "no finished build for this request" }); }
          if (readGraph(root).drift.staged.some((d) => d.request === id)) { return json(res, 409, { error: "accept or revert this request's staged diffs first" }); }
          const chosen = files ?? build.edited;
          const unknown = chosen.filter((f) => !build.edited.includes(f));
          if (unknown.length > 0) { return json(res, 400, { error: `not edited by the build: ${unknown.join(", ")}` }); }
          if (chosen.length === 0) { return json(res, 400, { error: "choose at least one file" }); }
          try {
            const done = commitCode(root, id, chosen);
            void builds.remove(build.id);
            opts.events?.send({ type: "updated", at: new Date().toISOString(), ms: 0, changed: [] });
            json(res, 200, done);
          } catch (error) {
            // oxlint-disable-next-line @nkzw/no-instanceof -- CommitRefused extends Error; renaming it CommitRefusedError changes an export of src/git.ts.
            if (error instanceof CommitRefused) { return json(res, error.status, { error: error.message }); }
            throw error;
          }
        });
      }

      if (url.pathname === "/api/requests/done" && builds) {
        return postJson(req, res, (body) => {
          const { id } = (body ?? {}) as { id?: unknown };
          if (typeof id !== "string") { return json(res, 400, { error: "expected { id: string }" }); }
          if (!requestExists(root, id)) { return json(res, 404, { error: "unknown request" }); }
          finishRequest(root, id, builds).then(
            (done) => {
              opts.events?.send({ type: "updated", at: new Date().toISOString(), ms: 0, changed: [] });
              if (done.state === "failed") { return json(res, 422, { error: "checks failed", checks: done.checks }); }
              json(res, 200, done);
            },
            (error: unknown) => json(res, 500, { error: error instanceof Error ? error.message : String(error) }),
          );
        });
      }

      if (url.pathname === "/api/requests/commit") {
        return postJson(req, res, (body) => {
          const { id } = (body ?? {}) as { id?: unknown };
          if (typeof id !== "string") { return json(res, 400, { error: "expected { id: string }" }); }
          try {
            const done = commitContract(root, id);
            opts.events?.send({ type: "updated", at: new Date().toISOString(), ms: 0, changed: [] });
            json(res, 200, done);
          } catch (error) {
            // oxlint-disable-next-line @nkzw/no-instanceof -- CommitRefused extends Error; renaming it CommitRefusedError changes an export of src/git.ts.
            if (error instanceof CommitRefused) { return json(res, error.status, { error: error.message }); }
            throw error;
          }
        });
      }

      if (url.pathname === "/api/requests/status") {
        return postJson(req, res, (body) => {
          const { id, status } = body as { id?: unknown; status?: unknown };
          if (typeof id !== "string" || (status !== "open" && status !== "done")) {
            return json(res, 400, { error: "expected { id: string, status: open|done }" });
          }
          if (!setRequestStatus(root, id, status)) { return json(res, 404, { error: "unknown request" }); }
          opts.events?.send({ type: "updated", at: new Date().toISOString(), ms: 0, changed: [] });
          json(res, 200, { ok: true });
        });
      }

      if (url.pathname === "/api/raw") {
        const id = url.searchParams.get("id");
        const kind = url.searchParams.get("kind");
        const contract = readGraph(root).contracts.find((c) => c.id === id);
        if (!contract || (kind !== "contract" && kind !== "source")) {
          return json(res, 404, { error: "unknown contract id or kind" });
        }
        const rel = kind === "contract" ? contract.contract_file : contract.source;
        const abs = path.resolve(root, rel);
        if (!abs.startsWith(root + path.sep)) { return json(res, 403, { error: "path outside root" }); }
        const payload: RawPayload = { path: rel, text: fs.readFileSync(abs, "utf8") };
        return json(res, 200, payload);
      }

      if (url.pathname.startsWith("/api/")) { return json(res, 404, { error: "not found" }); }

      // Static UI. Unknown paths fall back to index.html.
      const requested = path.resolve(uiDir, "." + decodeURIComponent(url.pathname));
      const file =
        requested.startsWith(uiDir + path.sep) && fs.existsSync(requested) && fs.statSync(requested).isFile()
          ? requested
          : path.join(uiDir, "index.html");
      if (!fs.existsSync(file)) {
        return send(res, 500, "UI is not built. Run `npm run build:ui` in the patchbay repo.", "text/plain");
      }
      send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] ?? "application/octet-stream");
    } catch (error) {
      json(res, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });
}

/** Listen on `port`, or the next free port up to `port + 20`. Resolves to the bound port. */
export function listen(server: http.Server, port: number, host = "127.0.0.1"): Promise<number> {
  return new Promise((resolve, reject) => {
    const attempt = (p: number) => {
      server.once("error", (err: NodeJS.ErrnoException) => {
        if (err.code === "EADDRINUSE" && p < port + 20) { attempt(p + 1); }
        else { reject(err); }
      });
      server.listen(p, host, () => resolve(p));
    };
    attempt(port);
  });
}
