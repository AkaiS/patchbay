import { Handle, Position } from "@xyflow/react";
import type { Node, NodeProps } from "@xyflow/react";
import { memo, useState } from "react";
import type { MouseEvent } from "react";
import type { StagedDiff } from "../../src/drift.ts";
import type { ContractDoc, Summary } from "../../src/server/api.ts";
import type { Effect, FunctionContract } from "../../src/types.ts";
import { ranLabel, tally } from "./test-status.ts";
import { useCanvas } from "./canvas-context.ts";
import type { CrossLink, LinkVia } from "./intent-tree.ts";
import { EffectChips, MiniEffects } from "./effects.tsx";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Purpose, PurposeIndex } from "./purpose.ts";
import { functionStatus } from "../../src/modules.ts";
import type { DirStats, FunctionRef, FunctionStatus, InterfaceEntry, ModuleContract } from "../../src/modules.ts";

export const CARD_WIDTH = 320;
const MAX_ROWS = 6;
const ROW_H = 22;
const EXTRA_LINE_H = 18;
/** Diff lines shown on a card; the rest are listed in the Staged drawer. */
const MAX_DIFF_LINES = 5;
const DIFF_HEAD_H = 30;
const DIFF_LINE_H = 22;
/** Two lines of purpose text. Always reserved, so a purpose arriving never moves a card's contents. */
const PURPOSE_H = 40;

/** Staged and broken diffs of one card, as the card shows them. */
export type CardDrift = {
  staged: Array<StagedDiff>;
  broken: Array<StagedDiff>;
};

function driftHeight(d: CardDrift): number {
  const lines = d.staged.length + d.broken.length;
  if (lines === 0) { return 0; }
  return DIFF_HEAD_H + Math.min(lines, MAX_DIFF_LINES) * DIFF_LINE_H + (lines > MAX_DIFF_LINES ? EXTRA_LINE_H : 0);
}

/** One function on a card: `name(params) → returns` plus its own effects. */
export type FnRow = {
  id: string;
  name: string;
  params: string;
  returns: string;
  effects: Array<Effect>;
  status: FunctionStatus | "class" | "value";
  purpose?: string;
};

export type FileCardModel = {
  contract: ContractDoc;
  purpose?: Purpose;
  dirLabel: string;
  folderLabel: string;
  parent: string | null;
  rows: Array<FnRow>;
  /** Rows not shown, e.g. private helpers past MAX_ROWS. */
  hiddenRows: number;
  privateCount: number;
  typeNames: Array<string>;
  drift: CardDrift;
  height: number;
};

export type DirCardModel = {
  label: string;
  purpose?: Purpose;
  path: string;
  parent: string | null;
  stats: DirStats;
  rows: Array<FnRow>;
  hiddenRows: number;
  /** Entries imported from outside the folder. When 0, `rows` are the index file's exports. */
  interfaceCount: number;
  internalCount: number;
  /** Staged and broken diffs on files under the folder. */
  driftCount: { staged: number; broken: number; files: number };
  height: number;
};

export type FrameModel = {
  label: string;
  path: string;
  parent: string | null;
  interfaceNames: Array<string>;
  /** Index-file exports, shown when nothing in the repo imports from the folder. */
  entryNames: Array<string>;
  internalCount: number;
  files: number;
  /** The folder's purpose; the one-line header shows it as a tooltip. */
  purpose?: string;
};

// Type aliases: React Flow requires node data to be assignable to Record<string, unknown>.
export type FileNode = Node<FileCardModel, "file">;
export type DirNode = Node<DirCardModel, "dir">;
export type FrameNode = Node<FrameModel, "frame">;

function rowOf(fn: FunctionContract, id: string, status: FnRow["status"], purposes?: PurposeIndex): FnRow {
  return {
    id,
    name: fn.name,
    params: fn.params.map((p) => p.name + (p.optional ? "?" : "")).join(", "),
    returns: fn.returns,
    effects: fn.side_effects,
    status,
    purpose: purposes?.fn(id).text ?? undefined,
  };
}

