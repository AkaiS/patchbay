import ts from "typescript";
import { effectsFor, GLOBAL_CALLS } from "../effects/table.ts";
import type { EffectTable } from "../effects/table.ts";
import type { Project } from "../program.ts";
import type { Effect } from "../types.ts";

/**
 * A unit is one function-like body (function, method, arrow, constructor, accessor)
 * or the top-level statements of a file. Effects are computed per unit, then
 * propagated along `calls` edges to a fixpoint.
 */
export interface Unit {
  file: string;
  node: ts.Node;
  direct: Set<Effect>;
  /** For each direct effect, the first call that causes it, e.g. `fetch() at src/x.ts:40`. */
  sites: Map<Effect, string>;
  calls: Set<Unit>;
  /** Units re-exported by this file (`export { x } from`, `export default x`): not calls. */
  reexports: Set<Unit>;
}

export interface EffectAnalysis {
  /** Transitive effects of every unit declared in the file, including top-level code. */
  fileEffects(file: string): Set<Effect>;
  /** Transitive effects of the units a declaration defines (a function, a class's members, ...). */
  declarationEffects(decl: ts.Declaration): Set<Effect>;
  unitOf(node: ts.Node): Unit | undefined;
  /** All units of one file, the file's top level first. */
  unitsOf(file: string): Array<Unit>;
  effectsOf(unit: Unit): Set<Effect>;
  /** Units from `unit` to the one with the direct effect, and the call that causes it. */
  effectPath(unit: Unit, effect: Effect): { units: Array<Unit>; site: string } | undefined;
}

type FunctionLikeWithBody =
  | ts.FunctionDeclaration
  | ts.MethodDeclaration
  | ts.ArrowFunction
  | ts.FunctionExpression
  | ts.ConstructorDeclaration
  | ts.GetAccessorDeclaration
  | ts.SetAccessorDeclaration;

function isFunctionWithBody(node: ts.Node): node is FunctionLikeWithBody {
  return (
    (ts.isFunctionDeclaration(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isArrowFunction(node) ||
      ts.isFunctionExpression(node) ||
      ts.isConstructorDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node)) &&
    node.body !== undefined
  );
}

/** Name of the ambient `declare module "x"` enclosing a declaration, or the npm package it is in. */
function originModule(decl: ts.Node): string | undefined {
  for (let p: ts.Node | undefined = decl; p; p = p.parent) {
    if (ts.isModuleDeclaration(p) && ts.isStringLiteral(p.name)) { return p.name.text; }
  }
  const fileName = decl.getSourceFile().fileName;
  const idx = fileName.lastIndexOf("/node_modules/");
  if (idx === -1) { return undefined; }
  const parts = fileName.slice(idx + "/node_modules/".length).split("/");
  return parts[0].startsWith("@") ? `${parts[0]}/${parts[1]}` : parts[0];
}

/** Module specifier of the import that declares an alias symbol. */
function importSpecifierOf(sym: ts.Symbol): { module: string; member: string } | undefined {
  const decl = sym.declarations?.[0];
  if (!decl) { return undefined; }
  let importDecl: ts.Node | undefined = decl;
  while (importDecl && !ts.isImportDeclaration(importDecl) && !ts.isImportEqualsDeclaration(importDecl)) {
    importDecl = importDecl.parent;
  }
  let module: string | undefined;
  if (importDecl && ts.isImportDeclaration(importDecl) && ts.isStringLiteral(importDecl.moduleSpecifier)) {
    module = importDecl.moduleSpecifier.text;
  } else if (
    importDecl &&
    ts.isImportEqualsDeclaration(importDecl) &&
    ts.isExternalModuleReference(importDecl.moduleReference) &&
    ts.isStringLiteral(importDecl.moduleReference.expression)
  ) {
    module = importDecl.moduleReference.expression.text;
  }
  if (!module) { return undefined; }
  let member = "default";
  if (ts.isImportSpecifier(decl)) { member = (decl.propertyName ?? decl.name).text; }
  else if (ts.isNamespaceImport(decl)) { member = "*"; }
  return { module, member };
}

