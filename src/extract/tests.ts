import ts from "typescript";

const SUITE = new Set(["describe", "suite", "context"]);
const CASE = new Set(["it", "test"]);

/** `describe.skip`, `it.only`, `test.each([...])` -> `describe` / `it` / `test`. */
function testFunctionName(expr: ts.Expression): string | undefined {
  let e = expr;
  while (true) {
    if (ts.isIdentifier(e)) { return e.text; }
    if (ts.isPropertyAccessExpression(e) || ts.isCallExpression(e) || ts.isTaggedTemplateExpression(e)) {
      e = ts.isTaggedTemplateExpression(e) ? e.tag : e.expression;
      continue;
    }
    return undefined;
  }
}

function titleOf(arg: ts.Expression | undefined, sf: ts.SourceFile): string | undefined {
  if (!arg) { return undefined; }
  if (ts.isStringLiteralLike(arg)) { return arg.text; }
  if (ts.isTemplateExpression(arg)) { return arg.getText(sf).slice(1, -1); }
  return undefined;
}

/**
 * Static test IDs in a vitest/jest file: `<file> > <describe> > ... > <it>`.
 * Titles that are not literals are skipped.
 */
export function extractTestIds(sf: ts.SourceFile, rel: string): Array<string> {
  const ids: Array<string> = [];
  const stack: Array<string> = [];

  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const fn = testFunctionName(node.expression);
      const title = titleOf(node.arguments[0], sf);
      if (fn && title !== undefined && SUITE.has(fn)) {
        stack.push(title);
        node.arguments.slice(1).forEach(visit);
        stack.pop();
        return;
      }
      if (fn && title !== undefined && CASE.has(fn)) {
        ids.push([rel, ...stack, title].join(" > "));
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return ids;
}
