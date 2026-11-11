import path from "node:path";
import { extract } from "./extract/index.ts";
import { TOPOLOGY_DIR, writeTopology } from "./topology/write.ts";
import { EFFECTS } from "./types.ts";

const USAGE = `Usage:
  patchbay init [dir]   Extract Contract Nodes from a TypeScript repo into <dir>/${TOPOLOGY_DIR}/
  patchbay [dir]        Start the canvas server (not built yet)`;

function init(dir: string) {
  const started = performance.now();
  const extraction = extract(dir);
  const summary = writeTopology(extraction);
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

const [command, arg] = process.argv.slice(2);
if (command === "init") {
  init(path.resolve(arg ?? process.cwd()));
} else if (command === "--help" || command === "-h") {
  console.log(USAGE);
} else {
  console.error("The canvas server is build step 2 and does not exist yet.\n");
  console.error(USAGE);
  process.exitCode = 1;
}