const STATUS_ORDER: Record<FnRow["status"], number> = { interface: 0, class: 1, value: 1, exported: 2, private: 3 };

export function fileCardModel(
  contract: ContractDoc,
  dirLabel: string,
  folderLabel: string,
  parent: string | null,
  fns: Map<string, FunctionRef>,
  module: ModuleContract,
  drift: CardDrift = { staged: [], broken: [] },
  purposes?: PurposeIndex,
): FileCardModel {
  const all = contract.derived.functions
    .map((fn) => {
      const id = `${contract.source}#${fn.name}`;
      const ref = fns.get(id);
      if (!ref) { throw new Error(`expected ${id} in the function index`); }
      return rowOf(fn, id, functionStatus(module, ref), purposes);
    })
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
  const privateCount = all.filter((r) => r.status === "private").length;
  // Show public rows first; private helpers fill the remaining slots.
  const rows = all.slice(0, MAX_ROWS);
  const typeNames = contract.derived.exports
    .filter((e) => (e.kind === "type" || e.kind === "interface" || e.kind === "enum") && !e.reexported_from)
    .map((e) => e.name);
  const hiddenRows = all.length - rows.length;
  const height =
    150 +
    PURPOSE_H +
    Math.max(rows.length, 1) * ROW_H +
    (hiddenRows > 0 ? EXTRA_LINE_H : 0) +
    (typeNames.length > 0 ? EXTRA_LINE_H : 0) +
    driftHeight(drift);
  return {
    contract,
    purpose: purposes?.file(contract.source),
    dirLabel,
    folderLabel,
    parent,
    rows,
    hiddenRows,
    privateCount,
    typeNames,
    drift,
    height,
  };
}

export function dirCardModel(
  label: string,
  path: string,
  parent: string | null,
  stats: DirStats,
  module: ModuleContract,
  driftCount: DirCardModel["driftCount"] = { staged: 0, broken: 0, files: 0 },
  purposes?: PurposeIndex,
): DirCardModel {
  const all =
    module.interface.length > 0
      ? module.interface.map((e: InterfaceEntry): FnRow =>
          e.fn
            ? rowOf(e.fn, e.id, "interface", purposes)
            : { id: e.id, name: e.name, params: "", returns: e.kind, effects: [], status: (e.kind === "class" ? "class" : "value") },
        )
      : module.entryExports.map((r) => rowOf(r.fn, r.id, "exported", purposes));
  const rows = all.slice(0, MAX_ROWS);
  const hiddenRows = all.length - rows.length;
  const height =
    178 +
    PURPOSE_H +
    Math.max(rows.length, 1) * ROW_H +
    (hiddenRows > 0 ? EXTRA_LINE_H : 0) +
    (module.interface.length === 0 && rows.length > 0 ? EXTRA_LINE_H : 0) +
    (driftCount.files > 0 ? EXTRA_LINE_H : 0);
  return {
    label,
    purpose: purposes?.module(path),
    path,
    parent,
    stats,
    rows,
    hiddenRows,
    interfaceCount: module.interface.length,
    internalCount: module.internal.length - module.entryExports.length,
    driftCount,
    height,
  };
}

function useCardClass(id: string, kind: string): string {
  const { spot, selected, intentFocus, subgraphCore } = useCanvas();
  return [
    "card",
    `card-${kind}`,
    ((spot && !spot.nodes.has(id)) || (intentFocus && !intentFocus.nodes.has(id))) && "is-dimmed",
    spot && spot.nodes.has(id) && "is-spotlit",
    intentFocus && intentFocus.nodes.has(id) && "is-focused",
    selected.has(id) && "is-selected",
    subgraphCore && !subgraphCore.has(id) && "is-context",
  ]
    .filter(Boolean)
    .join(" ");
}

function stop(fn: () => void) {
  return (e: MouseEvent) => {
    e.stopPropagation();
    fn();
  };
}

