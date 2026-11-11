import { describe, expect, it } from "vitest";
import { collapseInPlace, expandInPlace, type Pos } from "../ui/src/layout.ts";

const size = () => ({ width: 100, height: 50 });

// Two columns. `dir` is in column 0 between `above` and `below`; `right` is in column 1.
const prev = new Map<string, Pos>([
  ["above", { x: 0, y: 0 }],
  ["dir", { x: 0, y: 100 }],
  ["below", { x: 0, y: 200 }],
  ["right", { x: 300, y: 0 }],
]);

describe("expandInPlace", () => {
  // Three children with a chain a -> b, c unconnected: two ranks wide, two cards tall.
  const next = expandInPlace(
    prev,
    size,
    "dir",
    ["a", "b", "c"],
    [{ from: "a", to: "b" }],
    ["above", "below", "right"],
  );

  it("places the block's top-left corner where the folder card was", () => {
    const xs = ["a", "b", "c"].map((k) => next.get(k)!.x);
    const ys = ["a", "b", "c"].map((k) => next.get(k)!.y);
    expect(Math.min(...xs)).toBe(0);
    expect(Math.min(...ys)).toBe(100);
  });

  it("does not move cards above the folder in its column", () => {
    expect(next.get("above")).toEqual({ x: 0, y: 0 });
  });

  it("pushes cards below the folder down and cards to the right sideways, past the block", () => {
    const blockBottom = Math.max(...["a", "b", "c"].map((k) => next.get(k)!.y + 50));
    const blockRight = Math.max(...["a", "b", "c"].map((k) => next.get(k)!.x + 100));
    expect(next.get("below")!.x).toBe(0);
    expect(next.get("below")!.y).toBeGreaterThanOrEqual(blockBottom);
    expect(next.get("right")!.y).toBe(0);
    expect(next.get("right")!.x).toBeGreaterThanOrEqual(blockRight);
  });
});

describe("collapseInPlace", () => {
  it("restores every card's position after expanding and collapsing the same folder", () => {
    const expanded = expandInPlace(prev, size, "dir", ["a", "b", "c"], [{ from: "a", to: "b" }], ["above", "below", "right"]);
    const collapsed = collapseInPlace(expanded, size, ["a", "b", "c"], "dir", ["above", "below", "right"]);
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
