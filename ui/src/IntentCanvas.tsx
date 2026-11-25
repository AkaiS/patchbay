import { Background, Controls, Handle, Position, ReactFlow, ReactFlowProvider } from "@xyflow/react";
import type { Edge, Node, NodeProps } from "@xyflow/react";
import { memo, useMemo } from "react";
import type { StagedDiff } from "../../src/drift.ts";
import type { GraphPayload, IntentNode } from "../../src/server/api.ts";
import { childrenOf, diffsUnder, nestingParents } from "./intent-tree.ts";
import { layoutLR } from "./layout.ts";
import { Badge } from "@/components/ui/badge";

const W = 260;
const H = 92;

type CardData = {
  node: IntentNode;
  color?: string;
  diffs: number;
  children: number;
  selected: boolean;
  active: boolean;
};
type IntentFlowNode = Node<CardData, "intent">;

const IntentFlowCard = memo(function IntentFlowCard({ data }: NodeProps<IntentFlowNode>) {
  const { node } = data;
  const cls = ["intent-flow-card", `kind-${node.kind}`, data.selected && "is-selected", data.active && "is-active", node.staged && "is-staged", node.status === "done" && "is-done"]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={cls} style={{ width: W, height: H }}>
      <Handle type="target" position={Position.Left} />
      <div className="intent-flow-head">
        {data.color && <span className="request-dot" style={{ background: data.color }} />}
        <strong title={node.title}>{node.title}</strong>
        <Badge variant="outline" className="text-muted-foreground">
          {node.kind}
        </Badge>
      </div>
      <div className="muted small intent-flow-id">
        <code>{node.id}</code>
      </div>
      <div className="small intent-flow-meta">
        {node.staged && <span className="staged-note">staged</span>}
        {node.kind === "request" && <span>{data.active ? "active" : node.status}</span>}
        {node.source && <code>{node.source}</code>}
        {data.children > 0 && <span>{data.children} nested</span>}
        {data.diffs > 0 && <span>{data.diffs} staged diffs</span>}
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
});

const nodeTypes = { intent: IntentFlowCard };

export interface IntentCanvasProps {
  graph: GraphPayload;
  diffs: Array<StagedDiff>;
  colors: Map<string, string>;
  selected: string | null;
  select: (id: string | null) => void;
}

/**
 * The Intent tab as a canvas (SPEC §4.1): one card per Intent Node, an edge from each
 * parent to the nodes nested under it (labelled with the doc section, if any), laid out
 * left to right like the Contract tab. Clicking a card selects it, which opens the same
 * diff panel as the list.
 */
export function IntentCanvas(props: IntentCanvasProps) {
  return (
    // Its own provider: the Contract canvas has the app's React Flow store.
    <ReactFlowProvider>
      <IntentFlow {...props} />
    </ReactFlowProvider>
  );
}

function IntentFlow({ graph, diffs, colors, selected, select }: IntentCanvasProps) {
  const parents = useMemo(() => nestingParents(graph.intent), [graph.intent]);
  const positions = useMemo(() => {
    const edges = graph.intent.flatMap((n) => {
      const parent = parents.get(n.id);
      return parent ? [{ from: parent, to: n.id }] : [];
    });
    return layoutLR(
      graph.intent.map((n) => ({ key: n.id, width: W, height: H })),
      edges,
    );
  }, [graph.intent, parents]);
  const children = useMemo(() => childrenOf(graph.intent), [graph.intent]);

  const nodes: Array<IntentFlowNode> = graph.intent.map((n) => ({
    id: n.id,
    type: "intent",
    position: positions.get(n.id) ?? { x: 0, y: 0 },
    data: {
      node: n,
      color: n.kind === "request" ? colors.get(n.id) : undefined,
      diffs: diffsUnder(graph.intent, diffs, n.id).length,
      children: children.get(n.id)?.length ?? 0,
      selected: selected === n.id,
      active: graph.activeRequest === n.id,
    },
  }));
  const edges: Array<Edge> = graph.intent.flatMap((n) => {
    const p = parents.get(n.id);
    if (!p) { return []; }
    return [
      {
        id: `${p}->${n.id}`,
        source: p,
        target: n.id,
        label: n.section ? `§${n.section}` : undefined,
        className: n.staged ? "is-staged" : undefined,
      },
    ];
  });

  return (
    <div className="canvas intent-canvas">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        minZoom={0.1}
        maxZoom={1.75}
        fitView
        fitViewOptions={{ padding: 0.15 }}
        proOptions={{ hideAttribution: true }}
        onNodeClick={(_, n) => select(selected === n.id ? null : n.id)}
        onPaneClick={() => select(null)}
      >
        <Background gap={24} size={1} color="var(--dot)" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
