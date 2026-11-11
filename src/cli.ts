import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { extract } from "./extract/index.ts";
import { EventHub } from "./server/events.ts";
import { createServer, listen, readGraph } from "./server/server.ts";
import { TOPOLOGY_DIR, writeTopology } from "./topology/write.ts";
import { EFFECTS } from "./types.ts";
import { refresh, watchRepo } from "./watcher.ts";

const UI_DIR = path.resolve(import.meta.dirname, "../dist/ui");
const DEFAULT_PORT = 4870;

const USAGE = `Usage:
  patchbay init [dir]                       Extract Contract Nodes into <dir>/${TOPOLOGY_DIR}/
  patchbay [dir] [--port N] [--no-open]     Start the canvas for <dir> and watch it for changes
                                            (runs init first if needed)`;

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

async function serve(dir: string, port: number, open: boolean) {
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
  const server = createServer({ root: dir, uiDir: UI_DIR, port, events });
  const bound = await listen(server, port);
  const url = `http://127.0.0.1:${bound}`;
  const staged = () => readGraph(dir).drift.staged.length;
  console.log(`patchbay serving ${dir}\n  ${url}\n  watching for changes · ${staged()} staged diffs`);
  watchRepo(dir, {
    onStart: () => events.send({ type: "extracting" }),
    onDone: ({ ms, changed }) => {
      events.send({ type: "updated", at: new Date().toISOString(), ms, changed });
      if (changed.length > 0) console.log(`  updated ${changed.join(", ")} (${ms} ms) · ${staged()} staged diffs`);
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
  const port = Number(option("--port") ?? DEFAULT_PORT);
  await serve(path.resolve(args[0] ?? process.cwd()), port, !noOpen);
}
