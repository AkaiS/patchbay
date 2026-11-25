import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestResults, TestStatus } from "./server/api.ts";
import { TOPOLOGY_DIR } from "./topology/write.ts";

/** `.topology/.streams/test-results.json`: the last `patchbay test` run (SPEC §6). */
export const testResultsFile = (root: string) => path.join(root, TOPOLOGY_DIR, ".streams", "test-results.json");

export type Runner = "vitest" | "jest";

/** The test runner the repo depends on, from `package.json`; vitest first when both are listed. */
export function detectRunner(root: string): Runner | null {
  let pkg: Record<string, Record<string, string> | undefined>;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as typeof pkg;
  } catch {
    return null;
  }
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  if ("vitest" in deps) { return "vitest"; }
  if ("jest" in deps) { return "jest"; }
  return null;
}

interface RunnerJson {
  testResults?: Array<{
    name: string;
    message?: string;
    assertionResults?: Array<{ ancestorTitles?: Array<string>; title: string; status: string; duration?: number | null; failureMessages?: Array<string> }>;
  }>;
}

const STATUS: Record<string, TestStatus> = { passed: "passed", failed: "failed" };

/**
 * Results keyed by test id (`<file> > <describe> > ... > <it>`, the id the extractor uses).
 * vitest's `json` reporter and jest's `--json` write the same shape. Skipped, pending and
 * todo tests are "skipped". A file that failed to load has no assertion results; its
 * error is kept under `failedFiles`.
 */
export function parseRunnerJson(root: string, json: RunnerJson, runner: Runner, ranAt: string): TestResults {
  const results: TestResults["results"] = {};
  const failedFiles: TestResults["failedFiles"] = {};
  for (const file of json.testResults ?? []) {
    const rel = path.relative(root, file.name).split(path.sep).join("/");
    const assertions = file.assertionResults ?? [];
    if (assertions.length === 0 && file.message) { failedFiles[rel] = file.message.slice(0, 2000); }
    for (const a of assertions) {
      const id = [rel, ...(a.ancestorTitles ?? []), a.title].join(" > ");
      const status = STATUS[a.status] ?? "skipped";
      const message = a.failureMessages?.join("\n").slice(0, 2000);
      results[id] = { status, ...(a.duration !== null && a.duration !== undefined ? { ms: Math.round(a.duration) } : {}), ...(status === "failed" && message ? { message } : {}) };
    }
  }
  return { ranAt, runner, results, failedFiles };
}

export function readTestResults(root: string): TestResults | null {
  try {
    return JSON.parse(fs.readFileSync(testResultsFile(root), "utf8")) as TestResults;
  } catch {
    return null;
  }
}

/**
 * Run the repo's tests with JSON output and write `.streams/test-results.json`. The runner's
 * own output goes to this process's stderr. Resolves to the results, or rejects when the
 * runner wrote no JSON (it was not found, or crashed before reporting).
 */
export async function runTests(root: string, runner: Runner, extraArgs: Array<string> = []): Promise<{ results: TestResults; exitCode: number }> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-test-"));
  const out = path.join(tmp, "results.json");
  const args =
    runner === "vitest"
      ? ["vitest", "run", "--reporter=default", "--reporter=json", `--outputFile.json=${out}`, ...extraArgs]
      : ["jest", "--json", `--outputFile=${out}`, ...extraArgs];
  const ranAt = new Date().toISOString();
  const exitCode = await new Promise<number>((resolve, reject) => {
    const child = spawn("npx", ["--no-install", ...args], { cwd: root, stdio: ["ignore", process.stderr, process.stderr] });
    child.on("error", reject);
    child.on("close", (code) => resolve(code ?? 1));
  });
  try {
    if (!fs.existsSync(out)) { throw new Error(`${runner} exited with ${exitCode} and wrote no JSON results`); }
    const results = parseRunnerJson(root, JSON.parse(fs.readFileSync(out, "utf8")) as RunnerJson, runner, ranAt);
    fs.mkdirSync(path.dirname(testResultsFile(root)), { recursive: true });
    fs.writeFileSync(testResultsFile(root), JSON.stringify(results, null, 2) + "\n");
    return { results, exitCode };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
