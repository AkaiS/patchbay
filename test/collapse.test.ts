import { describe, expect, it } from "vitest";
import type { ContractDoc, GraphEdge } from "../src/server/api.ts";
import {
  aggregateEdges,
  buildTree,
  defaultExpanded,
  dirKey,
  dirStats,
  fileKey,
  representative,
  visibleNodes,
} from "../ui/src/graph.ts";

function contract(source: string, extra: Partial<ContractDoc["derived"]> = {}): ContractDoc {
  const id = source.replace(/\.ts$/, "").replace(/\//g, "-");
  return {
    id,
    source,
    title: "",
    purpose: "",
    side_effects_declared: [],
    invariants: [],
    contract_file: `.topology/contracts/${id}.contract.toml`,
    derived: {
      exports: [],
      imports: [],
      external_imports: [],
      side_effects: [],
      state_types: [],
      tests: [],
      source_hash: "",
      ...extra,
    },
  };
}

const contracts = [
  contract("packages/git/src/index.ts", { side_effects: ["process_spawn"], tests: ["t1"] }),
  contract("packages/cli/src/index.ts", { side_effects: ["fs_read"] }),
  contract("packages/cli/src/commands/add.ts", { side_effects: ["fs_write"], tests: ["t2"] }),
  contract("packages/cli/src/commands/version.ts"),
  contract("site/data.ts"),
];
const edges: GraphEdge[] = [
  { kind: "imports", from: "packages-cli-src-index", to: "packages-git-src-index", type_only: false },
  { kind: "imports", from: "packages-cli-src-commands-add", to: "packages-git-src-index", type_only: false },
  { kind: "imports", from: "packages-cli-src-commands-version", to: "packages-git-src-index", type_only: true },
  { kind: "imports", from: "packages-cli-src-commands-add", to: "packages-cli-src-index", type_only: false },
];

describe("buildTree", () => {
  const tree = buildTree(contracts);

  it("merges directories that only wrap one subdirectory", () => {
    const packages = tree.dirs.get("packages")!;
    expect(packages.childDirs).toEqual(["packages/cli/src", "packages/git/src"]);
    expect(tree.dirs.get("packages/git/src")!.label).toBe("git/src");
    expect(tree.dirs.has("packages/git")).toBe(false);
  });

  it("aggregates stats over every file under a directory", () => {
    expect(dirStats(tree, "packages/cli/src")).toEqual({
      files: 3,
      exports: 0,
      sideEffects: ["fs_read", "fs_write"],
      tests: 1,
      untested: 2,
    });
  });
});

describe("collapse", () => {
  const tree = buildTree(contracts);

  it("shows collapsed directories as single nodes", () => {
    expect(visibleNodes(tree, new Set([""]))).toEqual([
      { kind: "dir", key: "d:packages", path: "packages" },
      { kind: "dir", key: "d:site", path: "site" },
    ]);
  });

  it("maps a file to its outermost collapsed ancestor", () => {
    const expanded = new Set(["", "packages"]);
    expect(representative(tree, expanded, "packages-cli-src-commands-add")).toBe(dirKey("packages/cli/src"));
    expanded.add("packages/cli/src");
    expect(representative(tree, expanded, "packages-cli-src-commands-add")).toBe(dirKey("packages/cli/src/commands"));
    expanded.add("packages/cli/src/commands");
    expect(representative(tree, expanded, "packages-cli-src-commands-add")).toBe(fileKey("packages-cli-src-commands-add"));
  });

  it("merges edges between collapsed nodes, counts them, and drops edges inside one node", () => {
    const expanded = new Set(["", "packages"]);
    expect(aggregateEdges(tree, expanded, edges)).toEqual([
      { key: "d:packages/cli/src->d:packages/git/src", from: "d:packages/cli/src", to: "d:packages/git/src", count: 3, typeOnly: false },
    ]);
  });

  it("expands breadth-first within the node budget", () => {
    // packages/cli/src/commands would make 5 visible nodes, so it stays collapsed.
    expect([...defaultExpanded(tree, 4)].sort()).toEqual([
      "",
      "packages",
      "packages/cli/src",
      "packages/git/src",
      "site",
    ]);
    expect(visibleNodes(tree, defaultExpanded(tree, 4))).toHaveLength(4);
  });
});
