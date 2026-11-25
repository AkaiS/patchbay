import { createHash } from "node:crypto";
import ts from "typescript";
import { loadEffectTable } from "../effects/table.ts";
import { loadProject } from "../program.ts";
import type { Project } from "../program.ts";
import { sortEffects } from "../types.ts";
import type { Extraction, FileExtraction, ImportEdge } from "../types.ts";
import { analyzeEffects } from "./effects.ts";
import { extractExports } from "./exports.ts";
import { extractFunctions } from "./functions.ts";
import { extractImports } from "./imports.ts";
import { extractTestIds } from "./tests.ts";

/**
 * Project symbols a file imports or re-exports, resolved through re-export chains to the
 * file that declares them. A namespace import (`import * as x`) is recorded as `<file>#*`.
 */
function importedSymbols(sf: ts.SourceFile, project: Project): Array<{ file: string; name: string }> {
  const { checker } = project;
  const out = new Map<string, { file: string; name: string }>();
  const add = (file: string, name: string) => {
    if (project.sources.has(file)) { out.set(`${file}#${name}`, { file, name }); }
  };
  const resolve = (id: ts.Identifier): void => {
    const sym = checker.getSymbolAtLocation(id);
    if (!sym || !(sym.flags & ts.SymbolFlags.Alias)) { return; }
    const target = checker.getAliasedSymbol(sym);
    for (const decl of target.declarations ?? []) {
      if (ts.isSourceFile(decl)) { add(decl.fileName, "*"); }
      else { add(decl.getSourceFile().fileName, target.name); }
    }
  };
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && stmt.importClause) {
      if (stmt.importClause.name) { resolve(stmt.importClause.name); }
      const bindings = stmt.importClause.namedBindings;
      if (bindings && ts.isNamedImports(bindings)) { bindings.elements.forEach((e) => resolve(e.name)); }
      if (bindings && ts.isNamespaceImport(bindings)) { resolve(bindings.name); }
    } else if (ts.isExportDeclaration(stmt) && stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
      stmt.exportClause.elements.forEach((e) => ts.isIdentifier(e.name) && resolve(e.name));
    }
  }
  return [...out.values()];
}

/** What a test file imports at runtime, used to credit its tests (SPEC §6.2). */
interface RuntimeImports {
  /** Project files with at least one runtime import: a value binding, a side-effect import, `import()` or `require()`. */
  files: Set<string>;
  /** Imported values, resolved through re-export chains to their declaring symbol. */
  symbols: Set<ts.Symbol>;
  /** Files imported as a namespace (`import * as x`): every runtime symbol of the file counts as imported. */
  namespaces: Set<string>;
}

/**
 * The runtime imports of a test file. An import written as type-only, or whose target has
 * no runtime value (an interface imported without `type`), is skipped.
 */