const STATUS_TITLE: Record<FnRow["status"], string> = {
  interface: "In this folder's interface: code outside the folder imports it",
  exported: "Exported, but only used inside this folder",
  private: "Not exported",
  class: "Class in this folder's interface",
  value: "Value or type in this folder's interface",
};

const PURPOSE_CHIP: Record<Summary["status"], string> = {
  unreviewed: "Written by a model; not reviewed yet",
  confirmed: "Written by a model; you confirmed it",
  overridden: "Written by you",
};

/** The card's purpose, two lines at most. Open the drawer to confirm or edit it. */
function PurposeLine({ p }: { p?: Purpose }) {
  if (!p?.text) {
    return <div className="purpose is-empty">{p?.queued ? "purpose queued…" : "no purpose"}</div>;
  }
  const note = p.stale ? "Your text; the code changed since you wrote it" : p.status === null ? undefined : PURPOSE_CHIP[p.status];
  return (
    <div className={`purpose is-${p.status}${p.stale ? " is-stale" : ""}${p.queued ? " is-queued" : ""}`} title={`${p.text}\n\n${note}${p.queued ? " · update queued" : ""}`}>
      {p.text}
    </div>
  );
}

function Rows({ rows }: { rows: Array<FnRow> }) {
  const ctx = useCanvas();
  return (
    <ul className="fn-rows nodrag">
      {rows.map((r) => (
        <li
          key={r.id}
          className={`fn-row is-${r.status}`}
          title={`${r.purpose ? r.purpose + "\n\n" : ""}${STATUS_TITLE[r.status]}. Click for the full contract.`}
          onClick={stop(() => ctx.openFunction(r.id))}
        >
          <span className="fn-sig">
            <span className="fn-name">{r.name}</span>
            {r.status !== "class" && r.status !== "value" && <span className="fn-params">({r.params})</span>}
            <span className="fn-arrow">→</span>
            <span className="fn-ret">{r.returns}</span>
          </span>
          <MiniEffects effects={r.effects} />
        </li>
      ))}
    </ul>
  );
}

function Actions({ id, parent, expand, raw }: { id: string; parent: string | null; expand?: { path: string; files: number }; raw?: { contractId: string; source: string } }) {
  const ctx = useCanvas();
  return (
    <div className="card-actions nodrag">
      {expand && (
        <Button variant="outline" size="xs" className="h-5 flex-none px-1.5 text-[11px] font-normal text-muted-foreground" onClick={stop(() => ctx.expand(expand.path))} title="Show the files and folders inside">
          Expand ({expand.files})
        </Button>
      )}
      {expand && (
        <Button variant="outline" size="xs" className="h-5 flex-none px-1.5 text-[11px] font-normal text-muted-foreground" onClick={stop(() => ctx.openModule(expand.path))} title="Module contract: interface, internal functions and who uses them">
          Contract
        </Button>
      )}
      {raw && (
        <Button variant="outline" size="xs" className="h-5 flex-none px-1.5 text-[11px] font-normal text-muted-foreground" onClick={stop(() => ctx.raw(raw.contractId, raw.source))} title="View the contract file and source">
          Raw
        </Button>
      )}
      <Button variant="outline" size="xs" className="h-5 flex-none px-1.5 text-[11px] font-normal text-muted-foreground" onClick={stop(() => ctx.neighbors(id))} title="Add every card one edge away to the selection">
        Neighbors
      </Button>
      {parent && (
        <Button variant="outline" size="xs" className="h-5 flex-none px-1.5 text-[11px] font-normal text-muted-foreground" onClick={stop(() => ctx.collapse(parent))} title="Collapse the folder this card is in">
          Collapse ↑
        </Button>
      )}
    </div>
  );
}

/**
 * `effect · persist`, `effect · file` (top-level code), `export`, `test · inv-x`, or for a
 * diff an agent proposed through `stage_diff`, `agent · intent` and so on.
 */
