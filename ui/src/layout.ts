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
export type Rect = Pos & Size;

/** Space between an open folder's frame and the cards inside it. `top` holds the frame header. */
export const FRAME_INSET = { left: 18, right: 18, top: 44, bottom: 18 };

/** Left-to-right dagre layout. Returns top-left positions keyed by node key. */
export function layoutLR(boxes: Array<Box>, edges: Array<{ from: string; to: string }>): Map<string, Pos> {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: "LR", nodesep: 28, ranksep: 110, marginx: 0, marginy: 0 });
  g.setDefaultEdgeLabel(() => ({}));
  const keys = new Set(boxes.map((b) => b.key));
  for (const b of boxes) { g.setNode(b.key, { width: b.width, height: b.height }); }
  for (const e of edges) { if (keys.has(e.from) && keys.has(e.to) && e.from !== e.to) { g.setEdge(e.from, e.to); } }
  dagre.layout(g);
  const out = new Map<string, Pos>();
  for (const b of boxes) {
    const n = g.node(b.key);
    out.set(b.key, { x: n.x - b.width / 2, y: n.y - b.height / 2 });
  }
  return out;
}

/** The position of `key`, which the caller knows was laid out. */
function posAt(pos: Map<string, Pos>, key: string): Pos {
  const p = pos.get(key);
  if (!p) { throw new Error(`expected a position for ${key}`); }
  return p;
}

/** Layout normalised so the top-left of its bounding box is (0, 0). */
function normalised(boxes: Array<Box>, edges: Array<{ from: string; to: string }>): { pos: Map<string, Pos>; size: Size } {
  if (boxes.length === 0) { return { pos: new Map(), size: { width: 0, height: 0 } }; }
  const pos = layoutLR(boxes, edges);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of boxes) {
    const p = posAt(pos, b.key);
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x + b.width);
    maxY = Math.max(maxY, p.y + b.height);
  }
  for (const [k, p] of pos) { pos.set(k, { x: p.x - minX, y: p.y - minY }); }
  return { pos, size: { width: maxX - minX, height: maxY - minY } };
}

/** One level of the folder tree, as the nested layout sees it. */
export interface LayoutLevel {
  /** Visible cards directly at this level (files and collapsed folders). */
  cards: Array<Box>;
  /** Open subfolders at this level, each laid out as its own block. */
  blocks: Array<{ key: string; level: LayoutLevel }>;
  /** Edges between items of this level (cards and blocks), by item key. */
  edges: Array<{ from: string; to: string }>;
}

/**
 * Lay out each open folder as a block of its own, then place blocks as single items in
 * their parent's layout. Cards of one folder stay together inside its frame.
 */
export function layoutNested(level: LayoutLevel): Map<string, Pos> {
  const out = new Map<string, Pos>();
  const place = (lvl: LayoutLevel, ox: number, oy: number): Size => {
    const inner = new Map<string, { size: Size; lvl: LayoutLevel }>();
    for (const b of lvl.blocks) { inner.set(b.key, { size: measure(b.level), lvl: b.level }); }
    const boxes: Array<Box> = [
      ...lvl.cards,
      ...[...inner].map(([key, v]) => ({
        key,
        width: v.size.width + FRAME_INSET.left + FRAME_INSET.right,
        height: v.size.height + FRAME_INSET.top + FRAME_INSET.bottom,
      })),
    ];
    const { pos, size } = normalised(boxes, lvl.edges);
    for (const c of lvl.cards) {
      const p = posAt(pos, c.key);
      out.set(c.key, { x: ox + p.x, y: oy + p.y });
    }
    for (const [key, v] of inner) {
      const p = posAt(pos, key);
      place(v.lvl, ox + p.x + FRAME_INSET.left, oy + p.y + FRAME_INSET.top);
    }
    return size;
  };
  const measureCache = new Map<LayoutLevel, Size>();
  const measure = (lvl: LayoutLevel): Size => {
    const cached = measureCache.get(lvl);
    if (cached) { return cached; }
    const boxes: Array<Box> = [
      ...lvl.cards,
      ...lvl.blocks.map((b) => {
        const s = measure(b.level);
        return { key: b.key, width: s.width + FRAME_INSET.left + FRAME_INSET.right, height: s.height + FRAME_INSET.top + FRAME_INSET.bottom };
      }),
    ];
    const size = normalised(boxes, lvl.edges).size;
    measureCache.set(lvl, size);
    return size;
  };
  place(level, 0, 0);
  return out;
}

/**
 * Frame rectangle of every open folder: the bounding box of its cards and its open
 * subfolders' frames, plus FRAME_INSET. `children` lists, per open folder key, the
 * keys of its visible cards and of its open subfolders.
 */
export function computeFrames(
  openFolders: Array<string>,
  children: (folder: string) => { cards: Array<string>; folders: Array<string> },
  positions: Map<string, Pos>,
  sizeOf: (key: string) => Size,
): Map<string, Rect> {
  const out = new Map<string, Rect>();
  const frame = (folder: string): Rect | undefined => {
    if (out.has(folder)) { return out.get(folder); }
    const { cards, folders } = children(folder);
    const rects: Array<Rect> = [];
    for (const key of cards) {
      const p = positions.get(key);
      if (p) { rects.push({ ...p, ...sizeOf(key) }); }
    }
    for (const f of folders) {
      const r = frame(f);
      if (r) { rects.push(r); }
    }
    if (rects.length === 0) { return undefined; }
    const x0 = Math.min(...rects.map((r) => r.x));
    const y0 = Math.min(...rects.map((r) => r.y));
    const x1 = Math.max(...rects.map((r) => r.x + r.width));
    const y1 = Math.max(...rects.map((r) => r.y + r.height));
    const rect = {
      x: x0 - FRAME_INSET.left,
      y: y0 - FRAME_INSET.top,
      width: x1 - x0 + FRAME_INSET.left + FRAME_INSET.right,
      height: y1 - y0 + FRAME_INSET.top + FRAME_INSET.bottom,
    };
    out.set(folder, rect);
    return rect;
  };
  for (const f of openFolders) { frame(f); }
  return out;
}

