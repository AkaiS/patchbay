import fs from "node:fs";
import path from "node:path";
import type { UsageTotals } from "./server/api.ts";
import { TOPOLOGY_DIR } from "./topology/write.ts";

/** Tokens and time for one purpose call, as Claude Code reported them. */
export interface CallUsage {
  model: string;
  /** Input tokens not read from or written to the prompt cache. */
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
  /** Claude Code's estimate of what the call would cost at API prices. A subscription is not billed this. */
  cost_usd: number;
  duration_ms: number;
}

/** One line of `.topology/.streams/summary-usage.jsonl`. */
export interface UsageRecord extends CallUsage {
  at: string;
  target: string;
  kind: "function" | "file" | "module";
}

function usagePath(root: string): string {
  return path.join(root, TOPOLOGY_DIR, ".streams", "summary-usage.jsonl");
}

/** Append one call's usage. The file is under `.streams/`, so it is not committed. */
export function appendUsage(root: string, record: UsageRecord): void {
  const file = usagePath(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(record) + "\n");
}

export function readUsage(root: string): Array<UsageRecord> {
  try {
    return fs
      .readFileSync(usagePath(root), "utf8")
      .split("\n")
      .filter(Boolean)
      .flatMap((line) => {
        try {
          return [JSON.parse(line) as UsageRecord];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
}

const empty = () => ({ calls: 0, input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cost_usd: 0, duration_ms: 0 });

/** Totals over every recorded call, overall and by target kind. */
export function usageTotals(records: Array<UsageRecord>): UsageTotals {
  const all = empty();
  const byKind: UsageTotals["by_kind"] = {};
  for (const r of records) {
    for (const t of [all, (byKind[r.kind] ??= empty())]) {
      t.calls++;
      t.input_tokens += r.input_tokens;
      t.output_tokens += r.output_tokens;
      t.cache_read_input_tokens += r.cache_read_input_tokens;
      t.cache_creation_input_tokens += r.cache_creation_input_tokens;
      t.cost_usd += r.cost_usd;
      t.duration_ms += r.duration_ms;
    }
  }
  return { ...all, by_kind: byKind, since: records[0]?.at };
}