/** Leftmost identifier of a callee chain such as `a.b().c[d].e`. */
function rootIdentifier(expr: ts.Expression): ts.Identifier | undefined {
  let e: ts.Expression = expr;
  while (true) {
    if (ts.isIdentifier(e)) { return e; }
    if (
      ts.isPropertyAccessExpression(e) ||
      ts.isElementAccessExpression(e) ||
      ts.isCallExpression(e) ||
      ts.isNonNullExpression(e) ||
      ts.isParenthesizedExpression(e) ||
      ts.isAwaitExpression(e) ||
      ts.isAsExpression(e)
    ) {
      e = e.expression;
      continue;
    }
    return undefined;
  }
}

function calleeText(expr: ts.Expression): string | undefined {
  if (ts.isIdentifier(expr)) { return expr.text; }
  if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression)) {
    return `${expr.expression.text}.${expr.name.text}`;
  }
  return undefined;
}

export function analyzeEffects(project: Project, table: EffectTable): EffectAnalysis {
  const { program, checker } = project;
  const unitOf = new Map<ts.Node, Unit>();
  const fileUnits = new Map<string, Array<Unit>>();
  const sourceFiles = program.getSourceFiles().filter((sf) => project.sources.has(sf.fileName));

  // Pass 1: create a unit for every function body and for each file's top level.
  for (const sf of sourceFiles) {
    const units: Array<Unit> = [];
    const make = (node: ts.Node) => {
      const u: Unit = {
        file: sf.fileName,
        node,
        direct: new Set(),
        sites: new Map(),
        calls: new Set(),
        reexports: new Set(),
      };
      unitOf.set(node, u);
      units.push(u);
    };
    make(sf);
    const visit = (node: ts.Node) => {
      if (isFunctionWithBody(node)) { make(node); }
      // A non-function initializer is a value unit: code that references the variable
      // inherits whatever the initializer references (e.g. `new DataLoader(batchLoad)`).
      if (
        (ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) &&
        node.initializer &&
        !isFunctionWithBody(node.initializer)
      ) {
        make(node.initializer);
      }
      ts.forEachChild(node, visit);
    };
    ts.forEachChild(sf, visit);
    fileUnits.set(sf.fileName, units);
  }

  const resolveAlias = (sym: ts.Symbol): ts.Symbol =>
    sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;

  /** Units defined by a declaration: the function itself, or a class's constructor. */
  const unitsForDeclaration = (decl: ts.Declaration): Array<Unit> => {
    const direct = unitOf.get(decl);
    if (direct) { return [direct]; }
    if (
      (ts.isVariableDeclaration(decl) || ts.isPropertyAssignment(decl) || ts.isPropertyDeclaration(decl)) &&
      decl.initializer
    ) {
      const init = unitOf.get(decl.initializer);
      return init ? [init] : [];
    }
    if (ts.isClassDeclaration(decl) || ts.isClassExpression(decl)) {
      return decl.members
        .filter((m) => ts.isConstructorDeclaration(m) || ts.isPropertyDeclaration(m))
        .flatMap((m) => unitsForDeclaration(m));
    }
    return [];
  };

  const isGlobal = (root: ts.Identifier): boolean => {
    const sym = checker.getSymbolAtLocation(root);
    if (!sym) { return true; }
    return (sym.declarations ?? []).every((d) => {
      const sf = d.getSourceFile();
      return program.isSourceFileDefaultLibrary(sf) || sf.fileName.includes("/node_modules/");
    });
  };

  /** Modules imported by the `new X()` / `x()` expressions in a variable's initializer. */
  const constructedFrom = (sym: ts.Symbol, depth: number): Array<string> => {
    if (depth > 3) { return []; }
    const out: Array<string> = [];
    for (const decl of sym.declarations ?? []) {
      if (!(ts.isVariableDeclaration(decl) || ts.isPropertyDeclaration(decl)) || !decl.initializer) { continue; }
      const visit = (n: ts.Node) => {
        if (isFunctionWithBody(n)) { return; }
        if (ts.isNewExpression(n) || ts.isCallExpression(n)) {
          const r = rootIdentifier(n.expression);
          const s = r && checker.getSymbolAtLocation(r);
          if (s && s.flags & ts.SymbolFlags.Alias) {
            const imp = importSpecifierOf(s);
            if (imp && !imp.module.startsWith(".")) { out.push(imp.module); }
            else { out.push(...constructedFrom(resolveAlias(s), depth + 1)); }
          } else if (s && s !== sym) {
            out.push(...constructedFrom(s, depth + 1));
          }
        }
        ts.forEachChild(n, visit);
      };
      visit(decl.initializer);
    }
    return out;
  };

  /** External effects of one call or `new` expression. */
  const externalEffects = (call: ts.CallExpression | ts.NewExpression): Array<Effect> => {
    const callee = call.expression;
    const root = rootIdentifier(callee);

    if (root && isGlobal(root)) {
      const text = calleeText(callee);
      if (ts.isNewExpression(call) && text === "Date" && (call.arguments?.length ?? 0) === 0) { return ["clock"]; }
      if (text && GLOBAL_CALLS[text]) { return GLOBAL_CALLS[text]; }
    }

    const nameNode = ts.isPropertyAccessExpression(callee)
      ? callee.name
      : ts.isIdentifier(callee)
        ? callee
        : undefined;
    let member = nameNode?.text ?? "";
    const origins: Array<string> = [];

    // 1. Where the called symbol is declared (handles methods on typed client instances).
    if (nameNode) {
      const sym = checker.getSymbolAtLocation(nameNode);
      if (sym) {
        if (sym.flags & ts.SymbolFlags.Alias) {
          const imp = importSpecifierOf(sym);
          if (imp) {
            origins.push(imp.module);
            if (nameNode === callee) { member = imp.member; }
          }
        }
        for (const d of resolveAlias(sym).declarations ?? []) {
          const m = originModule(d);
          if (m) { origins.push(m); }
        }
      }
    }
    // 2. The import the root identifier comes from (works without installed types).
    if (root && root !== nameNode) {
      const rootSym = checker.getSymbolAtLocation(root);
      if (rootSym && rootSym.flags & ts.SymbolFlags.Alias) {
        const imp = importSpecifierOf(rootSym);
        if (imp) { origins.push(imp.module); }
      }
      // 3. Where the root value's type is declared (e.g. `const db = new PrismaClient()`).
      if (rootSym) {
        const typeSym = checker.getTypeAtLocation(root).getSymbol();
        for (const d of typeSym?.declarations ?? []) {
          const m = originModule(d);
          if (m) { origins.push(m); }
        }
        // 4. The module whose constructor or factory built the root value, traced
        //    through local variables and re-exports (works without installed types).
        origins.push(...constructedFrom(resolveAlias(rootSym), 0));
      }
    }

    for (const origin of origins) {
      if (origin.startsWith(".")) { continue; }
      const category = table.lookup(origin);
      if (category) { return effectsFor(category, origin, member); }
    }
    return [];
  };

  // Pass 2: record direct effects and edges to other project units.
  for (const sf of sourceFiles) {
    const visit = (node: ts.Node, unit: Unit) => {
      let current = unit;
      const own = unitOf.get(node);
      if (own && own !== unit) {
        // A nested function is assumed to run when its enclosing function runs
        // (inline callbacks such as `items.map(x => fs.readFileSync(x))`).
        if (!ts.isSourceFile(unit.node)) { unit.calls.add(own); }
        current = own;
      }

      const site = (what: string) =>
        `${what} at ${project.rel(sf.fileName)}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`;
      const record = (e: Effect, what: string) => {
        current.direct.add(e);
        if (!current.sites.has(e)) { current.sites.set(e, site(what)); }
      };
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        const effects = externalEffects(node);
        if (effects.length > 0) {
          const text = calleeText(node.expression) ?? node.expression.getText(sf).replaceAll(/\s+/g, " ").slice(0, 40);
          const what = ts.isNewExpression(node) ? `new ${text}()` : `${text}()`;
          for (const e of effects) { record(e, what); }
        }
      } else if (ts.isPropertyAccessExpression(node) && node.name.text === "env") {
        const obj = node.expression;
        const isProcessEnv = ts.isIdentifier(obj) && obj.text === "process" && isGlobal(obj);
        const isImportMetaEnv = ts.isMetaProperty(obj) && obj.keywordToken === ts.SyntaxKind.ImportKeyword;
        if (isProcessEnv) { record("env_read", "process.env"); }
        if (isImportMetaEnv) { record("env_read", "import.meta.env"); }
      }

      // Imports run nothing; re-exports expose a function without calling it.
      const declaration = ts.findAncestor(node, (n) =>
        ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || ts.isExportAssignment(n)
          ? true
          : ts.isStatement(n) || isFunctionWithBody(n)
            ? "quit"
            : false,
      );
      const inImport = !!declaration && ts.isImportDeclaration(declaration);
      const inReexport = !!declaration && !inImport;

      if (ts.isIdentifier(node) && !inImport) {
        let sym: ts.Symbol | undefined;
        if (ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node) {
          sym = checker.getShorthandAssignmentValueSymbol(node.parent);
        } else {
          sym = checker.getSymbolAtLocation(node);
        }
        if (sym) {
          for (const decl of resolveAlias(sym).declarations ?? []) {
            for (const target of unitsForDeclaration(decl)) {
              if (target === current || isDeclarationNameOf(node, decl)) { continue; }
              if (inReexport) { current.reexports.add(target); }
              else { current.calls.add(target); }
            }
          }
        }
      }

      ts.forEachChild(node, (child) => visit(child, current));
    };
    const top = unitOf.get(sf);
    if (!top) { throw new Error(`expected a top-level unit for ${sf.fileName}`); }
    ts.forEachChild(sf, (child) => visit(child, top));
  }

  // Propagate effects along call edges until nothing changes. `via` records, for each
  // inherited effect, the callee it was first inherited from, so a path can be rebuilt.
  const total = new Map<Unit, Set<Effect>>();
  const via = new Map<Unit, Map<Effect, Unit>>();
  for (const u of unitOf.values()) {
    total.set(u, new Set(u.direct));
    via.set(u, new Map());
  }
  const totalOf = (u: Unit): Set<Effect> => {
    const effects = total.get(u);
    if (!effects) { throw new Error("expected every unit to have an effect set"); }
    return effects;
  };
  const viaOf = (u: Unit): Map<Effect, Unit> => {
    const inherited = via.get(u);
    if (!inherited) { throw new Error("expected every unit to have a via map"); }
    return inherited;
  };
  let changed = true;
  while (changed) {
    changed = false;
    for (const u of unitOf.values()) {
      const mine = totalOf(u);
      for (const callee of u.calls) {
        for (const e of totalOf(callee)) {
          if (!mine.has(e)) {
            mine.add(e);
            viaOf(u).set(e, callee);
            changed = true;
          }
        }
      }
    }
  }

  const effectPath = (unit: Unit, effect: Effect) => {
    const units: Array<Unit> = [];
    const seen = new Set<Unit>();
    for (let u: Unit | undefined = unit; u && !seen.has(u); u = viaOf(u).get(effect)) {
      seen.add(u);
      units.push(u);
      const site = u.sites.get(effect);
      if (site) { return { units, site }; }
    }
    return undefined;
  };

  const union = (units: Iterable<Unit>) => {
    const out = new Set<Effect>();
    for (const u of units) { for (const e of totalOf(u)) { out.add(e); } }
    return out;
  };

  return {
    unitOf: (node) => unitOf.get(node),
    unitsOf: (file) => fileUnits.get(file) ?? [],
    effectsOf: totalOf,
    effectPath,
    fileEffects: (file) => {
      const units = fileUnits.get(file) ?? [];
      return union([...units, ...units.flatMap((u) => [...u.reexports])]);
    },
    declarationEffects: (decl) => {
      if (ts.isClassDeclaration(decl) || ts.isClassExpression(decl)) {
        const members: Array<Unit> = [];
        const visit = (n: ts.Node) => {
          const u = unitOf.get(n);
          if (u) { members.push(u); }
          ts.forEachChild(n, visit);
        };
        ts.forEachChild(decl, visit);
        return union(members);
      }
      return union(unitsForDeclaration(decl));
    },
  };
}

function isDeclarationNameOf(node: ts.Identifier, decl: ts.Declaration): boolean {
  return (decl as { name?: ts.Node }).name === node;
}
