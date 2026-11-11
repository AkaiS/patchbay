import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type { ContractDoc } from "../../src/server/api.ts";
import type { ExportKind } from "../../src/types.ts";
import { EffectChips } from "./effects.tsx";
import type { DirStats } from "./graph.ts";

export const CARD_WIDTH = 288;
const MAX_EXPORTS = 5;

// Type aliases, not interfaces: React Flow requires node data to be assignable
// to Record<string, unknown>, which interfaces are not.
export type CardActions = {
  onExpand?: () => void;
  onCollapseParent?: () => void;
  onNeighbors: () => void;
  onRaw?: () => void;
};

type CardState = {
  dimmed: boolean;
  selected: boolean;
  spotlit: boolean;
};

export type FileNode = Node<
  {
    contract: ContractDoc;
    /** Full directory path shown under the title. */
    dirLabel: string;
    /** Label of the (merged) folder, e.g. `git/src`; used to title `index.ts` cards. */
    folderLabel: string;
    actions: CardActions;
  } & CardState,
  "file"
>;
export type DirNode = Node<
  { label: string; path: string; stats: DirStats; actions: CardActions } & CardState,
  "dir"
>;

const KIND_GLYPH: Record<ExportKind, string> = {
  function: "ƒ",
  class: "C",
  type: "T",
  interface: "I",
  enum: "E",
  const: "K",
  namespace: "N",
  unknown: "?",
};

export function fileCardHeight(c: ContractDoc): number {
  const rows = Math.min(c.derived.exports.length, MAX_EXPORTS) + (c.derived.exports.length > MAX_EXPORTS ? 1 : 0);
  return 150 + rows * 19;
}
export const DIR_CARD_HEIGHT = 150;

function cardClass(kind: string, s: CardState) {
  return ["card", `card-${kind}`, s.dimmed && "is-dimmed", s.selected && "is-selected", s.spotlit && "is-spotlit"]
    .filter(Boolean)
    .join(" ");
}

function stop(fn?: () => void) {
  return (e: React.MouseEvent) => {
    e.stopPropagation();
    fn?.();
  };
}

function Actions({ actions, expandLabel }: { actions: CardActions; expandLabel?: string }) {
  return (
    <div className="card-actions nodrag">
      {actions.onExpand && (
        <button onClick={stop(actions.onExpand)} title="Show the files and folders inside">
          {expandLabel ?? "Expand"}
        </button>
      )}
      {actions.onRaw && (
        <button onClick={stop(actions.onRaw)} title="View the contract file and source">
          Raw
        </button>
      )}
      <button onClick={stop(actions.onNeighbors)} title="Add every node one edge away to the selection">
        Neighbors
      </button>
      {actions.onCollapseParent && (
        <button onClick={stop(actions.onCollapseParent)} title="Collapse the folder this card is in">
          Collapse ↑
        </button>
      )}
    </div>
  );
}

export function FileCard({ data }: NodeProps<FileNode>) {
  const { contract: c, dirLabel, folderLabel } = data;
  const d = c.derived;
  const base = c.source.slice(c.source.lastIndexOf("/") + 1);
  // `index.ts` alone says nothing; prefix it with its folder.
  const name = /^index\.[cm]?tsx?$/.test(base) && folderLabel ? `${folderLabel}/${base}` : base;
  const shown = d.exports.slice(0, MAX_EXPORTS);
  return (
    <div className={cardClass("file", data)}>
      <Handle type="target" position={Position.Left} />
      <div className="card-head">
        <span className="card-title">{c.title || name}</span>
        <span className="card-path" title={c.source}>
          {dirLabel}
        </span>
      </div>
      <div className={c.purpose ? "card-purpose" : "card-purpose is-empty"}>{c.purpose || "No purpose written yet"}</div>
      <ul className="card-exports">
        {shown.map((e) => (
          <li key={e.name} title={e.signature ?? e.kind}>
            <span className={`glyph glyph-${e.kind}`}>{KIND_GLYPH[e.kind]}</span>
            <span className="export-name">{e.name}</span>
            {e.reexported_from && <span className="reexport">re-export</span>}
          </li>
        ))}
        {d.exports.length > MAX_EXPORTS && <li className="more">+{d.exports.length - MAX_EXPORTS} more</li>}
        {d.exports.length === 0 && <li className="more">no exports</li>}
      </ul>
      <div className="card-chips">
        <EffectChips effects={d.side_effects} />
      </div>
      <div className="card-foot">
        <span className={d.tests.length ? "" : "warn"}>{d.tests.length ? `${d.tests.length} tests` : "no tests"}</span>
        {d.state_types.length > 0 && <span>{d.state_types.length} state types</span>}
      </div>
      <Actions actions={data.actions} />
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

export function DirCard({ data }: NodeProps<DirNode>) {
  const { stats } = data;
  return (
    <div className={cardClass("dir", data)}>
      <Handle type="target" position={Position.Left} />
      <div className="card-head">
        <span className="card-title">
          <span className="folder">▸</span> {data.label}/
        </span>
        <span className="card-path">{data.path}</span>
      </div>
      <div className="card-stats">
        {stats.files} files · {stats.exports} exports
      </div>
      <div className="card-chips">
        <EffectChips effects={stats.sideEffects} />
      </div>
      <div className="card-foot">
        <span>{stats.tests} tests</span>
        {stats.untested > 0 && <span className="warn">{stats.untested} files untested</span>}
      </div>
      <Actions actions={data.actions} expandLabel={`Expand (${stats.files})`} />
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
