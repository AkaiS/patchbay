import { it } from "vitest";
import * as shapes from "./shapes.ts";

it("reads the shape version", () => {
  void shapes.SHAPE_VERSION;
});
