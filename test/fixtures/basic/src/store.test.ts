import { describe, it } from "vitest";
import { load, save } from "./store.ts";

describe("store", () => {
  it("saves a value", async () => {
    await save("/tmp/x", "1");
  });
  describe("load", () => {
    it("reads it back", async () => {
      await load("/tmp/x");
    });
    it.skip(`handles missing files`, () => {});
  });
});
