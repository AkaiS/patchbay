import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Fixture repos contain their own test files; they are inputs, not tests to run.
    include: ["test/*.test.ts"],
  },
});
