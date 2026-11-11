import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  Panel,
  ReactFlow,
  useReactFlow,
  type Edge,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { GraphPayload } from "../../src/server/api.ts";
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
import { layoutLR } from "./layout.ts";

type Layer = "intent" | "contract" | "data";
const nodeTypes = { file: FileCard, dir: DirCard };

/** Remove a directory and everything below it from the expanded set. */
function collapse(tree: Tree, expanded: Set<string>, path: string): Set<string> {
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

function ContractCanvas({ graph }: { graph: GraphPayload }) {
  const tree = useMemo(() => buildTree(graph.contracts), [graph]);
  const [expanded, setExpanded] = useState(() => defaultExpanded(tree));
  const [hovered, setHovered] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [drawer, setDrawer] = useState<DrawerTarget | null>(null);
  /** Node keys to frame after the next layout; "all" frames every visible node. */
  const [focus, setFocus] = useState<string[] | "all" | null>("all");
  const flow = useReactFlow();

  useEffect(() => {
    setExpanded(defaultExpanded(tree));
    setFocus("all");
  }, [tree]);

  const visible = useMemo(() => visibleNodes(tree, expanded), [tree, expanded]);
  const edges = useMemo(() => aggregateEdges(tree, expanded, graph.edges), [tree, expanded, graph.edges]);

  const positions = useMemo(() => {
    const boxes = visible.map((n) => ({
      key: n.key,
      width: CARD_WIDTH,
      height: n.kind === "file" ? fileCardHeight(tree.contracts.get(n.id)!) : DIR_CARD_HEIGHT,
    }));
    return layoutLR(boxes, edges);
  }, [visible, edges, tree]);

  // A hovered card can disappear (expand/collapse) without a mouse-leave event,
  // so only spotlight a key that is still visible.
  const spot = useMemo(
    () => (hovered && visible.some((n) => n.key === hovered) ? oneHop(edges, hovered) : null),
    [hovered, edges, visible],
  );

  const expand = (path: string) => {
    setHovered(null);
    setExpanded((prev) => new Set(prev).add(path));
    // Frame the nodes that replace the folder once they are laid out.
    const dir = tree.dirs.get(path)!;
    setFocus([...dir.files.map((id) => `f:${id}`), ...dir.childDirs.map(dirKey)]);
  };
  const collapseParent = (parent: string | null) => {
    if (parent === null || parent === ROOT) return;
    setHovered(null);
    setExpanded((prev) => collapse(tree, prev, parent));
    setFocus([dirKey(parent)]);
  };
  const addNeighbors = (key: string) =>
    setSelected((prev) => new Set([...prev, ...oneHop(edges, key).nodes]));

  // Frame focused nodes using layout positions (React Flow may not have measured them yet).
  useEffect(() => {
    if (!focus) return;
    const keys = focus === "all" ? [...positions.keys()] : focus;
    const boxes = keys.flatMap((key) => {
      const p = positions.get(key);
      if (!p) return [];
      const height = key.startsWith("f:") ? fileCardHeight(tree.contracts.get(key.slice(2))!) : DIR_CARD_HEIGHT;
      return [{ x0: p.x, y0: p.y, x1: p.x + CARD_WIDTH, y1: p.y + height }];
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
  }, [focus, positions, tree, flow]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (drawer) setDrawer(null);
      else setSelected(new Set());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer]);

  const nodes: (FileNode | DirNode)[] = visible.map((n) => {
    const state = {
      dimmed: !!spot && !spot.nodes.has(n.key),
      spotlit: !!spot && spot.nodes.has(n.key),
      selected: selected.has(n.key),
    };
    const position = positions.get(n.key)!;
    if (n.kind === "file") {
      const contract = tree.contracts.get(n.id)!;
      const dirPath = tree.fileDir.get(n.id)!;
      return {
        id: n.key,
        type: "file",
        position,
        data: {
          contract,
          dirLabel: dirPath === ROOT ? "/" : dirPath,
          folderLabel: tree.dirs.get(dirPath)!.label,
          actions: {
            onRaw: () => setDrawer({ id: contract.id, source: contract.source }),
            onNeighbors: () => addNeighbors(n.key),
            onCollapseParent: dirPath === ROOT ? undefined : () => collapseParent(dirPath),
          },
          ...state,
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
        actions: {
          onExpand: () => expand(dir.path),
          onNeighbors: () => addNeighbors(n.key),
          onCollapseParent: dir.parent === ROOT ? undefined : () => collapseParent(dir.parent),
        },
        ...state,
      },
    } satisfies DirNode;
  });

  const rfEdges: Edge[] = edges.map((e) => {
    const lit = !!spot && spot.edges.has(e.key);
    const dim = !!spot && !lit;
    return {
      id: e.key,
      source: e.from,
      target: e.to,
      label: e.count > 1 ? String(e.count) : undefined,
      className: ["edge", lit && "is-lit", dim && "is-dimmed", e.typeOnly && "is-type-only"].filter(Boolean).join(" "),
      markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14 },
      style: { strokeWidth: Math.min(1 + Math.log2(e.count), 4) },
    };
  });

  const selectedFiles = [...selected].flatMap((k) =>
    k.startsWith("f:") ? [k.slice(2)] : filesUnder(tree, k.slice(2)),
  );

  return (
    <div className="canvas">
      <ReactFlow
        nodes={nodes}
        edges={rfEdges}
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
          if (n.type === "dir") expand((n as DirNode).data.path);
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
          <button
            onClick={() => {
              setExpanded(defaultExpanded(tree));
              setFocus("all");
            }}
          >
            Reset view
          </button>
          <button
            onClick={() => {
              setExpanded(new Set([ROOT]));
              setFocus("all");
            }}
          >
            Collapse all
          </button>
          <button
            onClick={() => {
              setExpanded(new Set(tree.dirs.keys()));
              setFocus("all");
            }}
          >
            Expand all
          </button>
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
  );
}
