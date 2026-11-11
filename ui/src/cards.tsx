import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { memo, type MouseEvent } from "react";
import type { ContractDoc } from "../../src/server/api.ts";
import type { ExportKind } from "../../src/types.ts";
import { useCanvas } from "./canvas-context.ts";
import { EffectChips } from "./effects.tsx";
import type { DirStats } from "./graph.ts";

export const CARD_WIDTH = 288;
const MAX_EXPORTS = 5;

// Type aliases, not interfaces: React Flow requires node data to be assignable
// to Record<string, unknown>, which interfaces are not.
export type FileNode = Node<
  {
    contract: ContractDoc;
    /** Full directory path shown under the title. */
    dirLabel: string;
    /** Label of the (merged) folder, e.g. `git/src`; used to title `index.ts` cards. */
    folderLabel: string;
    /** Folder this card collapses into, or null at the top level. */
    parent: string | null;
  },
  "file"
>;
export type DirNode = Node<{ label: string; path: string; stats: DirStats; parent: string | null }, "dir">;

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

function useCardClass(id: string, kind: string): string {
  const { spot, selected } = useCanvas();
  return [
    "card",
    `card-${kind}`,
    spot && !spot.nodes.has(id) && "is-dimmed",
    spot && spot.nodes.has(id) && "is-spotlit",
    selected.has(id) && "is-selected",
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

function Actions({ id, parent, expand, raw }: { id: string; parent: string | null; expand?: { path: string; files: number }; raw?: { contractId: string; source: string } }) {
  const ctx = useCanvas();
  return (
    <div className="card-actions nodrag">
      {expand && (
        <button onClick={stop(() => ctx.expand(expand.path))} title="Show the files and folders inside">
          Expand ({expand.files})
        </button>
      )}
      {raw && (
        <button onClick={stop(() => ctx.raw(raw.contractId, raw.source))} title="View the contract file and source">
          Raw
        </button>
      )}
      <button onClick={stop(() => ctx.neighbors(id))} title="Add every node one edge away to the selection">
        Neighbors
      </button>
      {parent && (
        <button onClick={stop(() => ctx.collapse(parent))} title="Collapse the folder this card is in">
          Collapse ↑
        </button>
      )}
    </div>
  );
}

export const FileCard = memo(function FileCard({ id, data }: NodeProps<FileNode>) {
  const { contract: c, dirLabel, folderLabel } = data;
  const d = c.derived;
  const base = c.source.slice(c.source.lastIndexOf("/") + 1);
  // `index.ts` alone says nothing; prefix it with its folder.
  const name = /^index\.[cm]?tsx?$/.test(base) && folderLabel ? `${folderLabel}/${base}` : base;
  const shown = d.exports.slice(0, MAX_EXPORTS);
  return (
    <div className={useCardClass(id, "file")}>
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
      <Actions id={id} parent={data.parent} raw={{ contractId: c.id, source: c.source }} />
      <Handle type="source" position={Position.Right} />
    </div>
  );
});

export const DirCard = memo(function DirCard({ id, data }: NodeProps<DirNode>) {
  const { stats } = data;
  return (
    <div className={useCardClass(id, "dir")}>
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
      <Actions id={id} parent={data.parent} expand={{ path: data.path, files: stats.files }} />
      <Handle type="source" position={Position.Right} />
    </div>
  );
});
