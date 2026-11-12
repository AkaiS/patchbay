import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { extract } from "./extract/index.ts";
import { EventHub } from "./server/events.ts";
import type { SummaryState } from "./server/api.ts";
import { createServer, listen, readGraph, type WorkerStatus } from "./server/server.ts";
import { SummaryWorker } from "./summaries.ts";
import { anthropicSummarizer, hasCredentials, SUMMARY_MODEL, SUMMARY_MODELS } from "./summarizer.ts";
import { TOPOLOGY_DIR, writeTopology } from "./topology/write.ts";
import { EFFECTS } from "./types.ts";
import { refresh, watchRepo } from "./watcher.ts";

const UI_DIR = path.resolve(import.meta.dirname, "../dist/ui");
const DEFAULT_PORT = 4870;

const USAGE = `Usage:
  patchbay init [dir]                       Extract Contract Nodes into <dir>/${TOPOLOGY_DIR}/
  patchbay [dir] [--port N] [--no-open]     Start the canvas for <dir> and watch it for changes
           [--no-summaries]                 (runs init first if needed). Purposes are written by
           [--summary-model ID]             ${SUMMARY_MODEL} when Anthropic credentials are set
                                            (ANTHROPIC_API_KEY or \`ant auth login\`);
                                            --summary-model picks one of ${SUMMARY_MODELS.join(", ")};
                                            --no-summaries turns them off.`;

function init(dir: string) {
  const started = performance.now();
  const extraction = extract(dir);
  const summary = writeTopology(extraction, { seed: true });
  const seconds = ((performance.now() - started) / 1000).toFixed(1);

  const counts = new Map<string, number>();
  for (const f of extraction.files) {
    for (const e of f.derived.side_effects) counts.set(e, (counts.get(e) ?? 0) + 1);
  }
  const pure = extraction.files.filter((f) => f.derived.side_effects.length === 0).length;
  const untested = extraction.files.filter((f) => f.derived.tests.length === 0).length;

  console.log(`patchbay init ${extraction.root} (${seconds}s)`);
  console.log(`  contract nodes: ${summary.written} (${summary.created} new)`);
  console.log(`  import edges:   ${extraction.edges.length}`);
  console.log(`  tests:          ${extraction.testCount} in ${extraction.testFiles.length} files; ${untested} nodes have no linked tests`);
  console.log(`  side effects (files with each, transitive):`);
  for (const e of EFFECTS) if (counts.get(e)) console.log(`    ${e.padEnd(14)} ${counts.get(e)}`);
  console.log(`    ${"none".padEnd(14)} ${pure}`);
  if (summary.stale.length > 0) {
    console.log(`  stale contracts (source deleted, left in place): ${summary.stale.join(", ")}`);
  }
}

async function serve(dir: string, port: number, open: boolean, summaries: boolean, model: string) {
  if (!fs.existsSync(path.join(UI_DIR, "index.html"))) {
    console.error(`UI is not built (${UI_DIR} is missing). Run: npm run build:ui`);
    process.exitCode = 1;
    return;
  }
  if (!fs.existsSync(path.join(dir, TOPOLOGY_DIR, "graph.json"))) init(dir);
  else {
    // Code may have changed while nothing was watching.
    const { ms, changed } = refresh(dir);
    console.log(`patchbay refreshed ${changed.length} contracts (${ms} ms)`);
  }
  const events = new EventHub();
  const status: WorkerStatus = {
    worker: !summaries ? "off" : hasCredentials() ? "idle" : "no-credentials",
  };
  const pending = () => readGraph(dir).summaries.pending.length;
  const announce = (count: number, worker: SummaryState["worker"]) => events.send({ type: "summaries", pending: count, worker });
  let lastLogged = -1;
  const worker =
    status.worker === "idle"
      ? new SummaryWorker(dir, () => readGraph(dir).contracts, anthropicSummarizer({ model }), {
          onProgress: (count, state) => {
            // Stopping with targets left means every call in a batch failed.
            status.worker = state === "idle" && count > 0 ? "error" : state;
            if (status.worker !== "error") delete status.error;
            announce(count, status.worker);
            if (state === "idle" && count === 0 && lastLogged !== 0) console.log("  purposes up to date");
            else if (status.worker === "error") console.error(`  purposes stopped with ${count} left: ${status.error}`);
            lastLogged = count;
          },
          onError: (message) => {
            status.error = message;
          },
        })
      : null;
  const kick = () => void worker?.kick().catch((err) => console.error(`  summary worker failed: ${err}`));

  const server = createServer({ root: dir, uiDir: UI_DIR, port, events, workerStatus: () => ({ ...status }), onSummaryChange: kick });
  const bound = await listen(server, port);
  const url = `http://127.0.0.1:${bound}`;
  const staged = () => readGraph(dir).drift.staged.length;
  console.log(`patchbay serving ${dir}\n  ${url}\n  watching for changes · ${staged()} staged diffs`);
  if (status.worker === "no-credentials") {
    console.log(`  ${pending()} purposes queued; set ANTHROPIC_API_KEY or run \`ant auth login\` to write them`);
  } else if (worker) {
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

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  if (i === -1) return undefined;
  args.splice(i, 1);
  return true;
};
const option = (name: string) => {
  const i = args.indexOf(name);
  if (i === -1) return undefined;
  const [, value] = args.splice(i, 2);
  return value;
};

if (flag("--help") || flag("-h")) {
  console.log(USAGE);
} else if (args[0] === "init") {
  init(path.resolve(args[1] ?? process.cwd()));
} else {
  const noOpen = flag("--no-open");
  const noSummaries = flag("--no-summaries");
  const model = option("--summary-model") ?? SUMMARY_MODEL;
  const port = Number(option("--port") ?? DEFAULT_PORT);
  if (!(SUMMARY_MODELS as readonly string[]).includes(model)) {
    console.error(`--summary-model must be one of ${SUMMARY_MODELS.join(", ")}`);
    process.exitCode = 2;
  } else {
    await serve(path.resolve(args[0] ?? process.cwd()), port, !noOpen, !noSummaries, model);
  }
}
