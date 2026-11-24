import { it } from "vitest";
import type { Model } from "./model.ts";

it("uses a type-only import", () => {
  const m: Model = { id: "x" };
  void m;
});
