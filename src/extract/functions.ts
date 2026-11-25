import { createHash } from "node:crypto";
import ts from "typescript";
import type { Project } from "../program.ts";
import { sortEffects } from "../types.ts";
import type { FunctionContract, ParamInfo, TypeField } from "../types.ts";
import type { EffectAnalysis, Unit } from "./effects.ts";

const MAX_TYPE_TEXT = 120;
const MAX_FIELDS = 15;
export const TOP_LEVEL = "(top level)";

function truncate(text: string): string {
  const oneLine = text.replaceAll(/\s+/g, " ");
  return oneLine.length > MAX_TYPE_TEXT ? oneLine.slice(0, MAX_TYPE_TEXT - 1) + "…" : oneLine;
}

type FunctionNode = ts.SignatureDeclaration & { body?: ts.Node };

interface NamedFunction {
  name: string;
  node: FunctionNode;
  /** Declaration checked against the module's exports (the function, variable or class). */
  exportDecl: ts.Node;
  /** False for `private` / `#private` class members even when the class is exported. */
  canExport: boolean;
  unit: Unit;
}

function isFunctionValue(n: ts.Node | undefined): n is ts.ArrowFunction | ts.FunctionExpression {
  return !!n && (ts.isArrowFunction(n) || ts.isFunctionExpression(n)) && n.body !== undefined;
}

/** `x satisfies T`, `x as T`, `(x)` -> `x`. */
function unwrapExpression(e: ts.Expression): ts.Expression {
  while (ts.isSatisfiesExpression(e) || ts.isAsExpression(e) || ts.isParenthesizedExpression(e)) { e = e.expression; }
  return e;
}

/** Module-level functions, module-level `const f = () => …`, and methods of module-level classes. */
function namedFunctions(sf: ts.SourceFile, effects: EffectAnalysis): Array<NamedFunction> {
  const out: Array<NamedFunction> = [];
  const add = (name: string, node: FunctionNode, exportDecl: ts.Node, canExport = true) => {
    const unit = effects.unitOf(node);
    if (unit) { out.push({ name, node, exportDecl, canExport, unit }); }
  };
  for (const stmt of sf.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.body) {
      add(stmt.name?.text ?? "default", stmt, stmt);
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && isFunctionValue(decl.initializer)) {
          add(decl.name.text, decl.initializer, decl);
        }
        // `const api = { save: () => …, load() { … } }` -> `api.save`, `api.load`.
        const init = decl.initializer && unwrapExpression(decl.initializer);
        if (ts.isIdentifier(decl.name) && init && ts.isObjectLiteralExpression(init)) {
          for (const prop of init.properties) {
            const propName = prop.name && (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) ? prop.name.text : undefined;
            if (!propName) { continue; }
            if (ts.isPropertyAssignment(prop) && isFunctionValue(prop.initializer)) {
              add(`${decl.name.text}.${propName}`, prop.initializer, decl);
            } else if (ts.isMethodDeclaration(prop) && prop.body) {
              add(`${decl.name.text}.${propName}`, prop, decl);
            }
          }
        }
      }
    } else if (ts.isClassDeclaration(stmt)) {
      const cls = stmt.name?.text ?? "default";
      for (const m of stmt.members) {
        const isPrivate =
          (ts.getCombinedModifierFlags(m) & ts.ModifierFlags.Private) !== 0 ||
          (!!m.name && ts.isPrivateIdentifier(m.name));
        const memberName = m.name && (ts.isIdentifier(m.name) || ts.isPrivateIdentifier(m.name)) ? m.name.text : undefined;
        if (ts.isConstructorDeclaration(m) && m.body) { add(`${cls}.constructor`, m, stmt, !isPrivate); }
        else if (
          (ts.isMethodDeclaration(m) || ts.isGetAccessorDeclaration(m) || ts.isSetAccessorDeclaration(m)) &&
          m.body &&
          memberName
        ) {
          add(`${cls}.${memberName}`, m, stmt, !isPrivate);
        } else if (ts.isPropertyDeclaration(m) && memberName && isFunctionValue(m.initializer)) {
          add(`${cls}.${memberName}`, m.initializer, stmt, !isPrivate);
        }
      }
    }
  }
  return out;
}

/** Name for a value unit (`const loader = new DataLoader(...)`), used in effect paths. */
function valueName(unit: Unit): string | undefined {
  const parent = unit.node.parent;
  if (!parent) { return undefined; }
  // Only module-level values are named; locals inside a function are part of that function.
  if (
    ts.isVariableDeclaration(parent) &&
    parent.initializer === unit.node &&
    ts.isIdentifier(parent.name) &&
    ts.isSourceFile(parent.parent.parent.parent)
  ) {
    return parent.name.text;
  }
  if (ts.isPropertyDeclaration(parent) && parent.initializer === unit.node && ts.isIdentifier(parent.name)) {
    const cls = parent.parent;
    return ts.isClassLike(cls) && cls.name ? `${cls.name.text}.${parent.name.text}` : parent.name.text;
  }
  return undefined;
}

