import {
  applyNodeChanges,
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  Panel,
  ReactFlow,
  useReactFlow,
  type Edge,
  type NodeChange,
} from "@xyflow/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import type { GraphPayload } from "../../src/server/api.ts";
import { CanvasContext, type CanvasCtx } from "./canvas-context.ts";
import {
  CARD_WIDTH,
  DIR_CARD_HEIGHT,
  DirCard,
  FileCard,
  fileCardHeight,
  type DirNode,
  type FileNode,
} from "./cards.tsx";
import { Drawer, type DrawerTarget } from "./Drawer.tsx";
import { EFFECT_LEGEND } from "./effects.tsx";
import {
  aggregateEdges,
  buildTree,
  defaultExpanded,
  dirKey,
  dirStats,
  filesUnder,
  oneHop,
  ROOT,
  visibleNodes,
  type Tree,
} from "./graph.ts";
import { collapseInPlace, expandInPlace, layoutLR, type Pos, type Size } from "./layout.ts";

type Layer = "intent" | "contract" | "data";
type CanvasNode = FileNode | DirNode;
const nodeTypes = { file: FileCard, dir: DirCard };

/** Remove a directory and everything below it from the expanded set. */
function collapseSet(tree: Tree, expanded: Set<string>, path: string): Set<string> {
  const next = new Set(expanded);
  const drop = (p: string) => {
    next.delete(p);
    tree.dirs.get(p)!.childDirs.forEach(drop);
  };
  if (path !== ROOT) drop(path);
  return next;
}

