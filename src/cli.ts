import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { extract } from "./extract/index.ts";
import { EventHub } from "./server/events.ts";
import type { SummaryState } from "./server/api.ts";
import { createServer, listen, readGraph } from "./server/server.ts";
import type { WorkerStatus } from "./server/server.ts";
import { Discussions } from "./discussions.ts";
import { Builds } from "./builds.ts";
import type { BuildCheck } from "./builds.ts";
import { finishRequest, recordEdit, runningServerPort, writeServerFile } from "./outside.ts";
import type { DoneResult } from "./outside.ts";
import { activeRequest, addIntent, INTENT_KINDS, readIntent, requestExists, setActiveRequest, startRequest } from "./intent.ts";
import type { NewIntent } from "./intent.ts";
import { setSummariesEnabled, summariesEnabled } from "./settings.ts";
import { SummaryWorker } from "./summaries.ts";
import { claudeSummarizer, isLoginError, SUMMARY_MODEL, SUMMARY_MODELS } from "./summarizer.ts";
import { serveStdio } from "./mcp/server.ts";
import { detectRunner, runTests, testResultsFile } from "./test-results.ts";
import { TOPOLOGY_DIR, writeTopology } from "./topology/write.ts";
import { EFFECTS } from "./types.ts";
import { refresh, watchRepo } from "./watcher.ts";
import { flushTelemetry, startTelemetry } from "./telemetry.ts";

