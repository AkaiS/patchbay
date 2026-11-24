---
id: ticket-fix-test-crediting-inflation-on-contract
kind: ticket
title: Fix test crediting inflation on Contract Nodes
parent: prd-patchbay
section: "6.2"
purpose: Credit tests to a Contract Node only when a test actually imports
  runtime values from it or its re-exported symbols, instead of inflating test
  counts through type-only imports and broad re-export inheritance.
request: req-20261123-spec-state-map-verification-locks-ticket
accepted: 2026-11-24T19:14:19.788Z
---
Cause:
`extract()` in `src/extract/index.ts` fills `derived.tests` with three rules. Each test file credits all of its tests to:
1. Rule (a) (`src/extract/index.ts:104`): every project file it imports, from `extractImports(sf, project).local.keys()`. Type-only imports count, so `import type { GraphPayload } from "../src/server/api.ts"` credits `src/server/api.ts`.
2. Rule (b) (`src/extract/index.ts:105`): the declaring file of every symbol it imports, from `importedSymbols(sf, project)`. A test that imports through a barrel credits both the barrel (rule (a)) and the declaring file (rule (b)). Type-only imports count here too.
3. Rule (c) (`reexportTests`, `src/extract/index.ts:108-120`): a barrel gets every test of every file it re-exports any symbol from. `src/discussions.ts` re-exports three types from `src/server/api.ts`, so `src/discussions.ts` gets all 110 tests credited to `src/server/api.ts`, including `test/collapse.test.ts`.

On Patchbay these rules give 1384 credits in total: `src/discussions.ts` 133, `src/builds.ts` 124, `src/summaries.ts` 111, `src/server/api.ts` 110, `src/types.ts` 22.

Change:
- Rules (a) and (b) credit a file only for imports that resolve to a runtime value. An import is skipped when it is written as type-only (`importClause.isTypeOnly`, `ImportSpecifier.isTypeOnly`) or when its aliased target has no `ts.SymbolFlags.Value` (an interface or type alias imported without the `type` keyword, as repos without `verbatimModuleSyntax` do). Side-effect imports (`import "./x"`), dynamic `import()` and `require()` still credit the file.
  - `importedSymbols()` also fills `derived.uses` (`src/extract/index.ts:64`). Add a values-only option to `importedSymbols()` and use it only for test crediting, so `derived.uses` keeps its type imports.
  - `extractImports()` also sets `edges[].type_only` (`src/extract/index.ts:78-80`). Leave `extractImports()` unchanged and do the value check in the crediting code, so this ticket does not change `edges[]`.
- Rule (c) after the change: barrel B gets a test only when that test imports, from its declaring file, a symbol that B re-exports. A test that imports through B is already credited to B by rule (a).
  - Compare the target `ts.Symbol` from `checker.getAliasedSymbol`, not name strings. This handles `export { load as read }` and default re-exports.
  - Skip re-exports whose target has no `ts.SymbolFlags.Value`, so a barrel that re-exports only types gets no tests.
  - A namespace import (`import * as s from "./store.ts"`) resolves to the module symbol. Treat it as importing every runtime symbol of `store.ts`.
- Store every discovered test id in the graph, and read it wherever code needs "every test the extractor finds". Today `computeDrift` (`src/drift.ts:241`), `IntentCard` (`ui/src/IntentLayer.tsx:667`) and the test count in `ui/src/App.tsx:337` build that list from the union of `derived.tests`. After this change a test file that imports only types credits no file, so its ids would drop out of that union, and `intentDrift` would stage every `enforced_by` entry naming them as a test the extractor no longer finds. Files touched: `src/topology/write.ts` (`graph.json`), `GraphPayload` in `src/server/api.ts`, the server code that calls `computeDrift`, `src/drift.ts`, `ui/src/IntentLayer.tsx`, `ui/src/App.tsx`. Run `npm run build:ui` after the UI change.
- Add regression tests in `test/extract.test.ts` against a new fixture, `test/fixtures/crediting`, so the assertions on `test/fixtures/basic` stay as they are. Cases:
  1. `import type { T }` credits no file with tests.
  2. `import { T }` of an interface, without the `type` keyword, credits no file with tests.
  3. A barrel that re-exports one runtime symbol from a shared file gets only the tests that import that symbol, not the shared file's other tests.
  4. A barrel that re-exports only types from a file gets no tests from that file, including tests that use `import * as` on that file.
  5. `export { load as read }`: a test that imports `load` from its declaring file is credited to the barrel.
  6. A test that imports a runtime function through a barrel is credited to both the barrel and the declaring file.
  7. A test file that imports only types still has its ids in the graph's list of discovered tests, and `computeDrift` stages no `enforced_by` diff for them.
- Keep the existing test "credits a barrel that no test imports with the tests of the files it re-exports from".
- Update SPEC §6.2: describe the new crediting rules, and say that `runChecks` (`src/builds.ts:123`) now runs fewer test files. A Build that edits `src/builds.ts` runs 36 tests instead of 124.

Done when:
- The seven fixture cases above pass.
- `computeDrift`, `IntentCard` and the `App.tsx` test count read the graph's list of discovered tests, not the union of `derived.tests`.
- `derived.uses` and `edges[]` in Patchbay's `.topology/` are unchanged after re-extraction.
- `npm test` and `npm run typecheck` pass.
- Manual check, not a test assertion, because the counts change as tests are added: re-extract Patchbay. Total credits go from 1384 to about 987; `src/discussions.ts` from 133 to about 28, `src/builds.ts` 124 to 36, `src/summaries.ts` 111 to 20, `src/server/api.ts` 110 to 19, `src/types.ts` 22 to 0. `src-discussions.contract.toml` lists no test from `test/collapse.test.ts`.

Not in this ticket:
- `edges[].type_only` comes from the `type` keyword alone, so on repos without `verbatimModuleSyntax` an interface imported without `type` makes an edge with `type_only = false`. Fix it with the same `ts.SymbolFlags.Value` check in `extractImports()` if it turns out to matter.
- `src/types.ts` has no runtime code and will have 0 tests, so `src/cli.ts:65` and `src/modules.ts:115` count it as untested. Follow-up: count a file as untested only when it has value exports.
- Crediting works per test file, not per `it`: every test in a file is credited to every file it imports.
- SPEC §6.2 also asks for showing the link path and flagging fan-out anomalies.
