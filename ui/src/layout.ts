import dagre from "@dagrejs/dagre";

export interface Box {
  key: string;
  width: number;
  height: number;
}

/** Left-to-right dagre layout. Returns top-left positions keyed by node key. */
export function layoutLR(
  boxes: Box[],
  edges: { from: string; to: string }[],
): Map<string, { x: number; y: number }> {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: "LR", nodesep: 28, ranksep: 110, marginx: 20, marginy: 20 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const b of boxes) g.setNode(b.key, { width: b.width, height: b.height });
  for (const e of edges) g.setEdge(e.from, e.to);
  dagre.layout(g);
  const out = new Map<string, { x: number; y: number }>();
  for (const b of boxes) {
    const n = g.node(b.key);
    out.set(b.key, { x: n.x - b.width / 2, y: n.y - b.height / 2 });
  }
  return out;
}
