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
  DirCard,
  dirCardModel,
  FileCard,
  fileCardModel,
  FrameCard,
  type DirCardModel,
  type DirNode,
  type FileCardModel,
  type FileNode,
  type FrameNode,
} from "./cards.tsx";
import { Drawer, type DrawerTarget } from "./Drawer.tsx";
import { EFFECT_LEGEND } from "./effects.tsx";
import {
  aggregateEdges,
  buildTree,
  callEdges,
  defaultExpanded,
  dirKey,
  dirStats,
  fileKey,
  filesUnder,
  functionIndex,
  moduleContract,
  oneHop,
  ROOT,
  visibleNodes,
  type ModuleContract,
  type Tree,
} from "./graph.ts";
import {
  collapseInPlace,
  computeFrames,
  expandInPlace,
  layoutNested,
  type LayoutLevel,
  type Pos,
  type Rect,
  type Size,
} from "./layout.ts";

type Layer = "intent" | "contract" | "data";
type CanvasNode = FileNode | DirNode | FrameNode;
const nodeTypes = { file: FileCard, dir: DirCard, frame: FrameCard };
const CARD_Z = 1000;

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
            {graph.contracts.reduce((n, c) => n + c.derived.functions.length, 0)} functions ·{" "}
            {new Set(graph.contracts.flatMap((c) => c.derived.tests)).size} tests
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
          No {layer === "intent" ? "Intent Nodes (PRDs, tickets, ADRs, invariants)" : "Data Nodes"} yet.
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

  // Contracts: every function, every folder's module contract, and every card's content.
  const fns = useMemo(() => functionIndex(tree), [tree]);
  // Edges are function calls between files, not imports.
  const calls = useMemo(() => callEdges(tree), [tree]);
  const modules = useMemo(() => {
    const m = new Map<string, ModuleContract>();
    for (const path of tree.dirs.keys()) m.set(path, moduleContract(tree, fns, path));
    return m;
  }, [tree, fns]);
  const fileModels = useMemo(() => {
    const m = new Map<string, FileCardModel>();
    for (const c of tree.contracts.values()) {
      const dirPath = tree.fileDir.get(c.id)!;
      m.set(
        c.id,
        fileCardModel(
          c,
          dirPath === ROOT ? "/" : dirPath,
          tree.dirs.get(dirPath)!.label,
          dirPath === ROOT ? null : dirPath,
          fns,
          modules.get(dirPath)!,
        ),
      );
    }
    return m;
  }, [tree, fns, modules]);
  const dirModels = useMemo(() => {
    const m = new Map<string, DirCardModel>();
    for (const dir of tree.dirs.values()) {
      if (dir.path === ROOT) continue;
      m.set(
        dir.path,
        dirCardModel(dir.label, dir.path, dir.parent === ROOT ? null : dir.parent, dirStats(tree, dir.path), modules.get(dir.path)!),
      );
    }
    return m;
  }, [tree, modules]);

  const sizeOf = useCallback(
    (key: string): Size => ({
      width: CARD_WIDTH,
      height: key.startsWith("f:") ? fileModels.get(key.slice(2))!.height : dirModels.get(key.slice(2))!.height,
    }),
    [fileModels, dirModels],
  );

  /** Every open folder is laid out as its own block, so its cards stay inside its frame. */
  const fullLayout = useCallback(
    (expanded: Set<string>): View => {
      const level = (path: string): LayoutLevel => {
        const dir = tree.dirs.get(path)!;
        const itemOf = (contractId: string): string | undefined => {
          let p = tree.fileDir.get(contractId)!;
          if (p === path) return fileKey(contractId);
          while (p !== ROOT) {
            const d = tree.dirs.get(p)!;
            if (d.parent === path) return dirKey(p);
            p = d.parent!;
          }
          return undefined;
        };
        const edges = new Map<string, { from: string; to: string }>();
        for (const e of calls) {
          const from = itemOf(e.from);
          const to = itemOf(e.to);
          if (from && to && from !== to) edges.set(`${from}->${to}`, { from, to });
        }
        return {
          cards: [
            ...dir.files.map((id) => ({ key: fileKey(id), ...sizeOf(fileKey(id)) })),
            ...dir.childDirs.filter((c) => !expanded.has(c)).map((c) => ({ key: dirKey(c), ...sizeOf(dirKey(c)) })),
          ],
          blocks: dir.childDirs.filter((c) => expanded.has(c)).map((c) => ({ key: dirKey(c), level: level(c) })),
          edges: [...edges.values()],
        };
      };
      return { expanded, positions: layoutNested(level(ROOT)) };
    },
    [tree, calls, sizeOf],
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
  const edges = useMemo(() => aggregateEdges(tree, view.expanded, calls), [tree, view.expanded, calls]);

  // Frames around open folders, from card positions.
  const frames = useMemo(() => {
    const open = [...view.expanded].filter((p) => p !== ROOT && tree.dirs.has(p));
    const children = (path: string) => {
      const dir = tree.dirs.get(path)!;
      return {
        cards: [
          ...dir.files.map(fileKey),
          ...dir.childDirs.filter((c) => !view.expanded.has(c)).map(dirKey),
        ],
        folders: dir.childDirs.filter((c) => view.expanded.has(c)),
      };
    };
    return computeFrames(open, children, view.positions, sizeOf);
  }, [view, tree, sizeOf]);

  /** Apply a new expanded set, keeping cards in place where possible. */
  const changeExpanded = (expanded: Set<string>, mode: "expand" | "collapse", path: string) => {
    const before = new Set(visible.map((n) => n.key));
    const after = visibleNodes(tree, expanded).map((n) => n.key);
    const added = after.filter((k) => !before.has(k));
    const kept = after.filter((k) => before.has(k));
    let positions: Map<string, Pos> | undefined;
    if (mode === "expand" && view.positions.has(dirKey(path))) {
      const addedSet = new Set(added);
      const internal = aggregateEdges(tree, expanded, calls).filter(
        (e) => addedSet.has(e.from) && addedSet.has(e.to),
      );
      positions = expandInPlace(view.positions, sizeOf, dirKey(path), added, internal, kept);
    } else if (mode === "collapse" && frames.has(path)) {
      positions = collapseInPlace(view.positions, sizeOf, frames.get(path)!, dirKey(path), kept);
    }
    // Fall back to a full layout if any visible card ended up without a position.
    const next = positions && after.every((k) => positions!.has(k)) ? { expanded, positions } : fullLayout(expanded);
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
    raw: (id, source) => setDrawer({ kind: "file", id, source }),
    openFunction: (id) => setDrawer({ kind: "function", id }),
    openModule: (path) => setDrawer({ kind: "module", path }),
  };

  // Node objects depend only on layout and data, never on hover or selection.
  const computedNodes = useMemo<CanvasNode[]>(() => {
    const frameNodes: FrameNode[] = [...frames].map(([path, r]: [string, Rect]) => {
      const dir = tree.dirs.get(path)!;
      const mod = modules.get(path)!;
      return {
        id: `frame:${path}`,
        type: "frame",
        position: { x: r.x, y: r.y },
        width: r.width,
        height: r.height,
        style: { width: r.width, height: r.height },
        zIndex: dir.depth,
        selectable: false,
        draggable: false,
        data: {
          label: dir.label,
          path,
          parent: dir.parent,
          interfaceNames: mod.interface.map((e) => e.name),
          entryNames: mod.entryExports.map((r) => r.fn.name),
          internalCount: mod.internal.length - mod.entryExports.length,
          files: mod.files,
        },
      };
    });
    const cardNodes = visible.map((n): FileNode | DirNode => {
      const position = view.positions.get(n.key)!;
      if (n.kind === "file") {
        return { id: n.key, type: "file", position, zIndex: CARD_Z, data: fileModels.get(n.id)! };
      }
      return { id: n.key, type: "dir", position, zIndex: CARD_Z, data: dirModels.get(n.path)! };
    });
    return [...frameNodes, ...cardNodes];
  }, [frames, visible, view.positions, tree, modules, fileModels, dirModels]);

  // React Flow stores each node's measured size on the node object through onNodesChange.
  // Carry measurements over to the recomputed nodes so existing cards are not re-hidden.
  const [nodes, setNodes] = useState<CanvasNode[]>(computedNodes);
  useLayoutEffect(() => {
    setNodes((prev) => {
      const measured = new Map(prev.map((n) => [n.id, n.measured]));
      return computedNodes.map((n) => ({ ...n, measured: measured.get(n.id) ?? n.measured }) as CanvasNode);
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
          zIndex: CARD_Z - 1,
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
  const contractIdBySource = useMemo(
    () => new Map([...tree.contracts.values()].map((c) => [c.source, c.id])),
    [tree],
  );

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
          onNodeMouseEnter={(_, n) => n.type !== "frame" && setHovered(n.id)}
          onNodeMouseLeave={(_, n) => n.type !== "frame" && setHovered(null)}
          onNodeClick={(e, n) => {
            if (n.type === "frame") return;
            setSelected((prev) => {
              if (e.shiftKey || e.metaKey) {
                const next = new Set(prev);
                if (next.has(n.id)) next.delete(n.id);
                else next.add(n.id);
                return next;
              }
              return new Set([n.id]);
            });
          }}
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
            nodeColor={(n) =>
              n.type === "frame" ? "transparent" : n.type === "dir" ? "var(--mini-dir)" : "var(--mini-file)"
            }
            nodeStrokeColor={(n) => (n.type === "frame" ? "var(--mini-dir)" : "transparent")}
            maskColor="var(--mini-mask)"
          />
          <Controls position="bottom-right" showInteractive={false} />
          <Panel position="top-right" className="legend">
            <span className="legend-title">Side effects</span>
            {EFFECT_LEGEND.map((l) => (
              <span key={l.group} className={`chip chip-${l.group}`}>
                {l.label}
              </span>
            ))}
            <span className="legend-title">Functions</span>
            <span className="legend-row">
              <span className="swatch is-interface" /> interface: imported from outside its folder
            </span>
            <span className="legend-row">
              <span className="swatch is-exported" /> exported, used only inside its folder
            </span>
            <span className="legend-row">
              <span className="swatch is-private" /> not exported
            </span>
            <span className="legend-note">
              Arrows are function calls: A → B means a function in A calls a function in B. The number is how many
              caller → callee function pairs the arrow stands for. Hover a card to highlight its callers and callees.
            </span>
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
        {drawer && (
          <Drawer
            target={drawer}
            fns={fns}
            moduleAt={(p) => modules.get(p) ?? moduleContract(tree, fns, p)}
            moduleOfFile={(source) => modules.get(tree.fileDir.get(contractIdBySource.get(source)!)!)!}
            contractIdOf={(source) => contractIdBySource.get(source)}
            open={setDrawer}
            onClose={() => setDrawer(null)}
          />
        )}
      </div>
    </CanvasContext.Provider>
  );
}