export function App() {
  const [graph, setGraph] = useState<GraphPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [layer, setLayer] = useState<Layer>("contract");

  const load = useCallback(() => {
    fetch("/api/graph")
      .then((r) => (r.ok ? r.json() : r.json().then((b) => Promise.reject(new Error(b.error)))))
      .then((g: GraphPayload) => setGraph(g))
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  if (error) return <div className="empty">Could not load /api/graph: {error}</div>;
  if (!graph) return <div className="empty">Loading…</div>;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">◇</span> patchbay <span className="muted">/ {graph.name}</span>
        </div>
        <nav className="tabs">
          {(["intent", "contract", "data"] as Layer[]).map((l) => (
            <button key={l} className={layer === l ? "tab is-active" : "tab"} onClick={() => setLayer(l)}>
              {l[0].toUpperCase() + l.slice(1)}
              <span className="count">{l === "contract" ? graph.contracts.length : 0}</span>
            </button>
          ))}
        </nav>
        <div className="topbar-right">
          <span className="muted">
            {graph.edges.length} imports · {new Set(graph.contracts.flatMap((c) => c.derived.tests)).size} tests
          </span>
          <button className="ghost" onClick={load} title="Re-read .topology/ from disk">
            Reload
          </button>
        </div>
      </header>
      {/* Kept mounted while hidden so expanded folders and the camera survive tab switches. */}
      <div className="layer" hidden={layer !== "contract"}>
        <ContractCanvas graph={graph} />
      </div>
      {layer !== "contract" && (
        <div className="empty">
          No {layer === "intent" ? "Intent Nodes (ADRs, PRDs, invariants)" : "Data Nodes"} yet.
          <span className="muted">This tab is filled in build step {layer === "intent" ? 4 : 7}.</span>
        </div>
      )}
    </div>
  );
}

/** Which folders are open, and where every visible card is. Changed together. */
interface View {
  expanded: Set<string>;
  positions: Map<string, Pos>;
}

function ContractCanvas({ graph }: { graph: GraphPayload }) {
  const tree = useMemo(() => buildTree(graph.contracts), [graph]);
  const flow = useReactFlow();

  const sizeOf = useCallback(
    (key: string): Size => ({
      width: CARD_WIDTH,
      height: key.startsWith("f:") ? fileCardHeight(tree.contracts.get(key.slice(2))!) : DIR_CARD_HEIGHT,
    }),
    [tree],
  );
  const fullLayout = useCallback(
    (expanded: Set<string>): View => {
      const boxes = visibleNodes(tree, expanded).map((n) => ({ key: n.key, ...sizeOf(n.key) }));
      return { expanded, positions: layoutLR(boxes, aggregateEdges(tree, expanded, graph.edges)) };
    },
    [tree, graph.edges, sizeOf],
  );

  const [view, setView] = useState<View>(() => fullLayout(defaultExpanded(tree)));
  const [hovered, setHovered] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [drawer, setDrawer] = useState<DrawerTarget | null>(null);
  /** Node keys to frame after the next layout; "all" frames every visible node. */
  const [focus, setFocus] = useState<string[] | "all" | null>("all");

  // New data from disk: lay out from scratch.
  useEffect(() => {
    setView(fullLayout(defaultExpanded(tree)));
    setFocus("all");
  }, [fullLayout, tree]);

  const visible = useMemo(() => visibleNodes(tree, view.expanded), [tree, view.expanded]);
  const edges = useMemo(() => aggregateEdges(tree, view.expanded, graph.edges), [tree, view.expanded, graph.edges]);

  /** Apply a new expanded set, keeping cards in place where possible. */
  const changeExpanded = (expanded: Set<string>, mode: "expand" | "collapse", path: string) => {
    const before = new Set(visible.map((n) => n.key));
    const after = visibleNodes(tree, expanded).map((n) => n.key);
    const afterSet = new Set(after);
    const added = after.filter((k) => !before.has(k));
    const kept = after.filter((k) => before.has(k));
    let positions: Map<string, Pos>;
    if (mode === "expand" && view.positions.has(dirKey(path))) {
      const addedSet = new Set(added);
      const internal = aggregateEdges(tree, expanded, graph.edges).filter(
        (e) => addedSet.has(e.from) && addedSet.has(e.to),
      );
      positions = expandInPlace(view.positions, sizeOf, dirKey(path), added, internal, kept);
    } else {
      const removed = [...before].filter((k) => !afterSet.has(k));
      positions = collapseInPlace(view.positions, sizeOf, removed, dirKey(path), kept);
    }
    // Fall back to a full layout if any visible card ended up without a position.
    const next = after.every((k) => positions.has(k)) ? { expanded, positions } : fullLayout(expanded);
    setHovered(null);
    setView(next);
    setFocus(mode === "expand" ? added : [dirKey(path)]);
  };

  const ctx: CanvasCtx = {
    spot: hovered && visible.some((n) => n.key === hovered) ? oneHop(edges, hovered) : null,
    selected,
    expand: (path) => {
      if (!view.expanded.has(path)) changeExpanded(new Set(view.expanded).add(path), "expand", path);
    },
    collapse: (path) => {
      if (path !== ROOT) changeExpanded(collapseSet(tree, view.expanded, path), "collapse", path);
    },
    neighbors: (key) => setSelected((prev) => new Set([...prev, ...oneHop(edges, key).nodes])),
    raw: (id, source) => setDrawer({ id, source }),
  };

  // Node objects depend only on layout and data, never on hover or selection.
  const computedNodes = useMemo<CanvasNode[]>(
    () =>
      visible.map((n) => {
        const position = view.positions.get(n.key)!;
        if (n.kind === "file") {
          const dirPath = tree.fileDir.get(n.id)!;
          return {
            id: n.key,
            type: "file",
            position,
            data: {
              contract: tree.contracts.get(n.id)!,
              dirLabel: dirPath === ROOT ? "/" : dirPath,
              folderLabel: tree.dirs.get(dirPath)!.label,
              parent: dirPath === ROOT ? null : dirPath,
            },
          } satisfies FileNode;
        }
        const dir = tree.dirs.get(n.path)!;
        return {
          id: n.key,
          type: "dir",
          position,
          data: {
            label: dir.label,
            path: dir.path,
            stats: dirStats(tree, dir.path),
            parent: dir.parent === ROOT ? null : dir.parent,
          },
        } satisfies DirNode;
      }),
    [visible, view.positions, tree],
  );

  // React Flow stores each node's measured size on the node object through onNodesChange.
  // Carry measurements over to the recomputed nodes so existing cards are not re-hidden.
  const [nodes, setNodes] = useState<CanvasNode[]>(computedNodes);
  useLayoutEffect(() => {
    setNodes((prev) => {
      const measured = new Map(prev.map((n) => [n.id, n.measured]));
      return computedNodes.map((n) => ({ ...n, measured: measured.get(n.id) }) as CanvasNode);
    });
  }, [computedNodes]);
  const onNodesChange = useCallback(
    (changes: NodeChange<CanvasNode>[]) => setNodes((ns) => applyNodeChanges(changes, ns)),
    [],
  );

  const rfEdges = useMemo<Edge[]>(
    () =>
      edges.map((e) => {
        const lit = !!ctx.spot && ctx.spot.edges.has(e.key);
        const dim = !!ctx.spot && !lit;
        return {
          id: e.key,
          source: e.from,
          target: e.to,
          label: e.count > 1 ? String(e.count) : undefined,
          className: ["edge", lit && "is-lit", dim && "is-dimmed", e.typeOnly && "is-type-only"]
            .filter(Boolean)
            .join(" "),
          markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14 },
          style: { strokeWidth: Math.min(1 + Math.log2(e.count), 4) },
        };
      }),
    // ctx.spot is recomputed each render; key the memo on what it is derived from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [edges, hovered, visible],
  );

  // Frame focused nodes using layout positions (React Flow may not have measured them yet).
  useEffect(() => {
    if (!focus) return;
    const keys = focus === "all" ? [...view.positions.keys()] : focus;
    const boxes = keys.flatMap((key) => {
      const p = view.positions.get(key);
      if (!p) return [];
      const s = sizeOf(key);
      return [{ x0: p.x, y0: p.y, x1: p.x + s.width, y1: p.y + s.height }];
    });
    setFocus(null);
    if (boxes.length === 0) return;
    const x = Math.min(...boxes.map((b) => b.x0));
    const y = Math.min(...boxes.map((b) => b.y0));
    const rect = {
      x,
      y,
      width: Math.max(...boxes.map((b) => b.x1)) - x,
      height: Math.max(...boxes.map((b) => b.y1)) - y,
    };
    requestAnimationFrame(() => flow.fitBounds(rect, { duration: focus === "all" ? 0 : 400, padding: 0.1 }));
  }, [focus, view.positions, sizeOf, flow]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (drawer) setDrawer(null);
      else setSelected(new Set());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer]);

  const selectedFiles = [...selected].flatMap((k) =>
    k.startsWith("f:") ? [k.slice(2)] : filesUnder(tree, k.slice(2)),
  );
  const relayout = (expanded: Set<string>) => {
    setHovered(null);
    setView(fullLayout(expanded));
    setFocus("all");
  };

  return (
    <CanvasContext.Provider value={ctx}>
      <div className="canvas">
        <ReactFlow
          nodes={nodes}
          edges={rfEdges}
          onNodesChange={onNodesChange}
          nodeTypes={nodeTypes}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          minZoom={0.1}
          maxZoom={1.75}
          proOptions={{ hideAttribution: true }}
          onNodeMouseEnter={(_, n) => setHovered(n.id)}
          onNodeMouseLeave={() => setHovered(null)}
          onNodeClick={(e, n) =>
            setSelected((prev) => {
              if (e.shiftKey || e.metaKey) {
                const next = new Set(prev);
                if (next.has(n.id)) next.delete(n.id);
                else next.add(n.id);
                return next;
              }
              return new Set([n.id]);
            })
          }
          onNodeDoubleClick={(_, n) => {
            if (n.type === "dir") ctx.expand((n as DirNode).data.path);
          }}
          onPaneClick={() => setSelected(new Set())}
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="var(--dot)" />
          <MiniMap
            position="bottom-left"
            pannable
            zoomable
            nodeColor={(n) => (n.type === "dir" ? "var(--mini-dir)" : "var(--mini-file)")}
            maskColor="var(--mini-mask)"
          />
          <Controls position="bottom-right" showInteractive={false} />
          <Panel position="top-right" className="legend">
            {EFFECT_LEGEND.map((l) => (
              <span key={l.group} className={`chip chip-${l.group}`}>
                {l.label}
              </span>
            ))}
            <span className="legend-note">Hover a card to spotlight its imports. Shift-click to multi-select.</span>
          </Panel>
          <Panel position="top-left" className="toolbar">
            <button onClick={() => relayout(defaultExpanded(tree))}>Reset view</button>
            <button onClick={() => relayout(view.expanded)} title="Re-run the layout for the folders that are open now">
              Tidy layout
            </button>
            <button onClick={() => relayout(new Set([ROOT]))}>Collapse all</button>
            <button onClick={() => relayout(new Set(tree.dirs.keys()))}>Expand all</button>
            <span className="muted">
              {visible.length} cards · {edges.length} edges
            </span>
          </Panel>
          {selected.size > 0 && (
            <Panel position="bottom-center" className="selection-bar">
              <span>
                {selected.size} selected · {selectedFiles.length} files
              </span>
              <button onClick={() => setSelected(new Set())}>Clear</button>
            </Panel>
          )}
        </ReactFlow>
        {drawer && <Drawer target={drawer} onClose={() => setDrawer(null)} />}
      </div>
    </CanvasContext.Provider>
  );
}
