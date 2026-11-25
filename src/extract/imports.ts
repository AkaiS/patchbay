import { builtinModules } from "node:module";
import ts from "typescript";
import type { Project } from "../program.ts";

const BUILTINS = new Set(builtinModules);

export interface FileImports {
  /** Absolute path of an imported project file -> true if every import of it is type-only. */
  local: Map<string, boolean>;
  /** External package names, with Node builtins written as `node:<name>`. */
  external: Array<string>;
}

function packageName(specifier: string): string {
  const bare = specifier.replace(/^node:/, "");
  if (BUILTINS.has(bare) || BUILTINS.has(bare.split("/")[0])) { return `node:${bare.split("/")[0]}`; }
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

export function extractImports(sf: ts.SourceFile, project: Project): FileImports {
  const local = new Map<string, boolean>();
  const external = new Set<string>();

  const record = (specifier: string, typeOnly: boolean) => {
    const resolved = project.resolve(specifier, sf.fileName);
    if (resolved && (project.sources.has(resolved) || project.tests.has(resolved))) {
      local.set(resolved, (local.get(resolved) ?? true) && typeOnly);
    } else if (!specifier.startsWith(".") && !specifier.startsWith("/")) {
      external.add(packageName(specifier));
    }
  };

  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      const typeOnly =
        !!clause &&
        (clause.isTypeOnly ||
          (!clause.name &&
            !!clause.namedBindings &&
            ts.isNamedImports(clause.namedBindings) &&
            clause.namedBindings.elements.length > 0 &&
            clause.namedBindings.elements.every((e) => e.isTypeOnly)));
      record(node.moduleSpecifier.text, typeOnly);
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      record(node.moduleSpecifier.text, node.isTypeOnly);
    } else if (
      ts.isCallExpression(node) &&
      node.arguments.length === 1 &&
      ts.isStringLiteralLike(node.arguments[0]) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require"))
    ) {
      record(node.arguments[0].text, false);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);

  return { local, external: [...external].sort() };
}
