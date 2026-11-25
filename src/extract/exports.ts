import ts from "typescript";
import type { Project } from "../program.ts";
import { sortEffects } from "../types.ts";
import type { ExportInfo, ExportKind, StateType } from "../types.ts";
import type { EffectAnalysis } from "./effects.ts";

const MAX_TYPE_TEXT = 200;

function truncate(text: string): string {
  const oneLine = text.replaceAll(/\s+/g, " ");
  return oneLine.length > MAX_TYPE_TEXT ? oneLine.slice(0, MAX_TYPE_TEXT - 1) + "…" : oneLine;
}

function isFunctionValue(node: ts.Node | undefined): boolean {
  return !!node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));
}

function kindOf(decl: ts.Declaration | undefined): ExportKind {
  if (!decl) { return "unknown"; }
  if (ts.isFunctionDeclaration(decl)) { return "function"; }
  if (ts.isVariableDeclaration(decl)) { return isFunctionValue(decl.initializer) ? "function" : "const"; }
  if (ts.isClassDeclaration(decl)) { return "class"; }
  if (ts.isInterfaceDeclaration(decl)) { return "interface"; }
  if (ts.isTypeAliasDeclaration(decl)) { return "type"; }
  if (ts.isEnumDeclaration(decl)) { return "enum"; }
  if (ts.isModuleDeclaration(decl)) { return "namespace"; }
  if (ts.isExportAssignment(decl)) { return "const"; }
  return "unknown";
}

export interface FileExports {
  exports: Array<ExportInfo>;
  stateTypes: Array<StateType>;
}

export function extractExports(sf: ts.SourceFile, project: Project, effects: EffectAnalysis): FileExports {
  const { checker } = project;
  const moduleSymbol = checker.getSymbolAtLocation(sf);
  if (!moduleSymbol) { return { exports: [], stateTypes: [] }; }

  const exports: Array<ExportInfo> = [];
  const stateTypes: Array<StateType> = [];

  for (const sym of checker.getExportsOfModule(moduleSymbol)) {
    const target = sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
    const decl = target.declarations?.[0];
    const kind = kindOf(decl);
    const info: ExportInfo = { name: sym.name, kind };

    if (decl) {
      const declFile = decl.getSourceFile().fileName;
      if (declFile !== sf.fileName && project.sources.has(declFile)) {
        info.reexported_from = project.rel(declFile);
      }

      if (kind === "function") {
        const type = checker.getTypeOfSymbolAtLocation(target, decl);
        const sigs = type.getCallSignatures();
        if (sigs.length > 0) {
          info.signature = truncate(checker.signatureToString(sigs[0]));
          if (sigs.length > 1) { info.signature += ` (+${sigs.length - 1} overloads)`; }
        }
      } else if (kind === "const") {
        info.signature = truncate(checker.typeToString(checker.getTypeOfSymbolAtLocation(target, decl)));
      }

      if (kind === "function" || kind === "class" || kind === "const") {
        const fx = sortEffects(effects.declarationEffects(decl));
        if (fx.length > 0) { info.side_effects = fx; }
      }

      // State types: string-literal unions and enums declared in this file.
      if (declFile === sf.fileName) {
        if (ts.isTypeAliasDeclaration(decl)) {
          const type = checker.getTypeAtLocation(decl.name);
          if (type.isUnion() && type.types.length > 1 && type.types.every((t) => t.isStringLiteral())) {
            stateTypes.push({
              name: sym.name,
              values: type.types.map((t) => (t as ts.StringLiteralType).value),
            });
          }
        } else if (ts.isEnumDeclaration(decl)) {
          stateTypes.push({ name: sym.name, values: decl.members.map((m) => m.name.getText(sf)) });
        }
      }
    }
    exports.push(info);
  }
  return { exports, stateTypes };
}