export function extractFunctions(project: Project, effects: EffectAnalysis): Map<string, Array<FunctionContract>> {
  const { checker, program } = project;

  const isLibType = (t: ts.Type) => {
    const sym = t.aliasSymbol ?? t.getSymbol();
    return (sym?.declarations ?? []).some((d) => {
      const sf = d.getSourceFile();
      return program.isSourceFileDefaultLibrary(sf) || sf.fileName.includes("/node_modules/@types/node/");
    });
  };

  /** Properties of an object type, one level deep. Undefined for primitives, functions and built-ins. */
  const expandFields = (type: ts.Type, at: ts.Node): Array<TypeField> | undefined => {
    let t = type;
    if (t.isUnion()) {
      const nonNullish = t.types.filter((x) => !(x.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null | ts.TypeFlags.Void)));
      if (nonNullish.length !== 1) { return undefined; }
      t = nonNullish[0];
    }
    if (!(t.flags & ts.TypeFlags.Object) || t.getCallSignatures().length > 0 || isLibType(t)) { return undefined; }
    const props = checker.getPropertiesOfType(t);
    if (props.length === 0) { return undefined; }
    return props.slice(0, MAX_FIELDS).map((p) => ({
      name: p.name,
      type: truncate(checker.typeToString(checker.getTypeOfSymbolAtLocation(p, at), at)),
      optional: (p.flags & ts.SymbolFlags.Optional) !== 0,
    }));
  };

  // Collect named functions per file and give each unit an id.
  const perFile = new Map<string, Array<NamedFunction>>();
  const idOf = new Map<Unit, string>();
  for (const sf of program.getSourceFiles()) {
    if (!project.sources.has(sf.fileName)) { continue; }
    const fns = namedFunctions(sf, effects);
    perFile.set(sf.fileName, fns);
    for (const f of fns) { idOf.set(f.unit, `${project.rel(sf.fileName)}#${f.name}`); }
  }

  /** Named functions reached from `unit`, looking through anonymous functions and values. */
  const reached = (unit: Unit): Set<string> => {
    const out = new Set<string>();
    const seen = new Set<Unit>([unit]);
    const stack = [...unit.calls];
    for (let u = stack.pop(); u !== undefined; u = stack.pop()) {
      if (seen.has(u)) { continue; }
      seen.add(u);
      const id = idOf.get(u);
      if (id) { out.add(id); }
      else { stack.push(...u.calls); }
    }
    return out;
  };

  const calls = new Map<Unit, Array<string>>();
  const calledBy = new Map<string, Set<string>>();
  const addCaller = (callee: string, caller: string) => {
    let callers = calledBy.get(callee);
    if (!callers) {
      callers = new Set();
      calledBy.set(callee, callers);
    }
    callers.add(caller);
  };
  const idFor = (unit: Unit): string => {
    const id = idOf.get(unit);
    if (!id) { throw new Error("expected every named function to have an id"); }
    return id;
  };
  for (const [file, fns] of perFile) {
    for (const f of fns) {
      const targets = [...reached(f.unit)].sort();
      calls.set(f.unit, targets);
      for (const t of targets) { addCaller(t, idFor(f.unit)); }
    }
    const top = effects.unitsOf(file)[0];
    if (top) { for (const t of reached(top)) { addCaller(t, `${project.rel(file)}#${TOP_LEVEL}`); } }
  }

  const labelOf = (u: Unit): string | undefined => {
    const id = idOf.get(u);
    if (id) { return id; }
    const name = valueName(u);
    return name ? `${project.rel(u.file)}#${name}` : undefined;
  };

  const out = new Map<string, Array<FunctionContract>>();
  for (const [file, fns] of perFile) {
    const sf = program.getSourceFile(file);
    if (!sf) { throw new Error(`expected a source file for ${file}`); }
    const exportedDecls = new Set<ts.Node>();
    const moduleSymbol = checker.getSymbolAtLocation(sf);
    if (moduleSymbol) {
      for (const sym of checker.getExportsOfModule(moduleSymbol)) {
        const target = sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
        for (const d of target.declarations ?? []) { exportedDecls.add(d); }
      }
    }

    out.set(
      file,
      fns.map((f): FunctionContract => {
        const sig = checker.getSignatureFromDeclaration(f.node);
        const ret = sig ? checker.getReturnTypeOfSignature(sig) : undefined;
        const awaited = ret ? (checker.getAwaitedType(ret) ?? ret) : undefined;
        const params: Array<ParamInfo> = f.node.parameters.map((p) => {
          const type = checker.getTypeAtLocation(p);
          const info: ParamInfo = {
            name: p.name.getText(sf),
            type: truncate(checker.typeToString(type, p)),
            optional: !!p.questionToken || !!p.initializer,
          };
          const fields = expandFields(type, p);
          if (fields) { info.fields = fields; }
          return info;
        });
        const fx = sortEffects(effects.effectsOf(f.unit));
        const contract: FunctionContract = {
          name: f.name,
          exported: f.canExport && exportedDecls.has(f.exportDecl),
          line: sf.getLineAndCharacterOfPosition(f.node.getStart(sf)).line + 1,
          end_line: sf.getLineAndCharacterOfPosition(f.node.getEnd()).line + 1,
          signature: sig ? truncate(checker.signatureToString(sig, f.node)) : "",
          params,
          returns: ret ? truncate(checker.typeToString(ret, f.node)) : "",
          side_effects: fx,
          effect_paths: fx.flatMap((effect) => {
            const p = effects.effectPath(f.unit, effect);
            if (!p) { return []; }
            const path: Array<string> = [];
            for (const u of p.units) {
              const label = labelOf(u);
              if (label && path.at(-1) !== label) { path.push(label); }
            }
            path.push(p.site);
            return [{ effect, path }];
          }),
          calls: calls.get(f.unit) ?? [],
          called_by: [...(calledBy.get(idFor(f.unit)) ?? [])].sort(),
          source_hash: "sha256:" + createHash("sha256").update(f.node.getText(sf)).digest("hex").slice(0, 16),
        };
        const returnFields =
          awaited && !ts.isConstructorDeclaration(f.node) ? expandFields(awaited, f.node) : undefined;
        if (returnFields) { contract.return_fields = returnFields; }
        return contract;
      }),
    );
  }
  return out;
}
