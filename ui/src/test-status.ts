import type { TestResults, TestStatus } from "../../src/server/api.ts";

/** A test id's result in the last `patchbay test` run, or "not run" (SPEC §6). */
export type Outcome = TestStatus | "not run";

export function outcome(results: TestResults | null, id: string): Outcome {
  return results?.results[id]?.status ?? "not run";
}

export const OUTCOME_MARK: Record<Outcome, string> = { passed: "✓", failed: "✗", skipped: "–", "not run": "·" };

/** Counts of each outcome over `ids`, and the failed ids with their messages. */
export function tally(results: TestResults | null, ids: Array<string>) {
  const counts: Record<Outcome, number> = { passed: 0, failed: 0, skipped: 0, "not run": 0 };
  const failed: Array<string> = [];
  for (const id of ids) {
    const o = outcome(results, id);
    counts[o]++;
    if (o === "failed") {
      const message = results?.results[id]?.message;
      failed.push(`✗ ${id}${message ? `\n  ${message.split("\n")[0]}` : ""}`);
    }
  }
  return { counts, failed };
}

/** "Last run 3 min ago (vitest)", for tooltips. */
export function ranLabel(results: TestResults | null): string {
  if (!results) { return "patchbay test has not run"; }
  const min = Math.round((Date.now() - Date.parse(results.ranAt)) / 60_000);
  const ago = min < 1 ? "just now" : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.round(min / 60)} h ago` : `${Math.round(min / 1440)} d ago`;
  return `Last patchbay test run: ${ago} (${results.runner})`;
}