export function diffLabel(d: StagedDiff): string {
  if (d.source === "agent") { return d.field === "effects_declared" ? `agent · effect · ${d.unit ?? "(file)"}` : `agent · ${d.field}`; }
  if (d.field === "exports_declared") { return "export"; }
  if (d.field === "enforced_by") { return `test · ${d.unit}`; }
  return d.unit === undefined || d.unit === "(file)" ? "effect · file" : `effect · ${d.unit}`;
}

export function diffTitle(d: StagedDiff, broken: boolean): string {
  if (d.source === "agent") {
    const change = d.op === "add" ? `adds ${d.value} to` : `removes ${d.value} from`;
    const where = d.field === "effects_declared" ? `the declared effects of ${d.unit === "(file)" ? "the file" : d.unit}` : d.field;
    return `Proposed by an agent: Accept ${change} ${where}; Revert discards the proposal.\nWhy: ${d.rationale ?? "(no rationale)"}`;
  }
  if (d.field === "enforced_by") {
    const renamed = d.candidates?.length ? ` Tests in the same file that no invariant lists: ${d.candidates.join("; ")}.` : "";
    return broken
      ? `Reverted. ${d.unit} lists ${d.value} in enforced_by, and no test has that id, so the invariant is not enforced by it. Accept to remove it.${renamed}`
      : `No test has the id ${d.value}: it was renamed or deleted. Accept removes it from ${d.unit}'s enforced_by; Revert keeps it.${renamed}`;
  }
  const what =
    d.field === "effects_declared"
      ? d.unit === "(file)"
        ? "the file's declared effects (top-level code and exported values)"
        : `the declared effects of ${d.unit}`
      : "exports_declared";
  if (broken) {
    return d.op === "add"
      ? `Reverted. The code has ${d.value}, which ${what} does not allow, so the code breaks its contract. Accept to allow it.`
      : `Reverted. ${what} lists ${d.value}, which the code no longer has. Accept to remove it.`;
  }
  return d.op === "add"
    ? `The code now has ${d.value}. Accept adds it to ${what}; Revert keeps ${what} as it is.`
    : `The code no longer has ${d.value}. Accept removes it from ${what}; Revert keeps it.`;
}

/**
 * The request a diff came from, as a colored dot: diffs with the same color came from the
 * same request. Click it to highlight every diff from that request; click again to clear.
 */
export function RequestDot({ request }: { request: string | null | undefined }) {
  const ctx = useCanvas();
  const r = ctx.requestOf(request);
  if (!request || !r) {
    return <span className="request-dot is-none" title="Not linked to a request: first seen while none was active" />;
  }
  const on = ctx.intentFocus?.id === request;
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-pressed={on}
      className={cn("request-dot size-[9px] rounded-full border-0 p-0", on && "shadow-[0_0_0_2px_var(--panel),0_0_0_3.5px_var(--foreground)]")}
      style={{ background: r.color }}
      onClick={stop(() => ctx.focusIntent(on ? null : request))}
      title={`From request: ${r.title}\n${on ? "Click to stop highlighting" : "Click to highlight every diff from this request"}`}
    />
  );
}

