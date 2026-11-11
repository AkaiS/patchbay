import { createHash } from "node:crypto";
import { loadEffectTable } from "../effects/table.ts";
import { loadProject } from "../program.ts";
import { sortEffects, type Extraction, type FileExtraction, type ImportEdge } from "../types.ts";
import { analyzeEffects } from "./effects.ts";
import { extractExports } from "./exports.ts";
import { extractImports } from "./imports.ts";
import { extractTestIds } from "./tests.ts";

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

  // Link each test to the source files its test file imports directly.
  let testCount = 0;
  const testFiles: string[] = [];
  for (const sf of program.getSourceFiles()) {
    if (!project.tests.has(sf.fileName)) continue;
    const rel = project.rel(sf.fileName);
    const ids = extractTestIds(sf, rel);
    if (ids.length === 0) continue;
    testFiles.push(rel);
    testCount += ids.length;
    for (const abs of extractImports(sf, project).local.keys()) {
      byPath.get(abs)?.derived.tests.push(...ids);
    }
  }
  for (const f of files) f.derived.tests.sort();

  files.sort((a, b) => a.source.localeCompare(b.source));
  edges.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  return { root: project.root, files, edges, testFiles: testFiles.sort(), testCount };
}
