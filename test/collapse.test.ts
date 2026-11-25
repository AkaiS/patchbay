import { describe, expect, it } from "vitest";
import type { ContractDoc, GraphEdge } from "../src/server/api.ts";
import { buildTree, callEdges, dirStats, functionIndex, functionStatus, moduleContract } from "../src/modules.ts";
import { aggregateEdges, defaultExpanded, dirKey, fileKey, representative, subgraph, visibleNodes } from "../ui/src/graph.ts";
import type { AggregatedEdge } from "../ui/src/graph.ts";

function contract(source: string, extra: Partial<ContractDoc["derived"]> = {}): ContractDoc {
  const id = source.replace(/\.ts$/, "").replaceAll('/', "-");
  return {
    id,
    source,
    title: "",
    intent: [],
    effects_declared: {},
    exports_declared: [],
    invariants: [],
    contract_file: `.topology/contracts/${id}.contract.toml`,
    derived: {
      uses: [],
      functions: [],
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
const edges: Array<GraphEdge> = [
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
      { key: "d:packages/cli/src->d:packages/git/src", from: "d:packages/cli/src", to: "d:packages/git/src", count: 3, typeOnly: false, fresh: 0, newCalls: [] },
    ]);
  });

  it("expands breadth-first within the node budget", () => {
    // packages/cli/src/commands would make 5 visible nodes, so it stays collapsed.
    // packages/git/src and site hold one file each, so opening them would show nothing new.
    expect([...defaultExpanded(tree, 4)].sort()).toEqual(["", "packages", "packages/cli/src"]);
    expect(visibleNodes(tree, defaultExpanded(tree, 4))).toHaveLength(4);
  });
});

describe("moduleContract", () => {
  const fn = (name: string, exported: boolean) => ({
    name,
    exported,
    line: 1,
    end_line: 1,
    signature: "(): void",
    params: [],
    returns: "void",
    side_effects: [],
    effect_paths: [],
    calls: [],
    called_by: [],
    source_hash: "",
  });
  const git = contract("packages/git/src/index.ts");
  git.derived.functions = [fn("head", true), fn("tagOnly", true), fn("helper", false)];
  git.derived.exports = [{ name: "head", kind: "function" }, { name: "tagOnly", kind: "function" }];
  const tags = contract("packages/git/src/tags.ts");
  tags.derived.uses = ["packages/git/src/index.ts#tagOnly"];
  const cli = contract("packages/cli/src/index.ts");
  cli.derived.uses = ["packages/git/src/index.ts#head"];
  const tree = buildTree([git, tags, cli]);
  const fns = functionIndex(tree);
  const mod = moduleContract(tree, fns, "packages/git/src");

  it("puts only what outside files import in the interface", () => {
    expect(mod.interface.map((e) => [e.name, e.usedBy])).toEqual([["head", ["packages/cli/src/index.ts"]]]);
    expect(mod.interface[0].fn?.name).toBe("head");
  });

  it("counts exports used only inside the module as internal", () => {
    expect(mod.internal.map((r) => r.fn.name).sort()).toEqual(["helper", "tagOnly"]);
    expect(mod.files).toBe(2);
  });

  it("labels each function interface, exported or private", () => {
    const status = (name: string) => functionStatus(mod, fns.get(`packages/git/src/index.ts#${name}`)!);
    expect([status("head"), status("tagOnly"), status("helper")]).toEqual(["interface", "exported", "private"]);
  });

  it("gives the root an empty interface", () => {
    expect(moduleContract(tree, fns, "").interface).toEqual([]);
  });
});

describe("callEdges", () => {
  const call = (name: string, calls: Array<string>) => ({
    name,
    exported: true,
    line: 1,
    end_line: 1,
    signature: "",
    params: [],
    returns: "void",
    side_effects: [],
    effect_paths: [],
    calls,
    called_by: [],
    source_hash: "",
  });
  const a = contract("packages/cli/src/index.ts");
  a.derived.functions = [
    call("run", ["packages/git/src/index.ts#head", "packages/git/src/index.ts#tag", "packages/cli/src/index.ts#local"]),
    call("local", ["packages/git/src/index.ts#head"]),
  ];
  const b = contract("packages/git/src/index.ts");
  const tree = buildTree([a, b]);

  it("makes one edge per cross-file caller -> callee pair and skips same-file calls", () => {
    expect(callEdges(tree)).toHaveLength(3);
    expect(callEdges(tree).every((e) => e.from === "packages-cli-src-index" && e.to === "packages-git-src-index")).toBe(true);
  });

  it("counts the pairs on the aggregated edge", () => {
    const [edge] = aggregateEdges(tree, new Set(["", "packages", "packages/cli/src", "packages/git/src"]), callEdges(tree));
    expect(edge.count).toBe(3);
  });

  it("counts the new calls on the aggregated edge (SPEC §4.4)", () => {
    const pairs = callEdges(tree).length;
    const [first] = [...tree.contracts.values()].flatMap((c) => c.derived.functions.flatMap((fn) => fn.calls.filter((to) => !to.startsWith(c.source + "#")).map((to) => ({ from: `${c.source}#${fn.name}`, to, effects: ["fs_write"] }))));
    const marked = callEdges(tree, new Map([[`${first.from}->${first.to}`, first]]));
    expect(marked.filter((e) => e.new)).toHaveLength(1);
    expect(marked).toHaveLength(pairs);
    const [edge] = aggregateEdges(tree, new Set(["", "packages", "packages/cli/src", "packages/git/src"]), marked);
    expect(edge.fresh).toBe(1);
    expect(edge.newCalls).toEqual([first]);
  });
});

describe("subgraph", () => {
  const e = (from: string, to: string): AggregatedEdge => ({ key: `${from}->${to}`, from, to, count: 1, typeOnly: false, fresh: 0, newCalls: [] });
  // a → b → c → d, and e → b
  const edges = [e("a", "b"), e("b", "c"), e("c", "d"), e("e", "b")];

  it("keeps the core cards, the cards one edge away, and every edge between them", () => {
    const s = subgraph(edges, ["b"], true);
    expect([...s.members].sort()).toEqual(["a", "b", "c", "e"]);
    expect(s.edges.map((x) => x.key)).toEqual(["a->b", "b->c", "e->b"]);
  });

  it("keeps only edges among the core cards without neighbors", () => {
    const s = subgraph(edges, ["a", "c", "d"], false);
    expect([...s.members].sort()).toEqual(["a", "c", "d"]);
    expect(s.edges.map((x) => x.key)).toEqual(["c->d"]);
  });
});