/** Staged diffs on a card: + / − lines with Accept (✓) and Revert (↺), and Accept all. */
function DiffBlock({ drift }: { drift: CardDrift }) {
  const ctx = useCanvas();
  const all = [...drift.staged.map((d) => ({ d, broken: false })), ...drift.broken.map((d) => ({ d, broken: true }))];
  if (all.length === 0) { return null; }
  // With an intent focus, its diffs come first so they are not hidden behind "+N more".
  const focus = ctx.intentFocus;
  const lines = focus ? [...all.filter((l) => focus.diffs.has(l.d.id)), ...all.filter((l) => !focus.diffs.has(l.d.id))] : all;
  const shown = lines.slice(0, MAX_DIFF_LINES);
  return (
    <div className="diffs nodrag">
      <div className="diffs-head">
        <span>
          {drift.staged.length > 0 && <>{drift.staged.length} staged</>}
          {drift.staged.length > 0 && drift.broken.length > 0 && " · "}
          {drift.broken.length > 0 && <span className="diff-broken-label">{drift.broken.length} breaks contract</span>}
        </span>
        {drift.staged.length > 1 && (
          <Button variant="outline" size="xs" className="h-5 px-1.5 text-[11px] font-normal text-muted-foreground" onClick={stop(() => ctx.accept(drift.staged.map((d) => d.id)))} title="Accept every staged diff on this card">
            Accept all
          </Button>
        )}
      </div>
      {shown.map(({ d, broken }) => (
        <div
          key={d.id}
          className={`diff-line is-${d.op}${broken ? " is-broken" : ""}${focus ? (focus.diffs.has(d.id) ? " is-focused" : " is-dimmed") : ""}`}
          title={diffTitle(d, broken) + (d.cause ? `\nCaused by: ${d.cause.path.join(" → ")}` : "")}
        >
          <RequestDot request={d.request} />
          <span className="diff-sign">{broken ? "✕" : d.op === "add" ? "+" : "−"}</span>
          <span className="diff-field">{diffLabel(d)}</span>
          <span className="diff-value">{d.value}</span>
          <Button variant="outline" size="icon-xs" className="h-[18px] w-5 flex-none text-[11px] text-muted-foreground" onClick={stop(() => ctx.accept([d.id]))} title="Accept: write this change into the contract">
            ✓
          </Button>
          {!broken && (
            <Button variant="outline" size="icon-xs" className="h-[18px] w-5 flex-none text-[11px] text-muted-foreground" onClick={stop(() => ctx.revert([d.id]))} title="Revert: keep the contract as it is">
              ↺
            </Button>
          )}
        </div>
      ))}
      {lines.length > shown.length && (
        <Button
          variant="ghost"
          size="xs"
          className="more h-[18px] w-full justify-start rounded-none px-2 text-left text-[11px] font-normal text-(--faint) hover:bg-transparent hover:text-foreground dark:hover:bg-transparent"
          onClick={stop(() => ctx.showStaged())}
        >
          +{lines.length - shown.length} more in Staged
        </Button>
      )}
    </div>
  );
}

const KIND_WORD: Record<string, [string, string]> = {
  prd: ["PRD", "PRDs"],
  adr: ["ADR", "ADRs"],
  ticket: ["ticket", "tickets"],
  issue: ["issue", "issues"],
  invariant: ["invariant", "invariants"],
  request: ["request", "requests"],
};
const VIA_WORD: Record<LinkVia, string> = { intent: "for", invariant: "constrained by", request: "from" };

/**
 * Cross-layer badges (SPEC §4.1): "constrained by 2 ADRs", "for 1 ticket", "from 1 request".
 * One badge per link reason and Intent Node kind. Clicking a badge with one node switches
 * to the Intent tab and centers it; with several, it lists them to pick from.
 */
function LinkBadges({ contractIds }: { contractIds: Array<string> }) {
  const { links, showIntent } = useCanvas();
  const [open, setOpen] = useState<string | null>(null);
  // A folder's badges are its files' links, each Intent Node counted once per reason.
  const groups = new Map<string, Array<CrossLink>>();
  for (const l of contractIds.flatMap(links)) {
    const k = `${l.via}:${l.node.kind}`;
    const list = groups.get(k) ?? [];
    if (!list.some((x) => x.node.id === l.node.id)) { groups.set(k, [...list, l]); }
  }
  if (groups.size === 0) { return null; }
  return (
    <span className="link-badges">
      {[...groups].map(([k, ls]) => {
        const [one, many] = KIND_WORD[ls[0].node.kind] ?? [ls[0].node.kind, ls[0].node.kind];
        return (
          <span key={k} className="link-badge-wrap">
            <Button
              variant="outline"
              size="xs"
              className={cn(
                "h-auto rounded-full border-(--border-strong) bg-transparent px-1.5 py-0 text-[10px] font-normal text-muted-foreground hover:border-primary hover:bg-transparent dark:border-(--border-strong) dark:bg-transparent dark:hover:bg-transparent",
                `via-${ls[0].via}`,
              )}
              title={ls.map((l) => l.node.title).join("\n")}
              onClick={stop(() => (ls.length === 1 ? showIntent(ls[0].node.id) : setOpen(open === k ? null : k)))}
            >
              {VIA_WORD[ls[0].via]} {ls.length} {ls.length === 1 ? one : many}
            </Button>
            {open === k && (
              <span className="link-menu nodrag nowheel">
                {ls.map((l) => (
                  <Button
                    key={l.node.id}
                    variant="ghost"
                    size="xs"
                    className="h-auto w-full justify-start rounded-sm px-1.5 py-[3px] text-left text-[11px] font-normal"
                    onClick={stop(() => showIntent(l.node.id))}
                  >
                    {l.node.title}
                  </Button>
                ))}
              </span>
            )}
          </span>
        );
      })}
    </span>
  );
}