const UI_DIR = path.resolve(import.meta.dirname, "../dist/ui");
const PACKAGE_VERSION = (JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../package.json"), "utf8")) as { version: string }).version;
const DEFAULT_PORT = 4870;

const isNewIntentKind = (v: string | undefined): v is NewIntent["kind"] => v !== "request" && INTENT_KINDS.some((k) => k === v);

const USAGE = `Usage:
  patchbay init [dir]                       Extract Contract Nodes into <dir>/${TOPOLOGY_DIR}/
  patchbay [dir] [--port N] [--no-open]     Start the canvas for <dir> and watch it for changes
           [--no-summaries]                 (runs init first if needed). Purposes are written by
           [--summary-model ID]             ${SUMMARY_MODEL} through the Agent SDK, using your
                                            Claude Code login (run \`claude\` and /login once);
                                            --summary-model picks one of ${SUMMARY_MODELS.join(", ")};
                                            --no-summaries turns them off for this run. The
                                            Purposes switch in the canvas turns them off for
                                            this repo until you turn them on again.
  patchbay request start <title> [--text T]  Start a request (an Intent Node for something you
           [--parent ID]                    asked for) and make it active: staged diffs first seen
  patchbay request stop | done [id]          while it is active are linked to it. --parent nests it
  patchbay request                           under a ticket. [--dir D]
  patchbay intent add <kind> <title>         Propose an Intent Node (prd, adr, ticket, issue, invariant),
           [--parent ID] [--section S]      staged until you accept it and linked to the active
           [--purpose P] [--text T]         request. --section is a heading of the parent's doc,
                                            e.g. "4.1". [--dir D]
  patchbay test [dir] [-- runner args]       Run the repo's vitest or jest tests with JSON output
                                            and store pass/fail per test id in
                                            ${TOPOLOGY_DIR}/.streams/test-results.json, shown on
                                            Contract cards and invariants. Exits with the
                                            runner's exit code.
  patchbay mcp [dir]                         Serve the Patchbay MCP tools over stdio for Claude
                                            Code: read_node, search_nodes, list_neighbors,
                                            read_source, run_tests, typecheck, stage_diff,
                                            add_intent, start_request, finish_request.`;

function init(dir: string) {
  const started = performance.now();
  const extraction = extract(dir);
  const summary = writeTopology(extraction, { seed: true });
  const seconds = ((performance.now() - started) / 1000).toFixed(1);

  const counts = new Map<string, number>();
  for (const f of extraction.files) {
    for (const e of f.derived.side_effects) { counts.set(e, (counts.get(e) ?? 0) + 1); }
  }
  const pure = extraction.files.filter((f) => f.derived.side_effects.length === 0).length;
  const untested = extraction.files.filter((f) => f.derived.tests.length === 0).length;

  console.log(`patchbay init ${extraction.root} (${seconds}s)`);
  console.log(`  contract nodes: ${summary.written} (${summary.created} new)`);
  console.log(`  import edges:   ${extraction.edges.length}`);
  console.log(`  tests:          ${extraction.testCount} in ${extraction.testFiles.length} files; ${untested} nodes have no linked tests`);
  console.log(`  side effects (files with each, transitive):`);
  for (const e of EFFECTS) { if (counts.get(e)) { console.log(`    ${e.padEnd(14)} ${counts.get(e)}`); } }
  console.log(`    ${"none".padEnd(14)} ${pure}`);
  if (summary.stale.length > 0) {
    console.log(`  stale contracts (source deleted, left in place): ${summary.stale.join(", ")}`);
  }
}

const failed = (err: unknown) => console.error(`  summary worker failed: ${err}`);

async function serve(dir: string, port: number, open: boolean, summaries: boolean, model: string) {
  if (!fs.existsSync(path.join(UI_DIR, "index.html"))) {
    console.error(`UI is not built (${UI_DIR} is missing). Run: npm run build:ui`);
    process.exitCode = 1;
    return;
  }
  if (startTelemetry(PACKAGE_VERSION)) {
    console.log("Tracing agent turns to Logfire (SPEC §7.6)");
    for (const sig of ["SIGINT", "SIGTERM"] as const) { process.once(sig, () => void flushTelemetry().finally(() => process.exit(0))); }
  }
  if (!fs.existsSync(path.join(dir, TOPOLOGY_DIR, "graph.json"))) { init(dir); }
  else {
    // Code may have changed while nothing was watching.
    const { ms, changed } = refresh(dir);
    console.log(`patchbay refreshed ${changed.length} contracts (${ms} ms)`);
  }
  const events = new EventHub();
  const status: WorkerStatus = {
    worker: summaries ? "idle" : "off",
  };
  const pending = () => readGraph(dir).summaries.pending.length;
  const announce = (count: number, worker: SummaryState["worker"]) => events.send({ type: "summaries", pending: count, worker });
  let lastLogged = -1;
  const worker =
    status.worker === "idle"
      ? new SummaryWorker(dir, () => readGraph(dir).contracts, claudeSummarizer({ model }), {
          onProgress: (count, state) => {
            // Stopping with targets left means every call in a batch failed.
            status.worker =
              state === "idle" && count > 0 ? (status.error && isLoginError(status.error) ? "no-login" : "error") : state;
            if (state === "running") { delete status.error; }
            announce(count, status.worker);
            if (state === "idle" && count === 0 && lastLogged !== 0) { console.log("  purposes up to date"); }
            else if (state === "paused" && lastLogged !== -2) { console.log(`  purposes paused · ${count} queued`); }
            else if (status.worker === "no-login") {
              console.error(`  ${count} purposes queued; Claude Code is not logged in. Run \`claude\`, then /login, then restart patchbay.`);
            } else if (status.worker === "error") { console.error(`  purposes stopped with ${count} left: ${status.error}`); }
            lastLogged = state === "paused" ? -2 : count;
          },
          onError: (message) => {
            status.error = message;
          },
        })
      : null;
  const kick = () => void worker?.kick().catch(failed);
  // Off is saved per repo in the user's settings file, so it holds across restarts.
  if (worker && !summariesEnabled(dir)) { void worker.setEnabled(false); }

  const builds = new Builds(dir, { onChange: () => events.send({ type: "builds" }) });
  const server = createServer({
    root: dir,
    uiDir: UI_DIR,
    port,
    events,
    // Free-mode Discussions share the Builds' one code-change task (SPEC §7.3).
    discussions: new Discussions(dir, { builds, onChange: () => events.send({ type: "discussions" }) }),
    builds,
    workerStatus: () => ({ ...status }),
    onSummaryChange: kick,
    setSummariesEnabled: (enabled) => {
      if (!worker) { return false; }
      setSummariesEnabled(dir, enabled);
      // Calls already sent still finish and are stored; the badge shows the new state now.
      status.worker = enabled ? "idle" : "paused";
      announce(pending(), status.worker);
      void worker.setEnabled(enabled).catch(failed);
      return true;
    },
  });
  const bound = await listen(server, port);
  writeServerFile(dir, bound);
  const url = `http://127.0.0.1:${bound}`;
  const staged = () => readGraph(dir).drift.staged.length;
  console.log(`patchbay serving ${dir}\n  ${url}\n  watching for changes · ${staged()} staged diffs`);
  if (worker && status.worker !== "paused") {
    console.log(`  writing ${pending()} queued purposes with ${model}`);
  }
  kick();
  watchRepo(dir, {
    onStart: () => events.send({ type: "extracting" }),
    onDone: ({ ms, changed }) => {
      events.send({ type: "updated", at: new Date().toISOString(), ms, changed });
      if (changed.length > 0) {
        console.log(`  updated ${changed.join(", ")} (${ms} ms) · ${staged()} staged diffs`);
        // A changed contract changes basis hashes, which queues its purposes again.
        kick();
      }
    },
    // Outside edits (SPEC §3.2.1): files changed under the active request.
    onFile: (rel) => {
      try {
        recordEdit(dir, rel);
      } catch (error) {
        console.error(`  recording ${rel} failed: ${error}`);
      }
    },
    onError: (err) => {
      const message = err instanceof Error ? err.message : String(err);
      events.send({ type: "error", message });
      console.error(`  extraction failed: ${message}`);
    },
  });
  if (open) {
    const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open";
    spawn(opener, [url], { stdio: "ignore", detached: true }).on("error", () => {}).unref();
  }
}

/** `patchbay intent add <kind> <title> [--parent ID] [--section S] [--purpose P] [--text T] [--dir D]`. */
function intent(
  rest: Array<string>,
  o: { dir?: string; text?: string; parent?: string; section?: string; purpose?: string },
): number {
  const dir = path.resolve(o.dir ?? process.cwd());
  const [sub, kind, ...words] = rest;
  const kinds = INTENT_KINDS.filter((k) => k !== "request");
  const title = words.join(" ").trim();
  if (sub !== "add" || !isNewIntentKind(kind) || !title) {
    console.error(`usage: patchbay intent add <${kinds.join("|")}> <title> [--parent ID] [--section S] [--purpose P] [--text T] [--dir D]`);
    return 2;
  }
  try {
    const id = addIntent(dir, { kind, title, parent: o.parent, section: o.section, purpose: o.purpose, body: o.text });
    const req = activeRequest(dir);
    console.log(`staged: ${id}${req ? ` (request ${req})` : " (no active request)"}`);
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

/**
 * `patchbay request start <title> [--text T]`, `stop`, `done [id]`, or no subcommand to
 * show the active request. `--dir D` names the repo (default: the current directory).
 */
async function request(rest: Array<string>, dirOption: string | undefined, text: string | undefined, parent: string | undefined): Promise<number> {
  const dir = path.resolve(dirOption ?? process.cwd());
  const [sub, ...words] = rest;
  const titleOf = (id: string | null) => (id ? (readIntent(dir).nodes.find((n) => n.id === id)?.title ?? id) : "");
  if (sub === "start") {
    const title = words.join(" ").trim();
    if (!title) {
      console.error("usage: patchbay request start <title> [--text T] [--dir D]");
      return 2;
    }
    if (parent && !readIntent(dir).nodes.some((n) => n.id === parent)) {
      console.error(`unknown parent ${parent}`);
      return 1;
    }
    const id = startRequest(dir, title, text ?? "", new Date(), parent);
    console.log(`active request: ${id}`);
    return 0;
  }
  if (sub === "stop") {
    setActiveRequest(dir, null);
    console.log("no active request");
    return 0;
  }
  if (sub === "done") {
    const id = words[0] ?? activeRequest(dir);
    if (!id || !requestExists(dir, id)) {
      console.error(id ? `unknown request ${id}` : "no active request");
      return 1;
    }
    return requestDone(dir, id);
  }
  if (sub === undefined) {
    const id = activeRequest(dir);
    console.log(id ? `active request: ${id} (${titleOf(id)})` : "no active request");
    return 0;
  }
  console.error("usage: patchbay request [start <title> [--text T] | stop | done [id]] [--dir D]");
  return 2;
}

/**
 * `patchbay request done` (SPEC §3.2.1): with outside edits, check them and record a Build,
 * through the running server when there is one, so the app shows it at once.
 */
async function requestDone(dir: string, id: string): Promise<number> {
  let done: DoneResult | { state: "error"; error: string };
  const port = runningServerPort(dir);
  if (port !== undefined) {
    console.log(`checking with the server on port ${port}…`);
    const res = await fetch(`http://127.0.0.1:${port}/api/requests/done`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });
    const body = (await res.json()) as DoneResult & { error?: string; checks?: Array<BuildCheck> };
    done = res.status === 422 ? { state: "failed", checks: body.checks ?? [] } : res.ok ? body : { state: "error", error: body.error ?? `server answered ${res.status}` };
  } else {
    done = await finishRequest(dir, id, new Builds(dir));
  }
  if (done.state === "error") {
    console.error(done.error);
    return 1;
  }
  if (done.state === "failed") {
    for (const c of done.checks) { console.error(`${c.ok ? "✓" : "✗"} ${c.name}${c.ok ? "" : `\n${c.output}`}`); }
    if (done.checks.some((c) => c.name === "drift" && !c.ok)) { console.error("The drift is staged in the app: the user accepts or reverts it, then run request done again."); }
    console.error(`checks failed: ${id} stays active`);
    return 1;
  }
  if (done.state === "built") {
    console.log(`checked ${done.build.edited.length} edited files: ${done.build.edited.join(", ")}`);
    console.log(`built: ${id} (Commit code in the app)`);
    return 0;
  }
  console.log(`done: ${id}`);
  return 0;
}

async function test(root: string, extra: Array<string>): Promise<number> {
  const runner = detectRunner(root);
  if (!runner) {
    console.error(`patchbay test: ${root}/package.json lists neither vitest nor jest`);
    return 2;
  }
  try {
    const { results, exitCode } = await runTests(root, runner, extra);
    const all = Object.values(results.results);
    const count = (s: string) => all.filter((r) => r.status === s).length;
    const broken = Object.keys(results.failedFiles).length;
    console.log(
      `patchbay test: ${count("passed")} passed, ${count("failed")} failed, ${count("skipped")} skipped` +
        (broken ? `, ${broken} files failed to load` : "") +
        ` → ${path.relative(root, testResultsFile(root))}`,
    );
    return exitCode;
  } catch (error) {
    console.error(`patchbay test: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  if (i === -1) { return undefined; }
  args.splice(i, 1);
  return true;
};
const option = (name: string) => {
  const i = args.indexOf(name);
  if (i === -1) { return undefined; }
  const [, value] = args.splice(i, 2);
  return value;
};

if (flag("--help") || flag("-h")) {
  console.log(USAGE);
} else if (args[0] === "request") {
  const dir = option("--dir");
  const text = option("--text");
  const parent = option("--parent");
  process.exitCode = await request(args.slice(1), dir, text, parent);
} else if (args[0] === "intent") {
  const opts = { dir: option("--dir"), text: option("--text"), parent: option("--parent"), section: option("--section"), purpose: option("--purpose") };
  process.exitCode = intent(args.slice(1), opts);
} else if (args[0] === "mcp") {
  await serveStdio(path.resolve(args[1] ?? process.cwd()));
} else if (args[0] === "test") {
  const dash = args.indexOf("--");
  const extra = dash === -1 ? [] : args.splice(dash).slice(1);
  process.exitCode = await test(path.resolve(args[1] ?? process.cwd()), extra);
} else if (args[0] === "init") {
  init(path.resolve(args[1] ?? process.cwd()));
} else {
  const noOpen = flag("--no-open");
  const noSummaries = flag("--no-summaries");
  const model = option("--summary-model") ?? SUMMARY_MODEL;
  const port = Number(option("--port") ?? DEFAULT_PORT);
  if (!(SUMMARY_MODELS as ReadonlyArray<string>).includes(model)) {
    console.error(`--summary-model must be one of ${SUMMARY_MODELS.join(", ")}`);
    process.exitCode = 2;
  } else {
    await serve(path.resolve(args[0] ?? process.cwd()), port, !noOpen, !noSummaries, model);
  }
}
