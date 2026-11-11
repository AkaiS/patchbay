import { createHash } from "node:crypto";
import ts from "typescript";
import { loadEffectTable } from "../effects/table.ts";
import { loadProject, type Project } from "../program.ts";
import { sortEffects, type Extraction, type FileExtraction, type ImportEdge } from "../types.ts";
import { analyzeEffects } from "./effects.ts";
import { extractExports } from "./exports.ts";
import { extractFunctions } from "./functions.ts";
import { extractImports } from "./imports.ts";
import { extractTestIds } from "./tests.ts";

/**
 * Project symbols a file imports or re-exports, resolved through re-export chains to the
 * file that declares them. A namespace import (`import * as x`) is recorded as `<file>#*`.
 */
function importedSymbols(sf: ts.SourceFile, project: Project): { file: string; name: string }[] {
  const { checker } = project;
  const out = new Map<string, { file: string; name: string }>();
  const add = (file: string, name: string) => {
    if (project.sources.has(file)) out.set(`${file}#${name}`, { file, name });
  };
  const resolve = (id: ts.Identifier): void => {
    const sym = checker.getSymbolAtLocation(id);
    if (!sym || !(sym.flags & ts.SymbolFlags.Alias)) return;
    const target = checker.getAliasedSymbol(sym);
    for (const decl of target.declarations ?? []) {
      if (ts.isSourceFile(decl)) add(decl.fileName, "*");
      else add(decl.getSourceFile().fileName, target.name);
    }
  };
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && stmt.importClause) {
      if (stmt.importClause.name) resolve(stmt.importClause.name);
      const bindings = stmt.importClause.namedBindings;
      if (bindings && ts.isNamedImports(bindings)) bindings.elements.forEach((e) => resolve(e.name));
      if (bindings && ts.isNamespaceImport(bindings)) resolve(bindings.name);
    } else if (ts.isExportDeclaration(stmt) && stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
      stmt.exportClause.elements.forEach((e) => ts.isIdentifier(e.name) && resolve(e.name));
    }
  }
  return [...out.values()];
}

export function extract(rootDir: string): Extraction {
  const project = loadProject(rootDir);
  const table = loadEffectTable(project.root);
  const effects = analyzeEffects(project, table);
  const functions = extractFunctions(project, effects);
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
        uses: importedSymbols(sf, project)
          .filter((s) => s.file !== sf.fileName)
          .map((s) => `${project.rel(s.file)}#${s.name}`)
          .sort(),
        functions: functions.get(sf.fileName) ?? [],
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
    for (const { file } of importedSymbols(sf, project)) credit(file, ids);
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