/** A folder's tests: every test id of the files under it, against the last run. */
function DirTestsFoot({ path }: { path: string }) {
  const ctx = useCanvas();
  const tests = [...new Set(ctx.filesUnder(path).flatMap((id) => ctx.contract(id)?.derived.tests ?? []))];
  return <TestsFoot tests={tests} />;
}

/** "12 tests · 1 failed", from the last `patchbay test` run (SPEC §6). */
function TestsFoot({ tests }: { tests: Array<string> }) {
  const { testResults } = useCanvas();
  if (tests.length === 0) { return <span className="warn">no tests</span>; }
  const { counts, failed } = tally(testResults, tests);
  const parts = [
    counts.failed && <span key="f" className="test-failed">{counts.failed} failed</span>,
    testResults && counts.failed === 0 && counts.passed === tests.length && <span key="p" className="test-passed">all passed</span>,
    testResults && counts["not run"] > 0 && <span key="n">{counts["not run"]} not run</span>,
  ].filter(Boolean);
  return (
    <span title={[ranLabel(testResults), ...failed].join("\n")}>
      {tests.length} tests
      {parts.map((p, i) => (
        <span key={i}> · {p}</span>
      ))}
    </span>
  );
}

export const FileCard = memo(function FileCard({ id, data }: NodeProps<FileNode>) {
  const { contract: c, dirLabel, folderLabel } = data;
  const d = c.derived;
  const base = c.source.slice(c.source.lastIndexOf("/") + 1);
  // `index.ts` alone says nothing; prefix it with its folder.
  const name = /^index\.[cm]?tsx?$/.test(base) && folderLabel ? `${folderLabel}/${base}` : base;
  return (
    <div className={useCardClass(id, "file")} style={{ height: data.height }}>
      <Handle type="target" position={Position.Left} />
      <div className="card-head">
        <span className="card-title">
          {c.locked && (
            <span className="card-lock" title="Locked: agents edit this file only after a contract change on it is committed (SPEC §3.1)">
              🔒{" "}
            </span>
          )}
          {c.title || name}
        </span>
        <span className="card-path" title={c.source}>
          {dirLabel}
        </span>
      </div>
      <PurposeLine p={data.purpose} />
      {data.rows.length > 0 ? (
        <Rows rows={data.rows} />
      ) : d.exports.some((e) => e.reexported_from) ? (
        <div className="more" title={d.exports.map((e) => e.name).join(", ")}>
          re-exports: {d.exports.filter((e) => e.reexported_from).map((e) => e.name).join(", ")}
        </div>
      ) : (
        <div className="more">no functions</div>
      )}
      {data.hiddenRows > 0 && <div className="more">+{data.hiddenRows} more ({data.privateCount} private in total)</div>}
      {data.typeNames.length > 0 && (
        <div className="more" title={data.typeNames.join(", ")}>
          types: {data.typeNames.join(", ")}
        </div>
      )}
      <DiffBlock drift={data.drift} />
      <div className="card-chips">
        <EffectChips effects={d.side_effects} />
      </div>
      <div className="card-foot">
        <TestsFoot tests={d.tests} />
        <LinkBadges contractIds={[c.id]} />
        {d.state_types.length > 0 && <span>{d.state_types.length} state types</span>}
      </div>
      <Actions id={id} parent={data.parent} raw={{ contractId: c.id, source: c.source }} />
      <Handle type="source" position={Position.Right} />
    </div>
  );
});

