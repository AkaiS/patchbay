import { describe, expect, it } from "vitest";
import { collapseInPlace, computeFrames, expandInPlace, FRAME_INSET, layoutNested, resizeInPlace } from "../ui/src/layout.ts";
import type { Pos, Rect } from "../ui/src/layout.ts";

const size = () => ({ width: 100, height: 50 });

// Two columns. `dir` is in column 0 between `above` and `below`; `right` is in column 1.
const prev = new Map<string, Pos>([
  ["above", { x: 0, y: 0 }],
  ["dir", { x: 0, y: 100 }],
  ["below", { x: 0, y: 200 }],
  ["right", { x: 300, y: 0 }],
]);
const kept = ["above", "below", "right"];
const added = ["a", "b", "c"];
const internal = [{ from: "a", to: "b" }];

function frameOf(pos: Map<string, Pos>, keys: Array<string>): Rect {
  return computeFrames(["dir"], () => ({ cards: keys, folders: [] }), pos, size).get("dir")!;
}

describe("expandInPlace", () => {
  const next = expandInPlace(prev, size, "dir", added, internal, kept);
  const frame = frameOf(next, added);

  it("puts the folder's frame where the folder card was", () => {
    expect([frame.x, frame.y]).toEqual([0, 100]);
    expect(Math.min(...added.map((k) => next.get(k)!.y))).toBe(100 + FRAME_INSET.top);
  });

  it("does not move cards above the folder in its column", () => {
    expect(next.get("above")).toEqual({ x: 0, y: 0 });
  });

  it("pushes cards below and to the right past the frame", () => {
    expect(next.get("below")!.x).toBe(0);
    expect(next.get("below")!.y).toBeGreaterThanOrEqual(frame.y + frame.height);
    expect(next.get("right")!.y).toBe(0);
    expect(next.get("right")!.x).toBeGreaterThanOrEqual(frame.x + frame.width);
  });
});

describe("collapseInPlace", () => {
  it("restores every card's position after expanding and collapsing the same folder", () => {
    const expanded = expandInPlace(prev, size, "dir", added, internal, kept);
    const collapsed = collapseInPlace(expanded, size, frameOf(expanded, added), "dir", kept);
    expect(collapsed).toEqual(
      new Map([
        ["above", { x: 0, y: 0 }],
        ["below", { x: 0, y: 200 }],
        ["right", { x: 300, y: 0 }],
        ["dir", { x: 0, y: 100 }],
      ]),
    );
  });
});

describe("layoutNested", () => {
  // Root holds card `top` and open folder `d:m`, which holds cards `m1`, `m2`.
  const box = (key: string) => ({ key, width: 100, height: 50 });
  const pos = layoutNested({
    cards: [box("top")],
    blocks: [{ key: "d:m", level: { cards: [box("m1"), box("m2")], blocks: [], edges: [] } }],
    edges: [{ from: "top", to: "d:m" }],
  });

  it("keeps a folder's cards inside its frame and no other card inside it", () => {
    const frame = computeFrames(["m"], () => ({ cards: ["m1", "m2"], folders: [] }), pos, size).get("m")!;
    const inside = (k: string) => {
      const p = pos.get(k)!;
      return p.x >= frame.x && p.x + 100 <= frame.x + frame.width && p.y >= frame.y && p.y + 50 <= frame.y + frame.height;
    };
    expect(inside("m1") && inside("m2")).toBe(true);
    expect(inside("top")).toBe(false);
  });
});

describe("resizeInPlace", () => {
  it("moves cards below a taller card in its column down by the extra height", () => {
    const heights = new Map([["dir", 80]]);
    const sizeOf = (k: string) => ({ width: 100, height: heights.get(k) ?? 50 });
    const out = resizeInPlace(prev, () => 50, sizeOf, (k) => ({ x: prev.get(k)!.x, width: 100 }));
    expect(out.get("below")).toEqual({ x: 0, y: 230 });
    expect(out.get("above")).toEqual(prev.get("above"));
    expect(out.get("right")).toEqual(prev.get("right"));
    expect(out.get("dir")).toEqual(prev.get("dir"));
  });

  it("clears the whole x-range it is given, e.g. an enclosing frame", () => {
    const sizeOf = (k: string) => ({ width: 100, height: k === "above" ? 70 : 50 });
    const out = resizeInPlace(prev, () => 50, sizeOf, () => ({ x: 0, width: 400 }));
    expect(out.get("dir")).toEqual({ x: 0, y: 120 });
    expect(out.get("below")).toEqual({ x: 0, y: 220 });
    // `right` starts at y = 0, above `above`'s old bottom, so it stays.
    expect(out.get("right")).toEqual(prev.get("right"));
  });
});
