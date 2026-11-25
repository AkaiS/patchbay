import fs from "node:fs";
import { extract } from "./extract/index.ts";
import { TOPOLOGY_DIR, writeTopology } from "./topology/write.ts";

export const SKIP_SEGMENTS = new Set(["node_modules", ".git", "dist", "build", "out", "coverage"]);
const CONFIG_FILES = new Set(["tsconfig.json", "package.json", "pnpm-workspace.yaml"]);

/**
 * Whether a change to `rel` (path relative to the repo root, `/`-separated) can change
 * the extraction: TypeScript sources and declarations, the configs that decide module
 * resolution, and `.topology/effects.toml`. Patchbay's own writes to `.topology/` are not,
 * except Intent Nodes and the active request, so the canvas shows a request started
 * from the command line.
 */
export function isRelevant(rel: string): boolean {
  if (rel === `${TOPOLOGY_DIR}/effects.toml`) { return true; }
  if (rel.startsWith(`${TOPOLOGY_DIR}/intent/`) && rel.endsWith(".md")) { return true; }
  if (rel === `${TOPOLOGY_DIR}/.streams/active-request.json`) { return true; }
  if (rel === `${TOPOLOGY_DIR}/.streams/test-results.json`) { return true; }
  if (rel === `${TOPOLOGY_DIR}/.streams/agent-diffs.json`) { return true; }
  const parts = rel.split("/");
  if (parts.some((p) => SKIP_SEGMENTS.has(p) || p === TOPOLOGY_DIR)) { return false; }
  const base = parts[parts.length - 1];
  // Markdown: an Intent Node's `source` doc (SPEC.md, say) is shown in the Intent tab.
  return /\.(c|m)?tsx?$/.test(base) || /\.md$/.test(base) || CONFIG_FILES.has(base);
}

export interface RefreshResult {
  ms: number;
  /** Contract ids whose contract file changed. */
  changed: Array<string>;
}

/**
 * Re-run the extractor over the whole repo and rewrite `.topology/`. A full run takes
 * about 1 s on a 100-file repo, so there is no per-file incremental extraction yet.
 * Never seeds authored fields (see `WriteOptions.seed`).
 */
export function refresh(root: string): RefreshResult {
  const started = performance.now();
  const summary = writeTopology(extract(root), { seed: false });
  return { ms: Math.round(performance.now() - started), changed: summary.changed };
}

export interface WatchHandlers {
  onStart(): void;
  onDone(result: RefreshResult): void;
  onError(err: unknown): void;
  /** Called with every changed path (repo-relative, `/`-separated), relevant or not. */
  onFile?(rel: string): void;
}

/**
 * Watch `root` and call `refresh` after relevant changes settle for `debounceMs`.
 * At most one refresh runs at a time; changes during a run cause one more run after it.
 */
export function watchRepo(root: string, handlers: WatchHandlers, debounceMs = 200): { close(): void } {
  let timer: NodeJS.Timeout | undefined;
  let running = false;
  let pending = false;

  const run = () => {
    if (running) {
      pending = true;
      return;
    }
    running = true;
    handlers.onStart();
    try {
      handlers.onDone(refresh(root));
    } catch (err) {
      handlers.onError(err);
    } finally {
      running = false;
      if (pending) {
        pending = false;
        schedule();
      }
    }
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(run, debounceMs);
  };

  const watcher = fs.watch(root, { recursive: true }, (_event, filename) => {
    if (!filename) { return; }
    const rel = filename.toString().split(/[\\/]/).join("/");
    handlers.onFile?.(rel);
    if (isRelevant(rel)) { schedule(); }
  });
  return {
    close() {
      clearTimeout(timer);
      watcher.close();
    },
  };
}
