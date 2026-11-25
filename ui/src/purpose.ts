import { filesUnder, summarizedModules } from "../../src/modules.ts";
import type { Tree } from "../../src/modules.ts";
import { FILE_KEY } from "../../src/server/api.ts";
import type { Summary, SummaryState } from "../../src/server/api.ts";

/** One target's purpose as the UI shows it. Target ids are the ones in `SummaryState.pending`. */
export interface Purpose {
  target: string;
  text: string | null;
  status: Summary["status"] | null;
  /** Waiting for the worker: no purpose yet, or its code changed since it was written. */
  queued: boolean;
  /** Overridden by the user, and the code changed since. */
  stale: boolean;
}

export interface PurposeIndex {
  fn(id: string): Purpose;
  file(source: string): Purpose;
  module(path: string): Purpose;
  worker: SummaryState["worker"];
  error?: string;
  pending: number;
  stale: number;
}

/**
 * Look up purposes by function id (`a/b.ts#fn`), file source, or module path. A folder
 * with one file has no purpose of its own; `module()` returns that file's purpose.
 */
export function purposeIndex(tree: Tree, state: SummaryState): PurposeIndex {
  const contracts = [...tree.contracts.values()];
  const bySource = new Map(contracts.map((c) => [c.source, c]));
  const modules = new Set(summarizedModules(tree));
  const pending = new Set(state.pending);
  const stale = new Set(state.stale);
  const make = (target: string, s: Summary | undefined): Purpose => ({
    target,
    text: s?.text ?? null,
    status: s?.status ?? null,
    queued: pending.has(target),
    stale: stale.has(target),
  });
  return {
    fn(id) {
      const i = id.lastIndexOf("#");
      return make(`fn:${id}`, bySource.get(id.slice(0, i))?.summaries?.[id.slice(i + 1)]);
    },
    file: (source) => make(`file:${source}`, bySource.get(source)?.summaries?.[FILE_KEY]),
    module(path) {
      if (modules.has(path)) { return make(`mod:${path}`, state.modules[path]); }
      const [only] = filesUnder(tree, path);
      const contract = only === undefined ? undefined : tree.contracts.get(only);
      if (!contract) { throw new Error(`expected a contract under module ${path}`); }
      return this.file(contract.source);
    },
    worker: state.worker,
    error: state.error,
    pending: state.pending.length,
    stale: state.stale.length,
  };
}

/** Whether the worker can write a purpose that is dropped or queued now. */
export const workerCanWrite = (worker: SummaryState["worker"]) => worker === "idle" || worker === "running" || worker === "error";