export const DirCard = memo(function DirCard({ id, data }: NodeProps<DirNode>) {
  const { stats } = data;
  return (
    <div className={useCardClass(id, "dir")} style={{ height: data.height }}>
      <Handle type="target" position={Position.Left} />
      <div className="card-head">
        <span className="card-title">
          <span className="folder">▸</span> {data.label}/
        </span>
        <span className="card-path">{data.path}</span>
      </div>
      <PurposeLine p={data.purpose} />
      <div className="module-summary">
        <span className="iface-count">interface {data.interfaceCount}</span>
        <span>
          · {data.internalCount} internal functions · {stats.files} files
        </span>
      </div>
      {data.interfaceCount === 0 && data.rows.length > 0 && (
        <div className="more">No in-repo callers. Exported from its index file:</div>
      )}
      {data.rows.length > 0 ? (
        <Rows rows={data.rows} />
      ) : (
        <div className="more">No interface: nothing outside this folder imports from it.</div>
      )}
      {data.hiddenRows > 0 && <div className="more">+{data.hiddenRows} more in the interface</div>}
      {data.driftCount.files > 0 && (
        <div className="more drift-count" title="Staged diffs on files in this folder. Expand to review them.">
          {data.driftCount.staged > 0 && `${data.driftCount.staged} staged`}
          {data.driftCount.staged > 0 && data.driftCount.broken > 0 && " · "}
          {data.driftCount.broken > 0 && `${data.driftCount.broken} breaks contract`} in {data.driftCount.files}{" "}
          {data.driftCount.files === 1 ? "file" : "files"}
        </div>
      )}
      <div className="card-chips">
        <EffectChips effects={stats.sideEffects} />
      </div>
      <div className="card-foot">
        <DirTestsFoot path={data.path} />
        {stats.untested > 0 && <span className="warn">{stats.untested} files untested</span>}
        <LinkBadges contractIds={useCanvas().filesUnder(data.path)} />
      </div>
      <Actions id={id} parent={data.parent} expand={{ path: data.path, files: stats.files }} />
      <Handle type="source" position={Position.Right} />
    </div>
  );
});

/** Frame drawn behind an open folder's cards. Its header states the folder's interface. */
export const FrameCard = memo(function FrameCard({ data }: NodeProps<FrameNode>) {
  const ctx = useCanvas();
  const shown = data.interfaceNames.slice(0, 6);
  return (
    <div className="frame">
      <div className="frame-head nodrag">
        <span className="frame-title" title={data.purpose ?? "No purpose yet"}>
          {data.label}/
        </span>
        <Button
          variant="link"
          className="block h-auto min-w-0 truncate p-0 font-mono text-[11.5px] font-normal text-foreground"
          onClick={stop(() => ctx.openModule(data.path))}
          title="Open the module contract"
        >
          {data.interfaceNames.length > 0 ? (
            <>
              interface: {shown.join(", ")}
              {data.interfaceNames.length > shown.length && ` +${data.interfaceNames.length - shown.length}`}
            </>
          ) : data.entryNames.length > 0 ? (
            <>no in-repo callers · exports: {data.entryNames.slice(0, 6).join(", ")}</>
          ) : (
            "no interface"
          )}
        </Button>
        <span className="muted">· {data.internalCount} internal</span>
        {data.parent !== undefined && (
          <Button variant="outline" size="xs" className="ml-auto h-5 px-2 text-[11px] font-normal text-muted-foreground" onClick={stop(() => ctx.collapse(data.path))} title="Collapse this folder">
            Collapse
          </Button>
        )}
      </div>
    </div>
  );
});
