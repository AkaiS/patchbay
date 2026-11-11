import { it } from "vitest";
import { persist } from "./index.ts";
import { makeValue } from "./test-utils.ts";

it("persists through the barrel", async () => {
  await persist(makeValue());
});