/** Move `kept` cards out of the way of a block that grows from `from` to `to` (same top-left). */
function shiftAround(
  prev: Map<string, Pos>,
  sizeOf: (key: string) => Size,
  kept: Array<string>,
  from: Rect,
  dx: number,
  dy: number,
): Map<string, Pos> {
  const out = new Map<string, Pos>();
  for (const key of kept) {
    const p = prev.get(key);
    if (!p) { continue; }
    const s = sizeOf(key);
    const right = p.x >= from.x + from.width;
    const sameColumn = p.x < from.x + from.width && p.x + s.width > from.x;
    const below = p.y >= from.y + from.height;
    if (right) { out.set(key, { x: p.x + dx, y: p.y }); }
    else if (sameColumn && below) { out.set(key, { x: p.x, y: p.y + dy }); }
    else { out.set(key, p); }
  }
  return out;
}

/**
 * Replace the card `anchor` with the cards `added`, laid out as a block inside a frame
 * whose top-left is the anchor's top-left. Cards right of the anchor shift right by the
 * frame's extra width; cards below it in its column shift down by the extra height.
 */
export function expandInPlace(
  prev: Map<string, Pos>,
  sizeOf: (key: string) => Size,
  anchor: string,
  added: Array<string>,
  internalEdges: Array<{ from: string; to: string }>,
  kept: Array<string>,
): Map<string, Pos> {
  const a = { ...posAt(prev, anchor), ...sizeOf(anchor) };
  const { pos, size } = normalised(
    added.map((key) => ({ key, ...sizeOf(key) })),
    internalEdges,
  );
  const frameW = size.width + FRAME_INSET.left + FRAME_INSET.right;
  const frameH = size.height + FRAME_INSET.top + FRAME_INSET.bottom;
  const out = shiftAround(prev, sizeOf, kept, a, Math.max(0, frameW - a.width), Math.max(0, frameH - a.height));
  for (const key of added) {
    const p = posAt(pos, key);
    out.set(key, { x: a.x + FRAME_INSET.left + p.x, y: a.y + FRAME_INSET.top + p.y });
  }
  return out;
}

/**
 * Replace a folder's frame `frame` (and everything in it) with one card `replacement` at
 * the frame's top-left. The inverse of `expandInPlace`, so expanding and then collapsing
 * a folder restores every card's position.
 */
export function collapseInPlace(
  prev: Map<string, Pos>,
  sizeOf: (key: string) => Size,
  frame: Rect,
  replacement: string,
  kept: Array<string>,
): Map<string, Pos> {
  const r = sizeOf(replacement);
  // Shift relative to where the card will sit, so `right`/`below` match expandInPlace.
  const card = { x: frame.x, y: frame.y, width: r.width, height: r.height };
  const dx = Math.max(0, frame.width - r.width);
  const dy = Math.max(0, frame.height - r.height);
  // Cards right of the frame were shifted by dx; test them against the frame's extent.
  const out = new Map<string, Pos>();
  for (const key of kept) {
    const p = prev.get(key);
    if (!p) { continue; }
    const s = sizeOf(key);
    const right = p.x >= frame.x + frame.width;
    const sameColumn = p.x < card.x + card.width && p.x + s.width > card.x;
    const below = p.y >= frame.y + frame.height;
    if (right) { out.set(key, { x: p.x - dx, y: p.y }); }
    else if (sameColumn && below) { out.set(key, { x: p.x, y: p.y - dy }); }
    else { out.set(key, p); }
  }
  out.set(replacement, { x: frame.x, y: frame.y });
  return out;
}

/**
 * Keep cards in place when card heights change (a live update added diff lines or
 * functions). For each card whose height changed by `dy`, every other card that starts
 * at or below the card's old bottom and overlaps `columnOf(card)` horizontally moves by
 * `dy`. `columnOf` is the x-range to clear: the card itself, or the outermost open
 * folder frame around it, so content below a growing frame moves too.
 */
export function resizeInPlace(
  prev: Map<string, Pos>,
  oldHeight: (key: string) => number,
  sizeOf: (key: string) => Size,
  columnOf: (key: string) => { x: number; width: number },
): Map<string, Pos> {
  const out = new Map(prev);
  const changed = [...prev]
    .filter(([k]) => sizeOf(k).height !== oldHeight(k))
    .sort(([, a], [, b]) => a.y - b.y)
    .map(([k]) => k);
  for (const key of changed) {
    const p = posAt(out, key);
    const dy = sizeOf(key).height - oldHeight(key);
    const oldBottom = p.y + oldHeight(key);
    const col = columnOf(key);
    for (const [other, q] of out) {
      if (other === key) { continue; }
      const w = sizeOf(other).width;
      const overlaps = q.x < col.x + col.width && q.x + w > col.x;
      if (overlaps && q.y >= oldBottom - 0.5) { out.set(other, { x: q.x, y: q.y + dy }); }
    }
  }
  return out;
}
