import { createHash } from "node:crypto";
import ts from "typescript";
import { loadEffectTable } from "../effects/table.ts";
import { loadProject, type Project } from "../program.ts";
import { sortEffects, type Extraction, type FileExtraction, type ImportEdge } from "../types.ts";
import { analyzeEffects } from "./effects.ts";
import { extractExports } from "./exports.ts";
import { extractImports } from "./imports.ts";
import { extractTestIds } from "./tests.ts";

/** Project files that declare the symbols a file imports (following re-export chains). */
function importedSymbolFiles(sf: ts.SourceFile, project: Project): Set<string> {
  const { checker } = project;
  const out = new Set<string>();
  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || !stmt.importClause) continue;
    const names: ts.Identifier[] = [];
    if (stmt.importClause.name) names.push(stmt.importClause.name);
    const bindings = stmt.importClause.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) names.push(...bindings.elements.map((e) => e.name));
    for (const name of names) {
      const sym = checker.getSymbolAtLocation(name);
      if (!sym || !(sym.flags & ts.SymbolFlags.Alias)) continue;
      for (const decl of checker.getAliasedSymbol(sym).declarations ?? []) {
        const file = decl.getSourceFile().fileName;
        if (project.sources.has(file)) out.add(file);
      }
    }
  }
  return out;
}

export function extract(rootDir: string): Extraction {
  const project = loadProject(rootDir);
  const table = loadEffectTable(project.root);
  const effects = analyzeEffects(project, table);
  const { program } = project;

  const files: FileExtraction[] = [];
  const byPath = new Map<string, FileExtraction>();
  const edges: ImportEdge[] = [];

  for (const sf of program.getSourceFiles()) {
    if (!project.sources.has(sf.fileName)) continue;
    const imports = extractImports(sf, project);
    const { exports, stateTypes } = extractExports(sf, project, effects);
    const source = project.rel(sf.fileName);
    const localSources = [...imports.local].filter(([abs]) => project.sources.has(abs));
    const file: FileExtraction = {
      source,
      derived: {
        exports,
        imports: localSources.map(([abs]) => project.rel(abs)).sort(),
        external_imports: imports.external,
        side_effects: sortEffects(effects.fileEffects(sf.fileName)),
        state_types: stateTypes,
        tests: [],
        source_hash: "sha256:" + createHash("sha256").update(sf.text).digest("hex"),
      },
    };
    for (const [abs, typeOnly] of localSources) {
      edges.push({ from: source, to: project.rel(abs), type_only: typeOnly });
    }
    files.push(file);
    byPath.set(sf.fileName, file);
  }

  // Link each test to (a) the source files its test file imports and (b) the files
  // that declare the symbols it imports, so a test importing through a barrel
  // also credits the file the function is defined in.
  const tests = new Map<string, Set<string>>();
  const credit = (abs: string, ids: Iterable<string>) => {
    if (!byPath.has(abs)) return;
    let set = tests.get(abs);
    if (!set) tests.set(abs, (set = new Set()));
    for (const id of ids) set.add(id);
  };
  let testCount = 0;
  const testFiles: string[] = [];
  for (const sf of program.getSourceFiles()) {
    if (!project.tests.has(sf.fileName)) continue;
    const rel = project.rel(sf.fileName);
    const ids = extractTestIds(sf, rel);
    if (ids.length === 0) continue;
    testFiles.push(rel);
    testCount += ids.length;
    for (const abs of extractImports(sf, project).local.keys()) credit(abs, ids);
    for (const abs of importedSymbolFiles(sf, project)) credit(abs, ids);
  }

  // (c) A barrel's re-exports are tested wherever the re-exported file is tested.
  const reexportTests = new Map<string, Set<string>>();
  for (const [abs, file] of byPath) {
    const sources = new Set(
      file.derived.exports.flatMap((e) => (e.reexported_from ? [e.reexported_from] : [])),
    );
    const inherited = new Set<string>();
    for (const src of sources) {
      for (const id of tests.get(project.root + "/" + src) ?? []) inherited.add(id);
    }
    reexportTests.set(abs, inherited);
  }
  for (const [abs, inherited] of reexportTests) credit(abs, inherited);

  for (const [abs, file] of byPath) file.derived.tests = [...(tests.get(abs) ?? [])].sort();

  files.sort((a, b) => a.source.localeCompare(b.source));
  edges.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  return { root: project.root, files, edges, testFiles: testFiles.sort(), testCount };
}
