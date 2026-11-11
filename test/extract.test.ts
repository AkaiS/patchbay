import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse as parseToml } from "smol-toml";
import { describe, expect, it } from "vitest";
import { extract } from "../src/extract/index.ts";
import { writeTopology } from "../src/topology/write.ts";
import type { Extraction, FileExtraction } from "../src/types.ts";

const FIXTURES = path.join(import.meta.dirname, "fixtures");

function file(extraction: Extraction, source: string): FileExtraction {
  const f = extraction.files.find((x) => x.source === source);
  if (!f) throw new Error(`no extraction for ${source}; have ${extraction.files.map((x) => x.source)}`);
  return f;
}

function exportNamed(f: FileExtraction, name: string) {
  const e = f.derived.exports.find((x) => x.name === name);
  if (!e) throw new Error(`no export ${name} in ${f.source}`);
  return e;
}

describe("extract: basic fixture", () => {
  const ex = extract(path.join(FIXTURES, "basic"));

  it("creates one contract per source file and excludes tests, test helpers and .d.ts files", () => {
    expect(ex.files.map((f) => f.source)).toEqual([
      "src/api.ts",
      "src/batch.ts",
      "src/index.ts",
      "src/net.ts",
      "src/pool-user.ts",
      "src/pool.ts",
      "src/pure.ts",
      "src/service.ts",
      "src/store.ts",
      "src/user-repo.ts",
    ]);
  });

  it("detects direct fs effects, including renamed named imports", () => {
    const store = file(ex, "src/store.ts");
    expect(store.derived.side_effects).toEqual(["fs_read", "fs_write"]);
    expect(exportNamed(store, "save").side_effects).toEqual(["fs_write"]);
    expect(exportNamed(store, "load").side_effects).toEqual(["fs_read"]);
  });

  it("propagates effects through calls, callbacks passed by reference, and this-methods", () => {
    const service = file(ex, "src/service.ts");
    expect(exportNamed(service, "persist").side_effects).toEqual(["fs_write"]);
    expect(exportNamed(service, "loadAll").side_effects).toEqual(["fs_read"]);
    expect(exportNamed(service, "stamp").side_effects).toEqual(["clock"]);
    expect(exportNamed(service, "Archiver").side_effects).toEqual(["fs_write"]);
  });

  it("detects global fetch and process.env", () => {
    expect(file(ex, "src/net.ts").derived.side_effects).toEqual(["net_out", "env_read"]);
  });

  it("matches methods on typed client instances by the declaring module", () => {
    const repo = file(ex, "src/user-repo.ts");
    expect(exportNamed(repo, "listUsers").side_effects).toEqual(["db_read"]);
    expect(exportNamed(repo, "addUser").side_effects).toEqual(["db_write"]);
  });

  it("follows a function passed into a module-level constructed value", () => {
    expect(exportNamed(file(ex, "src/batch.ts"), "loadOne").side_effects).toEqual(["net_out"]);
  });

  it("traces a client built from an uninstalled module through a local default export", () => {
    expect(exportNamed(file(ex, "src/pool-user.ts"), "rows").side_effects).toEqual(["db_read", "db_write"]);
  });

  it("reports pure functions as having no effects", () => {
    const pure = file(ex, "src/pure.ts");
    expect(exportNamed(pure, "add").side_effects).toBeUndefined();
    expect(exportNamed(pure, "shuffle").side_effects).toEqual(["random"]);
  });

  it("extracts signatures and state types", () => {
    const pure = file(ex, "src/pure.ts");
    expect(exportNamed(pure, "add").signature).toBe("(a: number, b: number): number");
    expect(pure.derived.state_types).toEqual([
      { name: "JobState", values: ["queued", "running", "done"] },
      { name: "Color", values: ["Red", "Green"] },
    ]);
  });

  it("records re-exports and import edges, marking type-only imports", () => {
    const index = file(ex, "src/index.ts");
    expect(exportNamed(index, "persist").reexported_from).toBe("src/service.ts");
    expect(index.derived.side_effects).toEqual(["fs_write"]);
    expect(ex.edges.filter((e) => e.from === "src/index.ts")).toEqual([
      { from: "src/index.ts", to: "src/pure.ts", type_only: true },
      { from: "src/index.ts", to: "src/service.ts", type_only: false },
    ]);
    expect(file(ex, "src/store.ts").derived.external_imports).toEqual(["node:fs"]);
  });

  it("links test IDs to the source files their test file imports", () => {
    expect(file(ex, "src/store.ts").derived.tests).toEqual([
      "src/store.test.ts > store > load > handles missing files",
      "src/store.test.ts > store > load > reads it back",
      "src/store.test.ts > store > saves a value",
    ]);
    expect(ex.testCount).toBe(4);
  });

  it("credits a test that imports through a barrel to both the barrel and the declaring file", () => {
    const id = "src/service.test.ts > persists through the barrel";
    expect(file(ex, "src/index.ts").derived.tests).toEqual([id]);
    expect(file(ex, "src/service.ts").derived.tests).toEqual([id]);
  });

  it("credits a barrel that no test imports with the tests of the files it re-exports from", () => {
    // api.ts only re-exports `load` from store.ts.
    expect(file(ex, "src/api.ts").derived.tests).toEqual(file(ex, "src/store.ts").derived.tests);
  });
});

describe("extract: monorepo fixture", () => {
  const ex = extract(path.join(FIXTURES, "monorepo"));

  it("resolves workspace package imports to source and propagates effects across packages", () => {
    const cli = file(ex, "packages/cli/src/index.ts");
    expect(cli.derived.imports).toEqual(["packages/git/src/index.ts"]);
    expect(exportNamed(cli, "version").side_effects).toEqual(["process_spawn"]);
  });

  it("detects effects from an import whose package is not installed", () => {
    expect(file(ex, "packages/git/src/index.ts").derived.side_effects).toEqual(["process_spawn"]);
  });
});

describe("writeTopology", () => {
  it("writes contract files and graph.json, and keeps authored fields on re-run", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-"));
    fs.cpSync(path.join(FIXTURES, "basic"), tmp, { recursive: true });

    writeTopology(extract(tmp));
    const contractPath = path.join(tmp, ".topology/contracts/src-store.contract.toml");
    const first = parseToml(fs.readFileSync(contractPath, "utf8")) as Record<string, any>;
    expect(first.id).toBe("src-store");
    expect(first.purpose).toBe("");
    expect(first.derived.side_effects).toEqual(["fs_read", "fs_write"]);

    fs.writeFileSync(
      contractPath,
      fs.readFileSync(contractPath, "utf8").replace('purpose = ""', 'purpose = "Reads and writes values on disk."'),
    );
    const second = writeTopology(extract(tmp));
    const after = parseToml(fs.readFileSync(contractPath, "utf8")) as Record<string, any>;
    expect(after.purpose).toBe("Reads and writes values on disk.");
    expect(second.created).toBe(0);

    const graph = JSON.parse(fs.readFileSync(path.join(tmp, ".topology/graph.json"), "utf8"));
    expect(graph.nodes).toHaveLength(10);
    expect(graph.edges).toContainEqual({ kind: "imports", from: "src-service", to: "src-store", type_only: false });
    expect(fs.readFileSync(path.join(tmp, ".topology/.gitignore"), "utf8")).toBe(".streams/\n");
  });
});