function runtimeImports(sf: ts.SourceFile, project: Project): RuntimeImports {
  const { checker } = project;
  const out: RuntimeImports = { files: new Set(), symbols: new Set(), namespaces: new Set() };
  const fileOf = (specifier: ts.Expression) =>
    ts.isStringLiteralLike(specifier) ? project.resolve(specifier.text, sf.fileName) : undefined;
  /** Records the value an import binding resolves to; returns false when it is a type. */
  const value = (id: ts.Identifier): boolean => {
    const sym = checker.getSymbolAtLocation(id);
    if (!sym) { return false; }
    const target = sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
    if (!(target.flags & ts.SymbolFlags.Value)) { return false; }
    const decl = target.declarations?.[0];
    if (decl && ts.isSourceFile(decl)) { out.namespaces.add(decl.fileName); }
    else { out.symbols.add(target); }
    return true;
  };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) {
      const file = fileOf(node.moduleSpecifier);
      const clause = node.importClause;
      let runtime = !clause;
      if (clause && !clause.isTypeOnly) {
        if (clause.name && value(clause.name)) { runtime = true; }
        const bindings = clause.namedBindings;
        if (bindings && ts.isNamespaceImport(bindings) && value(bindings.name)) { runtime = true; }
        if (bindings && ts.isNamedImports(bindings)) {
          for (const e of bindings.elements) { if (!e.isTypeOnly && value(e.name)) { runtime = true; } }
        }
      }
      if (file && runtime) { out.files.add(file); }
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && !node.isTypeOnly) {
      const file = fileOf(node.moduleSpecifier);
      if (file) { out.files.add(file); }
    } else if (
      ts.isCallExpression(node) &&
      node.arguments.length === 1 &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require"))
    ) {
      const file = fileOf(node.arguments[0]);
      if (file) { out.files.add(file); }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

export function extract(rootDir: string): Extraction {
  const project = loadProject(rootDir);
  const table = loadEffectTable(project.root);
  const effects = analyzeEffects(project, table);
  const functions = extractFunctions(project, effects);
  const { program, checker } = project;

  const files: Array<FileExtraction> = [];
  const byPath = new Map<string, FileExtraction>();
  const edges: Array<ImportEdge> = [];

  for (const sf of program.getSourceFiles()) {
    if (!project.sources.has(sf.fileName)) { continue; }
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

  // Credit each test (SPEC §6.2) to (a) the source files its test file imports at runtime
  // and (b) the files declaring the values it imports, so a test importing through a
  // barrel also credits the file the function is defined in. Type-only imports credit nothing.
  const tests = new Map<string, Set<string>>();
  const credit = (abs: string, ids: Iterable<string>) => {
    if (!byPath.has(abs)) { return; }
    let set = tests.get(abs);
    if (!set) { tests.set(abs, (set = new Set())); }
    for (const id of ids) { set.add(id); }
  };
  const add = <K>(map: Map<K, Set<string>>, key: K, ids: Array<string>) => {
    let set = map.get(key);
    if (!set) { map.set(key, (set = new Set())); }
    ids.forEach((id) => set.add(id));
  };
  const bySymbol = new Map<ts.Symbol, Set<string>>();
  const byNamespace = new Map<string, Set<string>>();
  const testIds: Array<string> = [];
  const testFiles: Array<string> = [];
  for (const sf of program.getSourceFiles()) {
    if (!project.tests.has(sf.fileName)) { continue; }
    const rel = project.rel(sf.fileName);
    const ids = extractTestIds(sf, rel);
    if (ids.length === 0) { continue; }
    testFiles.push(rel);
    testIds.push(...ids);
    const runtime = runtimeImports(sf, project);
    for (const abs of runtime.files) { credit(abs, ids); }
    for (const sym of runtime.symbols) {
      for (const decl of sym.declarations ?? []) { credit(decl.getSourceFile().fileName, ids); }
      add(bySymbol, sym, ids);
    }
    for (const abs of runtime.namespaces) {
      credit(abs, ids);
      add(byNamespace, abs, ids);
    }
  }

  // (c) A barrel gets the tests that import, from anywhere, a value it re-exports.
  // Tests that import through the barrel itself are already credited by (a).
  for (const abs of byPath.keys()) {
    const sf = program.getSourceFile(abs);
    const moduleSymbol = sf && checker.getSymbolAtLocation(sf);
    if (!moduleSymbol) { continue; }
    for (const sym of checker.getExportsOfModule(moduleSymbol)) {
      if (!(sym.flags & ts.SymbolFlags.Alias)) { continue; }
      const target = checker.getAliasedSymbol(sym);
      if (!(target.flags & ts.SymbolFlags.Value)) { continue; }
      const declFile = target.declarations?.[0]?.getSourceFile().fileName;
      if (!declFile || declFile === abs) { continue; }
      credit(abs, bySymbol.get(target) ?? []);
      credit(abs, byNamespace.get(declFile) ?? []);
    }
  }

  for (const [abs, file] of byPath) { file.derived.tests = [...(tests.get(abs) ?? [])].sort(); }

  files.sort((a, b) => a.source.localeCompare(b.source));
  edges.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  return { root: project.root, files, edges, testFiles: testFiles.sort(), testIds: testIds.sort(), testCount: testIds.length };
}
