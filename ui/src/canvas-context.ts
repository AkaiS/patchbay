import { createContext, useContext } from "react";
import type { ContractDoc, TestResults } from "../../src/server/api.ts";
import type { CrossLink } from "./intent-tree.ts";

/**
 * Hover, selection and card actions. Cards read these from context instead of from
 * node data, so hovering never creates new node objects. React Flow treats a new node
 * object without stored measurements as unmeasured and hides it until it is measured
 * again, which showed up as flicker on every hover.
 */
export interface CanvasCtx {
  /** Keys lit by the 1-hop spotlight, or null when nothing is hovered. */
  spot: { nodes: Set<string>; edges: Set<string> } | null;
  selected: Set<string>;
  /** In the subgraph view, the keys of the files it was opened for; other cards there are their neighbors. */
  subgraphCore: Set<string> | null;
  expand: (path: string) => void;
  /** Collapse the folder at `path` (the folder a card is in). */
  collapse: (path: string) => void;
  neighbors: (key: string) => void;
  /** Open a file's contract TOML and source. */
  raw: (id: string, source: string) => void;
  /** Open one function's contract, by `<source>#<name>`. */
  openFunction: (id: string) => void;
  /** Open a folder's module contract. */
  openModule: (path: string) => void;
  /** Accept staged diffs by id: write them into their authored fields. */
  accept: (ids: Array<string>) => void;
  /** Revert staged diffs by id: keep the authored fields as they are. */
  revert: (ids: Array<string>) => void;
  /** Open the list of every staged diff. */
  showStaged: () => void;
  /**
   * The intent focus: the Intent Node whose staged diffs are highlighted, with the ids of
   * those diffs and the keys of the cards that hold them (files, and folders around them).
   */
  intentFocus: { id: string; title: string; diffs: Set<string>; nodes: Set<string> } | null;
  /** Highlight the staged diffs of a request (or a ticket or PRD, through its requests); null clears. */
  focusIntent: (id: string | null) => void;
  /** Request color and title for a diff's `request`, to mark diffs from the same request. */
  requestOf: (id: string | null | undefined) => { color: string; title: string } | undefined;
  /** The last `patchbay test` run, or null (SPEC §6). */
  testResults: TestResults | null;
  /** Intent Nodes a contract links to, for its cross-layer badges (SPEC §4.1). */
  links: (contractId: string) => Array<CrossLink>;
  /** Switch to the Intent tab and center this Intent Node. */
  showIntent: (id: string) => void;
  /** Contract ids anywhere under a folder, for its test results and badges. */
  filesUnder: (path: string) => Array<string>;
  contract: (id: string) => ContractDoc | undefined;
}

export const CanvasContext = createContext<CanvasCtx | null>(null);

export function useCanvas(): CanvasCtx {
  const ctx = useContext(CanvasContext);
  if (!ctx) { throw new Error("useCanvas outside CanvasContext"); }
  return ctx;
}
