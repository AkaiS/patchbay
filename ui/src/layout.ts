import dagre from "@dagrejs/dagre";

export interface Box {
  key: string;
  width: number;
  height: number;
}

export interface Pos {
  x: number;
  y: number;
}

export type Size = { width: number; height: number };

/** Left-to-right dagre layout. Returns top-left positions keyed by node key. */
export function layoutLR(boxes: Box[], edges: { from: string; to: string }[]): Map<string, Pos> {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: "LR", nodesep: 28, ranksep: 110, marginx: 0, marginy: 0 });
  g.setDefaultEdgeLabel(() => ({}));
  const keys = new Set(boxes.map((b) => b.key));
  for (const b of boxes) g.setNode(b.key, { width: b.width, height: b.height });
  for (const e of edges) if (keys.has(e.from) && keys.has(e.to)) g.setEdge(e.from, e.to);
  dagre.layout(g);
  const out = new Map<string, Pos>();
  for (const b of boxes) {
    const n = g.node(b.key);
    out.set(b.key, { x: n.x - b.width / 2, y: n.y - b.height / 2 });
  }
  return out;
}

/**
 * Replace the card `anchor` with the cards `added`, laid out as a block at the anchor's
 * position. Cards that start right of the anchor's left edge shift right by the block's
 * extra width; cards in the anchor's column below it shift down by the extra height.
 * Every other card keeps its position.
 */
export function expandInPlace(
  prev: Map<string, Pos>,
  sizeOf: (key: string) => Size,
  anchor: string,
  added: string[],
  internalEdges: { from: string; to: string }[],
  kept: string[],
): Map<string, Pos> {
  const a = prev.get(anchor)!;
  const aSize = sizeOf(anchor);
  const local = layoutLR(
    added.map((key) => ({ key, ...sizeOf(key) })),
    internalEdges,
  );
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const key of added) {
    const p = local.get(key)!;
    const s = sizeOf(key);
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x + s.width);
    maxY = Math.max(maxY, p.y + s.height);
  }
  const dx = Math.max(0, maxX - minX - aSize.width);
  const dy = Math.max(0, maxY - minY - aSize.height);

  const out = new Map<string, Pos>();
  for (const key of kept) {
    const p = prev.get(key);
    if (!p) continue;
    const s = sizeOf(key);
    const rightOfAnchor = p.x >= a.x + aSize.width;
    const sameColumn = p.x < a.x + aSize.width && p.x + s.width > a.x;
    const below = p.y >= a.y + aSize.height;
    if (rightOfAnchor) out.set(key, { x: p.x + dx, y: p.y });
    else if (sameColumn && below) out.set(key, { x: p.x, y: p.y + dy });
    else out.set(key, p);
  }
  for (const key of added) {
    const p = local.get(key)!;
    out.set(key, { x: a.x + p.x - minX, y: a.y + p.y - minY });
  }
  return out;
}

/**
 * Replace the cards `removed` with one card `replacement` at their top-left corner.
 * The inverse of `expandInPlace`: cards right of the block shift left by the block's
 * extra width, and cards below it in its first column shift up by the extra height,
 * so expanding and then collapsing a folder restores every card's position.
 */
export function collapseInPlace(
  prev: Map<string, Pos>,
  sizeOf: (key: string) => Size,
  removed: string[],
  replacement: string,
  kept: string[],
): Map<string, Pos> {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const key of removed) {
    const p = prev.get(key);
    if (!p) continue;
    const s = sizeOf(key);
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x + s.width);
    maxY = Math.max(maxY, p.y + s.height);
  }
  const r = sizeOf(replacement);
  const dx = Math.max(0, maxX - minX - r.width);
  const dy = Math.max(0, maxY - minY - r.height);

  const out = new Map<string, Pos>();
  for (const key of kept) {
    const p = prev.get(key);
    if (!p) continue;
    const s = sizeOf(key);
    const rightOfBlock = p.x >= maxX;
    const sameColumn = p.x < minX + r.width && p.x + s.width > minX;
    const below = p.y >= maxY;
    if (rightOfBlock) out.set(key, { x: p.x - dx, y: p.y });
    else if (sameColumn && below) out.set(key, { x: p.x, y: p.y - dy });
    else out.set(key, p);
  }
  out.set(replacement, { x: minX, y: minY });
  return out;
}
