import { it } from "vitest";
import { Model } from "./model.ts";

it("imports an interface without the type keyword", () => {
  const m: Model = { id: "x" };
  void m;
});
