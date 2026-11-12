# Purpose eval: input cases

37 targets sampled from this repo by `evals/summaries/sample.ts`. Each section is the exact user message the summarizer receives (the system prompt is `SYSTEM_PROMPT` in `src/summarizer.ts`).

| # | target | tags | input chars |
|---|---|---|---|
| 1 | `fn:src/workspace.ts#resolveWorkspaceImport` | function medium exported effects | 1872 |
| 2 | `fn:src/server/server.ts#readGraph` | function medium exported effects | 2078 |
| 3 | `fn:src/topology/write.ts#writeTopology` | function long exported effects | 4358 |
| 4 | `fn:src/server/server.ts#createServer` | function long exported effects | 5793 |
| 5 | `fn:src/summarizer.ts#anthropicSummarizer` | function short exported | 554 |
| 6 | `fn:src/summaries.ts#nextSummary` | function short exported | 853 |
| 7 | `fn:ui/src/cards.tsx#DiffBlock` | function long private | 2517 |
| 8 | `fn:src/extract/functions.ts#namedFunctions` | function long private | 3852 |
| 9 | `fn:src/workspace.ts#workspaceGlobs` | function medium private effects | 968 |
| 10 | `fn:ui/src/Drawer.tsx#RawView` | function medium private effects | 1856 |
| 11 | `fn:ui/src/effects.tsx#EffectChips` | function medium exported | 978 |
| 12 | `fn:src/server/events.ts#EventHub.attach` | function medium exported | 669 |
| 13 | `fn:src/summaries.ts#section` | function short private | 409 |
| 14 | `fn:src/effects/table.ts#candidates` | function short private | 557 |
| 15 | `fn:ui/src/cards.tsx#rowOf` | function medium private | 1294 |
| 16 | `fn:src/extract/effects.ts#isFunctionWithBody` | function medium private | 1380 |
| 17 | `fn:src/topology/streams.ts#writeReverted` | function short exported effects | 735 |
| 18 | `fn:src/watcher.ts#refresh` | function short exported effects | 957 |
| 19 | `fn:src/extract/imports.ts#extractImports` | function long exported | 2999 |
| 20 | `fn:src/extract/effects.ts#analyzeEffects` | function long exported | 12615 |
| 21 | `fn:src/server/server.ts#readDrift` | function short private effects | 1192 |
| 22 | `fn:src/topology/write.ts#writeIfChanged` | function short private effects | 743 |
| 23 | `fn:ui/src/App.tsx#ContractCanvas` | function long private effects | 21527 |
| 24 | `fn:src/summaries.ts#SummaryWorker.run` | function long private effects | 2535 |
| 25 | `file:src/workspace.ts` | file | 7989 |
| 26 | `file:src/cli.ts` | file | 7463 |
| 27 | `file:src/server/api.ts` | file | 3174 |
| 28 | `file:src/server/server.ts` | file | 10815 |
| 29 | `file:ui/src/layout.ts` | file | 11420 |
| 30 | `file:ui/src/StagedPanel.tsx` | file | 6972 |
| 31 | `file:ui/src/Drawer.tsx` | file | 15020 |
| 32 | `file:ui/src/App.tsx` | file | 29174 |
| 33 | `mod:src` | module | 1921 |
| 34 | `mod:src/extract` | module | 498 |
| 35 | `mod:src/server` | module | 986 |
| 36 | `mod:src/topology` | module | 889 |
| 37 | `mod:ui/src` | module | 362 |

## 1. `fn:src/workspace.ts#resolveWorkspaceImport`

Tags: function medium exported effects

```text
Write the purpose of the function `resolveWorkspaceImport` in `src/workspace.ts`.

<contract>
signature: resolveWorkspaceImport(specifier: string, packages: WorkspacePackage[]): string | undefined
param specifier: string
param packages: WorkspacePackage[]
returns: string | undefined
side effects: fs_read
  fs_read: src/workspace.ts#resolveWorkspaceImport -> src/workspace.ts#firstExisting -> fs.existsSync() at src/workspace.ts:169
calls: src/workspace.ts#firstExisting, src/workspace.ts#pickExportTarget
called by: src/program.ts#loadProject
</contract>

<source>
export function resolveWorkspaceImport(
  specifier: string,
  packages: WorkspacePackage[],
): string | undefined {
  const pkg = packages.find((p) => specifier === p.name || specifier.startsWith(p.name + "/"));
  if (!pkg) return undefined;
  const sub = specifier === pkg.name ? "" : specifier.slice(pkg.name.length + 1);
  const exportKey = sub ? `./${sub}` : ".";

  const stems: string[] = [];
  const exportsField = pkg.manifest.exports;
  let target: string | undefined;
  if (typeof exportsField === "string" && !sub) target = exportsField;
  else if (exportsField && typeof exportsField === "object") {
    const map = exportsField as Record<string, unknown>;
    target = pickExportTarget(exportKey in map ? map[exportKey] : sub ? undefined : map);
  }
  if (!target && !sub) {
    for (const key of ["source", "module", "main", "types"]) {
      const v = pkg.manifest[key];
      if (typeof v === "string") {
        target = v;
        break;
      }
    }
  }
  if (target) {
    const stripped = target.replace(/^\.\//, "").replace(/(\.d)?\.(c|m)?(j|t)sx?$/, "");
    stems.push(stripped, stripped.replace(/^(dist|build|lib|out|esm|cjs)\//, "src/"));
  }
  if (sub) stems.push(`src/${sub}`, sub);
  else stems.push("src/index", "index");
  return firstExisting(pkg.dir, stems);
}
</source>
```

## 2. `fn:src/server/server.ts#readGraph`

Tags: function medium exported effects

```text
Write the purpose of the function `readGraph` in `src/server/server.ts`.

<contract>
signature: readGraph(root: string, worker?: WorkerStatus): GraphPayload
param root: string
param worker?: WorkerStatus
  .error?: string | undefined
  .worker: "error" | "idle" | "running" | "no-credentials" | "off"
returns: GraphPayload
  .root: string
  .name: string
  .contracts: ContractDoc[]
  .edges: GraphEdge[]
  .drift: Drift
  .stale: string[]
  .summaries: SummaryState
side effects: fs_read, fs_write
  fs_read: src/server/server.ts#readGraph -> fs.readdirSync() at src/server/server.ts:28
  fs_write: src/server/server.ts#readGraph -> src/server/server.ts#readDrift -> src/topology/streams.ts#writeReverted -> fs.mkdirSync() at src/topology/streams.ts:26
calls: src/server/server.ts#readDrift, src/server/server.ts#readSummaries
called by: src/cli.ts#serve, src/server/server.ts#actOnDiffs, src/server/server.ts#createServer
</contract>

<source>
export function readGraph(root: string, worker: WorkerStatus = { worker: "off" }): GraphPayload {
  const dir = path.join(root, TOPOLOGY_DIR);
  const contractsDir = path.join(dir, "contracts");
  const contracts: ContractDoc[] = [];
  const stale: string[] = [];
  for (const name of fs.readdirSync(contractsDir).sort()) {
    if (!name.endsWith(".contract.toml")) continue;
    const doc = parseToml(fs.readFileSync(path.join(contractsDir, name), "utf8")) as unknown as ContractDoc;
    if (!fs.existsSync(path.join(root, doc.source))) {
      stale.push(doc.source);
      continue;
    }
    contracts.push({
      ...doc,
      side_effects_declared: doc.side_effects_declared ?? [],
      exports_declared: doc.exports_declared ?? [],
      contract_file: `${TOPOLOGY_DIR}/contracts/${name}`,
    });
  }
  const graph = JSON.parse(fs.readFileSync(path.join(dir, "graph.json"), "utf8")) as { edges: GraphEdge[] };
  return {
    root,
    name: path.basename(root),
    contracts,
    edges: graph.edges,
    drift: readDrift(root, contracts),
    stale,
    summaries: readSummaries(root, contracts, worker),
  };
}
</source>
```

## 3. `fn:src/topology/write.ts#writeTopology`

Tags: function long exported effects

```text
Write the purpose of the function `writeTopology` in `src/topology/write.ts`.

<contract>
signature: writeTopology(extraction: Extraction, opts?: WriteOptions): WriteSummary
param extraction: Extraction
  .root: string
  .files: FileExtraction[]
  .edges: ImportEdge[]
  .testFiles: string[]
  .testCount: number
param opts?: WriteOptions
  .seed: boolean
returns: WriteSummary
  .written: number
  .created: number
  .stale: string[]
  .changed: string[]
side effects: fs_read, fs_write
  fs_read: src/topology/write.ts#writeTopology -> fs.readdirSync() at src/topology/write.ts:77
  fs_write: src/topology/write.ts#writeTopology -> fs.mkdirSync() at src/topology/write.ts:70
calls: src/drift.ts#declaredExports, src/topology/write.ts#contractId, src/topology/write.ts#renderContract, src/topology/write.ts#writeIfChanged
called by: src/cli.ts#init, src/watcher.ts#refresh
</contract>

<source>
export function writeTopology(extraction: Extraction, opts: WriteOptions = { seed: true }): WriteSummary {
  const dir = path.join(extraction.root, TOPOLOGY_DIR);
  const contractsDir = path.join(dir, "contracts");
  fs.mkdirSync(contractsDir, { recursive: true });
  fs.mkdirSync(path.join(dir, "intent"), { recursive: true });
  fs.mkdirSync(path.join(dir, "manifests"), { recursive: true });
  writeIfChanged(path.join(dir, ".gitignore"), ".streams/\n");

  // Existing contracts, keyed by source path, so authored fields survive re-runs.
  const existing = new Map<string, { file: string; doc: Record<string, unknown> }>();
  for (const name of fs.readdirSync(contractsDir)) {
    if (!name.endsWith(CONTRACT_SUFFIX)) continue;
    const file = path.join(contractsDir, name);
    const doc = parseToml(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
    if (typeof doc.source === "string") existing.set(doc.source, { file, doc });
  }

  const usedIds = new Set<string>();
  const idFor = new Map<string, string>();
  for (const f of extraction.files) {
    const prior = existing.get(f.source)?.doc.id;
    if (typeof prior === "string") {
      usedIds.add(prior);
      idFor.set(f.source, prior);
    }
  }
  for (const f of extraction.files) {
    if (idFor.has(f.source)) continue;
    const base = contractId(f.source);
    let id = base;
    for (let n = 2; usedIds.has(id); n++) id = `${base}-${n}`;
    usedIds.add(id);
    idFor.set(f.source, id);
  }

  let created = 0;
  const changed: string[] = [];
  for (const f of extraction.files) {
    const id = idFor.get(f.source)!;
    const prior = existing.get(f.source);
    const authored: Record<string, unknown> = { ...AUTHORED_DEFAULTS };
    if (prior) {
      for (const [key, value] of Object.entries(prior.doc)) {
        if (key === "id" || key === "source" || key === "derived") continue;
        // `purpose` moved to [summaries] (SPEC §3.1.2); drop the old empty field.
        if (key === "purpose" && value === "") continue;
        authored[key] = value;
      }
    } else {
      created++;
    }
    if (opts.seed) {
      if (!prior || !("side_effects_declared" in prior.doc)) authored.side_effects_declared = [...f.derived.side_effects];
      if (!prior || !("exports_declared" in prior.doc)) authored.exports_declared = declaredExports(f.derived.exports);
    }
    const target = prior?.file ?? path.join(contractsDir, id + CONTRACT_SUFFIX);
    if (writeIfChanged(target, renderContract({ id, source: f.source, ...authored, derived: f.derived }))) {
      changed.push(id);
    }
  }

  const sources = new Set(extraction.files.map((f) => f.source));
  const stale = [...existing.keys()].filter((s) => !sources.has(s)).sort();

  const graphPath = path.join(dir, "graph.json");
  let layout: unknown;
  if (fs.existsSync(graphPath)) {
    layout = (JSON.parse(fs.readFileSync(graphPath, "utf8")) as { layout?: unknown }).layout;
  }
  const graph = {
    version: 1,
    nodes: extraction.files.map((f) => ({ id: idFor.get(f.source)!, layer: "contract", source: f.source })),
    edges: extraction.edges.map((e) => ({
      kind: "imports",
      from: idFor.get(e.from)!,
      to: idFor.get(e.to)!,
      type_only: e.type_only,
    })),
    ...(layout !== undefined ? { layout } : {}),
  };
  writeIfChanged(graphPath, JSON.stringify(graph, null, 2) + "\n");

  return { written: extraction.files.length, created, stale, changed: changed.sort() };
}
</source>
```

## 4. `fn:src/server/server.ts#createServer`

Tags: function long exported effects

```text
Write the purpose of the function `createServer` in `src/server/server.ts`.

<contract>
signature: createServer(opts: ServerOptions): http.Server
param opts: ServerOptions
  .root: string
  .uiDir: string
  .port: number
  .host?: string | undefined
  .events?: EventHub | undefined
  .workerStatus?: (() => WorkerStatus) | undefined
  .onSummaryChange?: (() => void) | undefined
returns: http.Server<typeof http.IncomingMessage, typeof http.ServerResponse>
side effects: fs_read, fs_write, clock
  fs_read: src/server/server.ts#createServer -> fs.existsSync() at src/server/server.ts:205
  fs_write: src/server/server.ts#createServer -> src/server/server.ts#readGraph -> src/server/server.ts#readDrift -> src/topology/streams.ts#writeReverted -> fs.mkdirSync() at src/topology/streams.ts:26
  clock: src/server/server.ts#createServer -> new Date() at src/server/server.ts:163
calls: src/server/events.ts#EventHub.attach, src/server/events.ts#EventHub.send, src/server/server.ts#actOnDiffs, src/server/server.ts#readGraph, src/summaries.ts#applySummaryAction
called by: src/cli.ts#serve
</contract>

<source>
export function createServer(opts: ServerOptions): http.Server {
  const root = path.resolve(opts.root);
  const uiDir = path.resolve(opts.uiDir);

  const send = (res: http.ServerResponse, status: number, body: string | Buffer, type: string) => {
    res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
    res.end(body);
  };
  const json = (res: http.ServerResponse, status: number, value: unknown) =>
    send(res, status, JSON.stringify(value), MIME[".json"]);
  /**
   * Every write endpoint is JSON-only and same-origin: a page on another site cannot send
   * this request without a CORS preflight, which this server never answers.
   */
  const postJson = (req: http.IncomingMessage, res: http.ServerResponse, handle: (body: unknown) => void) => {
    if (req.method !== "POST" || !req.headers["content-type"]?.startsWith("application/json")) {
      return json(res, 405, { error: "POST application/json only" });
    }
    const origin = req.headers.origin;
    if (origin && origin !== `http://${req.headers.host}`) return json(res, 403, { error: "cross-origin request" });
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        handle(JSON.parse(body));
      } catch (err) {
        json(res, 500, { error: err instanceof Error ? err.message : String(err) });
      }
    });
  };

  return http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      if (url.pathname === "/api/graph") return json(res, 200, readGraph(root, opts.workerStatus?.()));

      if (url.pathname === "/api/events" && opts.events) {
        opts.events.attach(res);
        return;
      }

      const diffAction = url.pathname.match(/^\/api\/diffs\/(accept|revert)$/)?.[1] as "accept" | "revert" | undefined;
      if (diffAction) {
        return postJson(req, res, (body) => {
          const { ids } = body as DiffAction;
          if (!Array.isArray(ids) || !ids.every((i) => typeof i === "string")) {
            return json(res, 400, { error: "expected { ids: string[] }" });
          }
          const touched = actOnDiffs(root, diffAction, ids);
          opts.events?.send({ type: "updated", at: new Date().toISOString(), ms: 0, changed: touched });
          json(res, 200, { touched });
        });
      }

      if (url.pathname === "/api/summaries") {
        return postJson(req, res, (body) => {
          const action = body as SummaryAction;
          if (typeof action.target !== "string" || !["confirm", "override", "regenerate"].includes(action.action)) {
            return json(res, 400, { error: "expected { target: string, action: confirm|override|regenerate, text? }" });
          }
          if (!applySummaryAction(root, readGraph(root).contracts, action)) {
            return json(res, 404, { error: "unknown target, no purpose to confirm, or empty override text" });
          }
          opts.onSummaryChange?.();
          opts.events?.send({ type: "updated", at: new Date().toISOString(), ms: 0, changed: [] });
          json(res, 200, { ok: true });
        });
      }

      if (url.pathname === "/api/raw") {
        const id = url.searchParams.get("id");
        const kind = url.searchParams.get("kind");
        const contract = readGraph(root).contracts.find((c) => c.id === id);
        if (!contract || (kind !== "contract" && kind !== "source")) {
          return json(res, 404, { error: "unknown contract id or kind" });
        }
        const rel = kind === "contract" ? contract.contract_file : contract.source;
        const abs = path.resolve(root, rel);
        if (!abs.startsWith(root + path.sep)) return json(res, 403, { error: "path outside root" });
        const payload: RawPayload = { path: rel, text: fs.readFileSync(abs, "utf8") };
        return json(res, 200, payload);
      }

      if (url.pathname.startsWith("/api/")) return json(res, 404, { error: "not found" });

      // Static UI. Unknown paths fall back to index.html.
      const requested = path.resolve(uiDir, "." + decodeURIComponent(url.pathname));
      const file =
        requested.startsWith(uiDir + path.sep) && fs.existsSync(requested) && fs.statSync(requested).isFile()
          ? requested
          : path.join(uiDir, "index.html");
      if (!fs.existsSync(file)) {
        return send(res, 500, "UI is not built. Run `npm run build:ui` in the patchbay repo.", "text/plain");
      }
      send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] ?? "application/octet-stream");
    } catch (err) {
      json(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  });
}
</source>
```

## 5. `fn:src/summarizer.ts#anthropicSummarizer`

Tags: function short exported

```text
Write the purpose of the function `anthropicSummarizer` in `src/summarizer.ts`.

<contract>
signature: anthropicSummarizer(opts?: SummarizerOptions): Summarize
param opts?: SummarizerOptions
  .model?: string | undefined
  .client?: any
  .fallbacks?: boolean | undefined
returns: Summarize
calls: src/summarizer.ts#summaryCall
called by: src/cli.ts#serve
</contract>

<source>
export function anthropicSummarizer(opts: SummarizerOptions = {}): Summarize {
  const call = summaryCall(opts);
  return async (input) => (await call(input)).text;
}
</source>
```

## 6. `fn:src/summaries.ts#nextSummary`

Tags: function short exported

```text
Write the purpose of the function `nextSummary` in `src/summaries.ts`.

<contract>
signature: nextSummary(target: SummaryTarget, text: string): Summary
param target: SummaryTarget
  .id: string
  .kind: TargetKind
  .order: number
  .basis: string
  .input: string
  .current?: Summary | undefined
  .owner: string
  .key: string
param text: string
returns: Summary
  .text: string
  .basis: string
  .status: "unreviewed" | "confirmed" | "overridden"
called by: src/summaries.ts#SummaryWorker.run
</contract>

<source>
export function nextSummary(target: SummaryTarget, text: string): Summary {
  // Unchanged text keeps the user's confirmation; new text needs review again.
  const status = target.current?.status === "confirmed" && target.current.text === text ? "confirmed" : "unreviewed";
  return { text, basis: target.basis, status };
}
</source>
```

## 7. `fn:ui/src/cards.tsx#DiffBlock`

Tags: function long private

```text
Write the purpose of the function `DiffBlock` in `ui/src/cards.tsx`.

<contract>
signature: DiffBlock({ drift }: { drift: CardDrift; }): import("/Users/akaisenghor/Projects/patchbay/node_modules/@types/react/index").JSX.…
param { drift }: { drift: CardDrift; }
  .drift: CardDrift
returns: React.JSX.Element | null
  .type: any
  .props: any
  .key: string | null
calls: ui/src/canvas-context.ts#useCanvas, ui/src/cards.tsx#diffTitle, ui/src/cards.tsx#stop
called by: ui/src/App.tsx#ContractCanvas
</contract>

<source>
function DiffBlock({ drift }: { drift: CardDrift }) {
  const ctx = useCanvas();
  const lines = [...drift.staged.map((d) => ({ d, broken: false })), ...drift.broken.map((d) => ({ d, broken: true }))];
  if (lines.length === 0) return null;
  const shown = lines.slice(0, MAX_DIFF_LINES);
  return (
    <div className="diffs nodrag">
      <div className="diffs-head">
        <span>
          {drift.staged.length > 0 && <>{drift.staged.length} staged</>}
          {drift.staged.length > 0 && drift.broken.length > 0 && " · "}
          {drift.broken.length > 0 && <span className="diff-broken-label">{drift.broken.length} breaks contract</span>}
        </span>
        {drift.staged.length > 1 && (
          <button onClick={stop(() => ctx.accept(drift.staged.map((d) => d.id)))} title="Accept every staged diff on this card">
            Accept all
          </button>
        )}
      </div>
      {shown.map(({ d, broken }) => (
        <div
          key={d.id}
          className={`diff-line is-${d.op}${broken ? " is-broken" : ""}`}
          title={diffTitle(d, broken) + (d.cause ? `\nCaused by: ${d.cause.path.join(" → ")}` : "")}
        >
          <span className="diff-sign">{broken ? "✕" : d.op === "add" ? "+" : "−"}</span>
          <span className="diff-field">{FIELD_LABEL[d.field]}</span>
          <span className="diff-value">{d.value}</span>
          <button className="diff-btn" onClick={stop(() => ctx.accept([d.id]))} title="Accept: write this change into the contract">
            ✓
          </button>
          {!broken && (
            <button className="diff-btn" onClick={stop(() => ctx.revert([d.id]))} title="Revert: keep the contract as it is">
              ↺
            </button>
          )}
        </div>
      ))}
      {lines.length > shown.length && (
        <button className="more link-more" onClick={stop(() => ctx.showStaged())}>
          +{lines.length - shown.length} more in Staged
        </button>
      )}
    </div>
  );
}
</source>
```

## 8. `fn:src/extract/functions.ts#namedFunctions`

Tags: function long private

```text
Write the purpose of the function `namedFunctions` in `src/extract/functions.ts`.

<contract>
signature: namedFunctions(sf: ts.SourceFile, effects: EffectAnalysis): NamedFunction[]
param sf: ts.SourceFile
  .kind: ts.SyntaxKind.SourceFile
  .statements: ts.NodeArray<ts.Statement>
  .endOfFileToken: ts.Token<ts.SyntaxKind.EndOfFileToken>
  .fileName: string
  .text: string
  .amdDependencies: readonly ts.AmdDependency[]
  .moduleName?: string | undefined
  .referencedFiles: readonly ts.FileReference[]
  .typeReferenceDirectives: readonly ts.FileReference[]
  .libReferenceDirectives: readonly ts.FileReference[]
  .languageVariant: ts.LanguageVariant
  .isDeclarationFile: boolean
  .hasNoDefaultLib: boolean
  .languageVersion: ts.ScriptTarget
  .impliedNodeFormat?: ts.ResolutionMode
param effects: EffectAnalysis
  .fileEffects: (file: string) => Set<Effect>
  .declarationEffects: (decl: ts.Declaration) => Set<Effect>
  .unitOf: (node: ts.Node) => Unit | undefined
  .unitsOf: (file: string) => Unit[]
  .effectsOf: (unit: Unit) => Set<Effect>
  .effectPath: (unit: Unit, effect: Effect) => { units: Unit[]; site: string; } | undefined
returns: NamedFunction[]
calls: src/extract/functions.ts#isFunctionValue, src/extract/functions.ts#unwrapExpression
called by: src/extract/functions.ts#extractFunctions
</contract>

<source>
function namedFunctions(sf: ts.SourceFile, effects: EffectAnalysis): NamedFunction[] {
  const out: NamedFunction[] = [];
  const add = (name: string, node: FunctionNode, exportDecl: ts.Node, canExport = true) => {
    const unit = effects.unitOf(node);
    if (unit) out.push({ name, node, exportDecl, canExport, unit });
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
            if (!propName) continue;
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
        if (ts.isConstructorDeclaration(m) && m.body) add(`${cls}.constructor`, m, stmt, !isPrivate);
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
</source>
```

## 9. `fn:src/workspace.ts#workspaceGlobs`

Tags: function medium private effects

```text
Write the purpose of the function `workspaceGlobs` in `src/workspace.ts`.

<contract>
signature: workspaceGlobs(root: string): string[]
param root: string
returns: string[]
side effects: fs_read
  fs_read: src/workspace.ts#workspaceGlobs -> fs.existsSync() at src/workspace.ts:96
calls: src/workspace.ts#readJson
called by: src/workspace.ts#findWorkspacePackages
</contract>

<source>
function workspaceGlobs(root: string): string[] {
  const pnpm = path.join(root, "pnpm-workspace.yaml");
  if (fs.existsSync(pnpm)) {
    const doc = parseYaml(fs.readFileSync(pnpm, "utf8")) as { packages?: string[] } | null;
    return doc?.packages ?? [];
  }
  const manifest = readJson(path.join(root, "package.json"));
  const ws = manifest?.workspaces;
  if (Array.isArray(ws)) return ws as string[];
  if (ws && typeof ws === "object" && Array.isArray((ws as { packages?: unknown }).packages)) {
    return (ws as { packages: string[] }).packages;
  }
  return [];
}
</source>
```

## 10. `fn:ui/src/Drawer.tsx#RawView`

Tags: function medium private effects

```text
Write the purpose of the function `RawView` in `ui/src/Drawer.tsx`.

<contract>
signature: RawView({ id, kind, line }: { id: string; kind: "contract" | "source"; line?: number; }): import("/Users/akaisenghor/Projects/…
param { id, kind, line }: { id: string; kind: "contract" | "source"; line?: number; }
  .id: string
  .kind: "source" | "contract"
  .line?: number | undefined
returns: React.JSX.Element
  .type: any
  .props: any
  .key: string | null
side effects: net_out
  net_out: ui/src/Drawer.tsx#RawView -> fetch() at ui/src/Drawer.tsx:284
called by: ui/src/Drawer.tsx#Drawer
</contract>

<source>
function RawView({ id, kind, line }: { id: string; kind: "contract" | "source"; line?: number }) {
  const [raw, setRaw] = useState<RawPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lineRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    setRaw(null);
    setError(null);
    fetch(`/api/raw?id=${encodeURIComponent(id)}&kind=${kind}`)
      .then((r) => (r.ok ? r.json() : r.json().then((b) => Promise.reject(new Error(b.error)))))
      .then(setRaw)
      .catch((e: Error) => setError(e.message));
  }, [id, kind]);
  useEffect(() => lineRef.current?.scrollIntoView({ block: "center" }), [raw]);
  if (error) return <div className="warn">{error}</div>;
  if (!raw) return <div className="muted">Loading…</div>;
  const lines = raw.text.replace(/\n$/, "").split("\n");
  return (
    <>
      <div className="drawer-path">{raw.path}</div>
      <pre className="code">
        {lines.map((text, i) => (
          <div key={i} ref={i + 1 === line ? lineRef : undefined} className={i + 1 === line ? "code-line is-target" : "code-line"}>
            <span className="ln">{i + 1}</span>
            <span>{text || " "}</span>
          </div>
        ))}
      </pre>
    </>
  );
}
</source>
```

## 11. `fn:ui/src/effects.tsx#EffectChips`

Tags: function medium exported

```text
Write the purpose of the function `EffectChips` in `ui/src/effects.tsx`.

<contract>
signature: EffectChips({ effects, empty }: { effects: string[]; empty?: string; }): import("/Users/akaisenghor/Projects/patchbay/node_modules…
param { effects, empty = "no side effects" }: { effects: string[]; empty?: string; }
  .effects: string[]
  .empty?: string | undefined
returns: React.JSX.Element
  .type: any
  .props: any
  .key: string | null
called by: ui/src/App.tsx#ContractCanvas, ui/src/Drawer.tsx#FunctionView, ui/src/Drawer.tsx#ModuleView
</contract>

<source>
export function EffectChips({ effects, empty = "no side effects" }: { effects: string[]; empty?: string }) {
  if (effects.length === 0) return <span className="chip chip-none">{empty}</span>;
  return (
    <>
      {effects.map((e) => (
        <span key={e} className={`chip chip-${GROUP[e as Effect] ?? "env"}`} title={e}>
          {LABEL[e as Effect] ?? e}
        </span>
      ))}
    </>
  );
}
</source>
```

## 12. `fn:src/server/events.ts#EventHub.attach`

Tags: function medium exported

```text
Write the purpose of the function `EventHub.attach` in `src/server/events.ts`.

<contract>
signature: EventHub.attach(res: http.ServerResponse): void
param res: http.ServerResponse<http.IncomingMessage>
returns: void
called by: src/server/server.ts#createServer
</contract>

<source>
  attach(res: http.ServerResponse): void {
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-store",
      connection: "keep-alive",
    });
    res.write(": connected\n\n");
    if (this.last) res.write(`data: ${JSON.stringify(this.last)}\n\n`);
    this.clients.add(res);
    res.on("close", () => this.clients.delete(res));
  }
</source>
```

## 13. `fn:src/summaries.ts#section`

Tags: function short private

```text
Write the purpose of the function `section` in `src/summaries.ts`.

<contract>
signature: section(title: string, body: string): string
param title: string
param body: string
returns: string
called by: src/summaries.ts#summaryTargets, src/summaries.ts#withCurrent
</contract>

<source>
function section(title: string, body: string): string {
  return body ? `<${title}>\n${body}\n</${title}>` : "";
}
</source>
```

## 14. `fn:src/effects/table.ts#candidates`

Tags: function short private

```text
Write the purpose of the function `candidates` in `src/effects/table.ts`.

<contract>
signature: candidates(moduleName: string): string[]
param moduleName: string
returns: string[]
called by: src/effects/table.ts#effectsFor, src/effects/table.ts#loadEffectTable
</contract>

<source>
function candidates(moduleName: string): string[] {
  let m = moduleName.replace(/^node:/, "").replace(/^@types\//, "");
  const parts = m.split("/");
  const pkg = m.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
  return m === pkg ? [m] : [m, pkg];
}
</source>
```

## 15. `fn:ui/src/cards.tsx#rowOf`

Tags: function medium private

```text
Write the purpose of the function `rowOf` in `ui/src/cards.tsx`.

<contract>
signature: rowOf(fn: FunctionContract, id: string, status: FnRow["status"]): FnRow
param fn: FunctionContract
  .name: string
  .exported: boolean
  .line: number
  .end_line: number
  .signature: string
  .params: ParamInfo[]
  .returns: string
  .return_fields?: TypeField[] | undefined
  .side_effects: ("db_read" | "db_write" | "net_out" | "fs_read" | "fs_write" | "env_read" | "process_spawn" | "clock" | "random")[]
  .effect_paths: EffectPath[]
  .calls: string[]
  .called_by: string[]
  .source_hash: string
param id: string
param status: "class" | FunctionStatus | "value"
returns: FnRow
  .id: string
  .name: string
  .params: string
  .returns: string
  .effects: ("db_read" | "db_write" | "net_out" | "fs_read" | "fs_write" | "env_read" | "process_spawn" | "clock" | "random")[]
  .status: "class" | FunctionStatus | "value"
called by: ui/src/cards.tsx#dirCardModel, ui/src/cards.tsx#fileCardModel
</contract>

<source>
function rowOf(fn: FunctionContract, id: string, status: FnRow["status"]): FnRow {
  return {
    id,
    name: fn.name,
    params: fn.params.map((p) => p.name + (p.optional ? "?" : "")).join(", "),
    returns: fn.returns,
    effects: fn.side_effects,
    status,
  };
}
</source>
```

## 16. `fn:src/extract/effects.ts#isFunctionWithBody`

Tags: function medium private

```text
Write the purpose of the function `isFunctionWithBody` in `src/extract/effects.ts`.

<contract>
signature: isFunctionWithBody(node: ts.Node): node is FunctionLikeWithBody
param node: ts.Node
  .kind: ts.SyntaxKind
  .flags: ts.NodeFlags
  .parent: ts.Node
  .getSourceFile: () => ts.SourceFile
  .getChildCount: (sourceFile?: ts.SourceFile) => number
  .getChildAt: (index: number, sourceFile?: ts.SourceFile) => ts.Node
  .getChildren: (sourceFile?: ts.SourceFile) => readonly ts.Node[]
  .getStart: (sourceFile?: ts.SourceFile, includeJsDocComment?: boolean) => number
  .getFullStart: () => number
  .getEnd: () => number
  .getWidth: (sourceFile?: ts.SourceFileLike) => number
  .getFullWidth: () => number
  .getLeadingTriviaWidth: (sourceFile?: ts.SourceFile) => number
  .getFullText: (sourceFile?: ts.SourceFile) => string
  .getText: (sourceFile?: ts.SourceFile) => string
returns: boolean
called by: src/extract/effects.ts#analyzeEffects
</contract>

<source>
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
</source>
```

## 17. `fn:src/topology/streams.ts#writeReverted`

Tags: function short exported effects

```text
Write the purpose of the function `writeReverted` in `src/topology/streams.ts`.

<contract>
signature: writeReverted(root: string, ids: Set<string>): void
param root: string
param ids: Set<string>
returns: void
side effects: fs_write
  fs_write: src/topology/streams.ts#writeReverted -> fs.mkdirSync() at src/topology/streams.ts:26
calls: src/topology/streams.ts#revertedPath
called by: src/server/server.ts#actOnDiffs, src/server/server.ts#readDrift
</contract>

<source>
export function writeReverted(root: string, ids: Set<string>): void {
  const file = revertedPath(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ reverted: [...ids].sort() }, null, 2) + "\n");
}
</source>
```

## 18. `fn:src/watcher.ts#refresh`

Tags: function short exported effects

```text
Write the purpose of the function `refresh` in `src/watcher.ts`.

<contract>
signature: refresh(root: string): RefreshResult
param root: string
returns: RefreshResult
  .ms: number
  .changed: string[]
side effects: fs_read, fs_write, clock
  fs_read: src/watcher.ts#refresh -> src/topology/write.ts#writeTopology -> fs.readdirSync() at src/topology/write.ts:77
  fs_write: src/watcher.ts#refresh -> src/topology/write.ts#writeTopology -> fs.mkdirSync() at src/topology/write.ts:70
  clock: src/watcher.ts#refresh -> performance.now() at src/watcher.ts:35
calls: src/extract/index.ts#extract, src/topology/write.ts#writeTopology
called by: src/cli.ts#serve, src/watcher.ts#watchRepo
</contract>

<source>
export function refresh(root: string): RefreshResult {
  const started = performance.now();
  const summary = writeTopology(extract(root), { seed: false });
  return { ms: Math.round(performance.now() - started), changed: summary.changed };
}
</source>
```

## 19. `fn:src/extract/imports.ts#extractImports`

Tags: function long exported

```text
Write the purpose of the function `extractImports` in `src/extract/imports.ts`.

<contract>
signature: extractImports(sf: ts.SourceFile, project: Project): FileImports
param sf: ts.SourceFile
  .kind: ts.SyntaxKind.SourceFile
  .statements: ts.NodeArray<ts.Statement>
  .endOfFileToken: ts.Token<ts.SyntaxKind.EndOfFileToken>
  .fileName: string
  .text: string
  .amdDependencies: readonly ts.AmdDependency[]
  .moduleName?: string | undefined
  .referencedFiles: readonly ts.FileReference[]
  .typeReferenceDirectives: readonly ts.FileReference[]
  .libReferenceDirectives: readonly ts.FileReference[]
  .languageVariant: ts.LanguageVariant
  .isDeclarationFile: boolean
  .hasNoDefaultLib: boolean
  .languageVersion: ts.ScriptTarget
  .impliedNodeFormat?: ts.ResolutionMode
param project: Project
  .root: string
  .program: ts.Program
  .checker: ts.TypeChecker
  .sources: Set<string>
  .tests: Set<string>
  .workspace: WorkspacePackage[]
  .rel: (abs: string) => string
  .resolve: (specifier: string, containingFile: string) => string | undefined
returns: FileImports
  .local: Map<string, boolean>
  .external: string[]
calls: src/extract/imports.ts#packageName
called by: src/extract/index.ts#extract
</contract>

<source>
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
</source>
```

## 20. `fn:src/extract/effects.ts#analyzeEffects`

Tags: function long exported

```text
Write the purpose of the function `analyzeEffects` in `src/extract/effects.ts`.

<contract>
signature: analyzeEffects(project: Project, table: EffectTable): EffectAnalysis
param project: Project
  .root: string
  .program: ts.Program
  .checker: ts.TypeChecker
  .sources: Set<string>
  .tests: Set<string>
  .workspace: WorkspacePackage[]
  .rel: (abs: string) => string
  .resolve: (specifier: string, containingFile: string) => string | undefined
param table: EffectTable
  .lookup: (moduleName: string) => EffectCategory | undefined
returns: EffectAnalysis
  .fileEffects: (file: string) => Set<Effect>
  .declarationEffects: (decl: ts.Declaration) => Set<Effect>
  .unitOf: (node: ts.Node) => Unit | undefined
  .unitsOf: (file: string) => Unit[]
  .effectsOf: (unit: Unit) => Set<Effect>
  .effectPath: (unit: Unit, effect: Effect) => { units: Unit[]; site: string; } | undefined
calls: src/effects/table.ts#effectsFor, src/extract/effects.ts#importSpecifierOf, src/extract/effects.ts#isDeclarationNameOf, src/extract/effects.ts#isFunctionWithBody, src/extract/effects.ts#originModule, src/extract/effects.ts#rootIdentifier
called by: src/extract/index.ts#extract
</contract>

<source>
export function analyzeEffects(project: Project, table: EffectTable): EffectAnalysis {
  const { program, checker } = project;
  const unitOf = new Map<ts.Node, Unit>();
  const fileUnits = new Map<string, Unit[]>();
  const sourceFiles = program.getSourceFiles().filter((sf) => project.sources.has(sf.fileName));

  // Pass 1: create a unit for every function body and for each file's top level.
  for (const sf of sourceFiles) {
    const units: Unit[] = [];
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
      if (isFunctionWithBody(node)) make(node);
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
  const unitsForDeclaration = (decl: ts.Declaration): Unit[] => {
    const direct = unitOf.get(decl);
    if (direct) return [direct];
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
    if (!sym) return true;
    return (sym.declarations ?? []).every((d) => {
      const sf = d.getSourceFile();
      return program.isSourceFileDefaultLibrary(sf) || sf.fileName.includes("/node_modules/");
    });
  };

  /** Modules imported by the `new X()` / `x()` expressions in a variable's initializer. */
  const constructedFrom = (sym: ts.Symbol, depth: number): string[] => {
    if (depth > 3) return [];
    const out: string[] = [];
    for (const decl of sym.declarations ?? []) {
      if (!(ts.isVariableDeclaration(decl) || ts.isPropertyDeclaration(decl)) || !decl.initializer) continue;
      const visit = (n: ts.Node) => {
        if (isFunctionWithBody(n)) return;
        if (ts.isNewExpression(n) || ts.isCallExpression(n)) {
          const r = rootIdentifier(n.expression);
          const s = r && checker.getSymbolAtLocation(r);
          if (s && s.flags & ts.SymbolFlags.Alias) {
            const imp = importSpecifierOf(s);
            if (imp && !imp.module.startsWith(".")) out.push(imp.module);
            else out.push(...constructedFrom(resolveAlias(s), depth + 1));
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

  const calleeText = (expr: ts.Expression): string | undefined => {
    if (ts.isIdentifier(expr)) return expr.text;
    if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression)) {
      return `${expr.expression.text}.${expr.name.text}`;
    }
    return undefined;
  };

  /** External effects of one call or `new` expression. */
  const externalEffects = (call: ts.CallExpression | ts.NewExpression): Effect[] => {
    const callee = call.expression;
    const root = rootIdentifier(callee);

    if (root && isGlobal(root)) {
      const text = calleeText(callee);
      if (ts.isNewExpression(call) && text === "Date" && (call.arguments?.length ?? 0) === 0) return ["clock"];
      if (text && GLOBAL_CALLS[text]) return GLOBAL_CALLS[text];
    }

    const nameNode = ts.isPropertyAccessExpression(callee)
      ? callee.name
      : ts.isIdentifier(callee)
        ? callee
        : undefined;
    let member = nameNode?.text ?? "";
    const origins: string[] = [];

    // 1. Where the called symbol is declared (handles methods on typed client instances).
    if (nameNode) {
      const sym = checker.getSymbolAtLocation(nameNode);
      if (sym) {
        if (sym.flags & ts.SymbolFlags.Alias) {
          const imp = importSpecifierOf(sym);
          if (imp) {
            origins.push(imp.module);
            if (nameNode === callee) member = imp.member;
          }
        }
        for (const d of resolveAlias(sym).declarations ?? []) {
          const m = originModule(d);
          if (m) origins.push(m);
        }
      }
    }
    // 2. The import the root identifier comes from (works without installed types).
    if (root && root !== nameNode) {
      const rootSym = checker.getSymbolAtLocation(root);
      if (rootSym && rootSym.flags & ts.SymbolFlags.Alias) {
        const imp = importSpecifierOf(rootSym);
        if (imp) origins.push(imp.module);
      }
      // 3. Where the root value's type is declared (e.g. `const db = new PrismaClient()`).
      if (rootSym) {
        const typeSym = checker.getTypeAtLocation(root).getSymbol();
        for (const d of typeSym?.declarations ?? []) {
          const m = originModule(d);
          if (m) origins.push(m);
        }
        // 4. The module whose constructor or factory built the root value, traced
        //    through local variables and re-exports (works without installed types).
        origins.push(...constructedFrom(resolveAlias(rootSym), 0));
      }
    }

    for (const origin of origins) {
      if (origin.startsWith(".")) continue;
      const category = table.lookup(origin);
      if (category) return effectsFor(category, origin, member);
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
        if (!ts.isSourceFile(unit.node)) unit.calls.add(own);
        current = own;
      }

      const site = (what: string) =>
        `${what} at ${project.rel(sf.fileName)}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`;
      const record = (e: Effect, what: string) => {
        current.direct.add(e);
        if (!current.sites.has(e)) current.sites.set(e, site(what));
      };
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        const effects = externalEffects(node);
        if (effects.length > 0) {
          const text = calleeText(node.expression) ?? node.expression.getText(sf).replace(/\s+/g, " ").slice(0, 40);
          const what = ts.isNewExpression(node) ? `new ${text}()` : `${text}()`;
          for (const e of effects) record(e, what);
        }
      } else if (ts.isPropertyAccessExpression(node) && node.name.text === "env") {
        const obj = node.expression;
        const isProcessEnv = ts.isIdentifier(obj) && obj.text === "process" && isGlobal(obj);
        const isImportMetaEnv = ts.isMetaProperty(obj) && obj.keywordToken === ts.SyntaxKind.ImportKeyword;
        if (isProcessEnv) record("env_read", "process.env");
        if (isImportMetaEnv) record("env_read", "import.meta.env");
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
              if (target === current || isDeclarationNameOf(node, decl)) continue;
              if (inReexport) current.reexports.add(target);
              else current.calls.add(target);
            }
          }
        }
      }

      ts.forEachChild(node, (child) => visit(child, current));
    };
    const top = unitOf.get(sf)!;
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
  let changed = true;
  while (changed) {
    changed = false;
    for (const u of unitOf.values()) {
      const mine = total.get(u)!;
      for (const callee of u.calls) {
        for (const e of total.get(callee)!) {
          if (!mine.has(e)) {
            mine.add(e);
            via.get(u)!.set(e, callee);
            changed = true;
          }
        }
      }
    }
  }

  const effectPath = (unit: Unit, effect: Effect) => {
    const units: Unit[] = [];
    const seen = new Set<Unit>();
    for (let u: Unit | undefined = unit; u && !seen.has(u); u = via.get(u)!.get(effect)) {
      seen.add(u);
      units.push(u);
      const site = u.sites.get(effect);
      if (site) return { units, site };
    }
    return undefined;
  };

  const union = (units: Iterable<Unit>) => {
    const out = new Set<Effect>();
    for (const u of units) for (const e of total.get(u)!) out.add(e);
    return out;
  };

  return {
    unitOf: (node) => unitOf.get(node),
    unitsOf: (file) => fileUnits.get(file) ?? [],
    effectsOf: (unit) => total.get(unit)!,
    effectPath,
    fileEffects: (file) => {
      const units = fileUnits.get(file) ?? [];
      return union([...units, ...units.flatMap((u) => [...u.reexports])]);
    },
    declarationEffects: (decl) => {
      if (ts.isClassDeclaration(decl) || ts.isClassExpression(decl)) {
        const members: Unit[] = [];
        const visit = (n: ts.Node) => {
          const u = unitOf.get(n);
          if (u) members.push(u);
          ts.forEachChild(n, visit);
        };
        ts.forEachChild(decl, visit);
        return union(members);
      }
      return union(unitsForDeclaration(decl));
    },
  };
}
</source>
```

## 21. `fn:src/server/server.ts#readDrift`

Tags: function short private effects

```text
Write the purpose of the function `readDrift` in `src/server/server.ts`.

<contract>
signature: readDrift(root: string, contracts: ContractDoc[]): import("/Users/akaisenghor/Projects/patchbay/src/drift").Drift
param root: string
param contracts: ContractDoc[]
returns: Drift
  .staged: StagedDiff[]
  .broken: StagedDiff[]
side effects: fs_read, fs_write
  fs_read: src/server/server.ts#readDrift -> src/topology/streams.ts#readReverted -> fs.existsSync() at src/topology/streams.ts:15
  fs_write: src/server/server.ts#readDrift -> src/topology/streams.ts#writeReverted -> fs.mkdirSync() at src/topology/streams.ts:26
calls: src/drift.ts#computeDrift, src/drift.ts#contractDrift, src/topology/streams.ts#readReverted, src/topology/streams.ts#writeReverted
called by: src/server/server.ts#readGraph
</contract>

<source>
function readDrift(root: string, contracts: ContractDoc[]) {
  const reverted = readReverted(root);
  const current = new Set(contracts.flatMap((c) => contractDrift(c).map((d) => d.id)));
  const kept = new Set([...reverted].filter((id) => current.has(id)));
  if (kept.size !== reverted.size) writeReverted(root, kept);
  return computeDrift(contracts, kept);
}
</source>
```

## 22. `fn:src/topology/write.ts#writeIfChanged`

Tags: function short private effects

```text
Write the purpose of the function `writeIfChanged` in `src/topology/write.ts`.

<contract>
signature: writeIfChanged(file: string, text: string): boolean
param file: string
param text: string
returns: boolean
side effects: fs_read, fs_write
  fs_read: src/topology/write.ts#writeIfChanged -> fs.existsSync() at src/topology/write.ts:58
  fs_write: src/topology/write.ts#writeIfChanged -> fs.writeFileSync() at src/topology/write.ts:59
called by: src/topology/write.ts#acceptDiffs, src/topology/write.ts#writeTopology
</contract>

<source>
function writeIfChanged(file: string, text: string): boolean {
  if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === text) return false;
  fs.writeFileSync(file, text);
  return true;
}
</source>
```

## 23. `fn:ui/src/App.tsx#ContractCanvas`

Tags: function long private effects

```text
Write the purpose of the function `ContractCanvas` in `ui/src/App.tsx`.

<contract>
signature: ContractCanvas({ graph, act }: { graph: GraphPayload; act: (action: "accept" | "revert", ids: string[]) => void; }): import("/Users/a…
param { graph, act }: { graph: GraphPayload; act: (action: "accept" | "revert", ids: string[]) => void; }
  .graph: GraphPayload
  .act: (action: "accept" | "revert", ids: string[]) => void
returns: React.JSX.Element
  .type: any
  .props: any
  .key: string | null
side effects: net_out
  net_out: ui/src/App.tsx#ContractCanvas -> ui/src/Drawer.tsx#Drawer -> ui/src/Drawer.tsx#RawView -> fetch() at ui/src/Drawer.tsx:284
calls: src/modules.ts#buildTree, src/modules.ts#callEdges, src/modules.ts#dirStats, src/modules.ts#filesUnder, src/modules.ts#functionIndex, src/modules.ts#moduleContract, ui/src/App.tsx#ancestorsOf, ui/src/App.tsx#collapseSet, ui/src/App.tsx#framesOf, ui/src/Drawer.tsx#Drawer, ui/src/StagedPanel.tsx#StagedPanel, ui/src/canvas-context.ts#useCanvas, ui/src/cards.tsx#Actions, ui/src/cards.tsx#DiffBlock, ui/src/cards.tsx#Rows, ui/src/cards.tsx#dirCardModel, ui/src/cards.tsx#fileCardModel, ui/src/cards.tsx#stop, ui/src/cards.tsx#useCardClass, ui/src/effects.tsx#EffectChips, ui/src/graph.ts#aggregateEdges, ui/src/graph.ts#defaultExpanded, ui/src/graph.ts#dirKey, ui/src/graph.ts#fileKey, ui/src/graph.ts#oneHop, ui/src/graph.ts#visibleNodes, ui/src/layout.ts#collapseInPlace, ui/src/layout.ts#expandInPlace, ui/src/layout.ts#layoutNested, ui/src/layout.ts#resizeInPlace
called by: ui/src/App.tsx#App
</contract>

<source>
function ContractCanvas({ graph, act }: { graph: GraphPayload; act: (action: "accept" | "revert", ids: string[]) => void }) {
  const tree = useMemo(() => buildTree(graph.contracts), [graph]);
  const flow = useReactFlow();

  // Staged and broken diffs per contract id, and counts per folder.
  const driftByNode = useMemo(() => {
    const m = new Map<string, CardDrift>();
    const add = (d: Drift["staged"][number], kind: keyof CardDrift) => {
      if (!m.has(d.node)) m.set(d.node, { staged: [], broken: [] });
      m.get(d.node)![kind].push(d);
    };
    graph.drift.staged.forEach((d) => add(d, "staged"));
    graph.drift.broken.forEach((d) => add(d, "broken"));
    return m;
  }, [graph]);

  // Contracts: every function, every folder's module contract, and every card's content.
  const fns = useMemo(() => functionIndex(tree), [tree]);
  // Edges are function calls between files, not imports.
  const calls = useMemo(() => callEdges(tree), [tree]);
  const modules = useMemo(() => {
    const m = new Map<string, ModuleContract>();
    for (const path of tree.dirs.keys()) m.set(path, moduleContract(tree, fns, path));
    return m;
  }, [tree, fns]);
  const fileModels = useMemo(() => {
    const m = new Map<string, FileCardModel>();
    for (const c of tree.contracts.values()) {
      const dirPath = tree.fileDir.get(c.id)!;
      m.set(
        c.id,
        fileCardModel(
          c,
          dirPath === ROOT ? "/" : dirPath,
          tree.dirs.get(dirPath)!.label,
          dirPath === ROOT ? null : dirPath,
          fns,
          modules.get(dirPath)!,
          driftByNode.get(c.id),
        ),
      );
    }
    return m;
  }, [tree, fns, modules, driftByNode]);
  const dirModels = useMemo(() => {
    const m = new Map<string, DirCardModel>();
    for (const dir of tree.dirs.values()) {
      if (dir.path === ROOT) continue;
      const count = { staged: 0, broken: 0, files: 0 };
      for (const id of filesUnder(tree, dir.path)) {
        const d = driftByNode.get(id);
        if (!d) continue;
        count.staged += d.staged.length;
        count.broken += d.broken.length;
        count.files++;
      }
      m.set(
        dir.path,
        dirCardModel(dir.label, dir.path, dir.parent === ROOT ? null : dir.parent, dirStats(tree, dir.path), modules.get(dir.path)!, count),
      );
    }
    return m;
  }, [tree, modules, driftByNode]);

  const sizeOf = useCallback(
    (key: string): Size => ({
      width: CARD_WIDTH,
      height: key.startsWith("f:") ? fileModels.get(key.slice(2))!.height : dirModels.get(key.slice(2))!.height,
    }),
    [fileModels, dirModels],
  );

  const makeView = useCallback(
    (expanded: Set<string>, positions: Map<string, Pos>): View => ({
      tree,
      expanded,
      positions,
      heights: new Map([...positions.keys()].map((k) => [k, sizeOf(k).height])),
    }),
    [tree, sizeOf],
  );

  /** Every open folder is laid out as its own block, so its cards stay inside its frame. */
  const fullLayout = useCallback(
    (expanded: Set<string>): View => {
      const level = (path: string): LayoutLevel => {
        const dir = tree.dirs.get(path)!;
        const itemOf = (contractId: string): string | undefined => {
          let p = tree.fileDir.get(contractId)!;
          if (p === path) return fileKey(contractId);
          while (p !== ROOT) {
            const d = tree.dirs.get(p)!;
            if (d.parent === path) return dirKey(p);
            p = d.parent!;
          }
          return undefined;
        };
        const edges = new Map<string, { from: string; to: string }>();
        for (const e of calls) {
          const from = itemOf(e.from);
          const to = itemOf(e.to);
          if (from && to && from !== to) edges.set(`${from}->${to}`, { from, to });
        }
        return {
          cards: [
            ...dir.files.map((id) => ({ key: fileKey(id), ...sizeOf(fileKey(id)) })),
            ...dir.childDirs.filter((c) => !expanded.has(c)).map((c) => ({ key: dirKey(c), ...sizeOf(dirKey(c)) })),
          ],
          blocks: dir.childDirs.filter((c) => expanded.has(c)).map((c) => ({ key: dirKey(c), level: level(c) })),
          edges: [...edges.values()],
        };
      };
      return makeView(expanded, layoutNested(level(ROOT)));
    },
    [tree, calls, sizeOf, makeView],
  );

  const [rawView, setView] = useState<View>(() => fullLayout(defaultExpanded(tree)));
  // New data from disk (the watcher, or Accept/Revert): keep open folders and card
  // positions. Cards whose height changed push the cards below them; a card that did
  // not exist before (new file or folder) triggers a full layout of the open folders.
  const view = useMemo((): View => {
    if (rawView.tree === tree) return rawView;
    const expanded = new Set([...rawView.expanded].filter((p) => p === ROOT || tree.dirs.has(p)));
    const keys = visibleNodes(tree, expanded).map((n) => n.key);
    if (!keys.every((k) => rawView.positions.has(k))) return fullLayout(expanded);
    const positions = new Map(keys.map((k) => [k, rawView.positions.get(k)!]));
    const oldSize = (k: string): Size => ({ width: CARD_WIDTH, height: rawView.heights.get(k) ?? sizeOf(k).height });
    const oldFrames = framesOf(rawView.tree, rawView.expanded, rawView.positions, oldSize);
    const columnOf = (k: string) => {
      const outer = ancestorsOf(rawView.tree, k).find((p) => oldFrames.has(p));
      return outer ? oldFrames.get(outer)! : { x: positions.get(k)!.x, width: CARD_WIDTH };
    };
    return makeView(expanded, resizeInPlace(positions, (k) => oldSize(k).height, sizeOf, columnOf));
  }, [rawView, tree, fullLayout, makeView, sizeOf]);
  useLayoutEffect(() => {
    if (view !== rawView) setView(view);
  }, [view, rawView]);
  const [hovered, setHovered] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [drawer, setDrawer] = useState<DrawerTarget | { kind: "staged" } | null>(null);
  /** Node keys to frame after the next layout; "all" frames every visible node. */
  const [focus, setFocus] = useState<string[] | "all" | null>("all");

  const visible = useMemo(() => visibleNodes(tree, view.expanded), [tree, view.expanded]);
  const edges = useMemo(() => aggregateEdges(tree, view.expanded, calls), [tree, view.expanded, calls]);

  // Frames around open folders, from card positions.
  const frames = useMemo(() => framesOf(tree, view.expanded, view.positions, sizeOf), [view, tree, sizeOf]);

  /** Open one folder in `v`, laying its contents out where its card was. */
  const expandStep = (v: View, path: string): { view: View; added: string[] } => {
    const expanded = new Set(v.expanded).add(path);
    const before = new Set(visibleNodes(tree, v.expanded).map((n) => n.key));
    const after = visibleNodes(tree, expanded).map((n) => n.key);
    const added = after.filter((k) => !before.has(k));
    const kept = after.filter((k) => before.has(k));
    if (v.positions.has(dirKey(path))) {
      const addedSet = new Set(added);
      const internal = aggregateEdges(tree, expanded, calls).filter((e) => addedSet.has(e.from) && addedSet.has(e.to));
      const positions = expandInPlace(v.positions, sizeOf, dirKey(path), added, internal, kept);
      if (after.every((k) => positions.has(k))) return { view: makeView(expanded, positions), added };
    }
    // Fall back to a full layout if any visible card ended up without a position.
    return { view: fullLayout(expanded), added };
  };

  /** Apply a new expanded set, keeping cards in place where possible. */
  const changeExpanded = (expanded: Set<string>, mode: "expand" | "collapse", path: string) => {
    let next: View;
    let focusKeys: string[];
    if (mode === "expand") {
      const step = expandStep(view, path);
      next = step.view;
      focusKeys = step.added;
    } else {
      const after = visibleNodes(tree, expanded).map((n) => n.key);
      const before = new Set(visible.map((n) => n.key));
      const kept = after.filter((k) => before.has(k));
      const positions = frames.has(path)
        ? collapseInPlace(view.positions, sizeOf, frames.get(path)!, dirKey(path), kept)
        : undefined;
      next = positions && after.every((k) => positions.has(k)) ? makeView(expanded, positions) : fullLayout(expanded);
      focusKeys = [dirKey(path)];
    }
    setHovered(null);
    setView(next);
    setFocus(focusKeys);
  };

  /** Open every folder down to a contract's card, then select and frame it. */
  const reveal = (contractId: string) => {
    const key = fileKey(contractId);
    let v = view;
    for (const p of ancestorsOf(tree, key)) if (!v.expanded.has(p)) v = expandStep(v, p).view;
    setHovered(null);
    setView(v);
    setSelected(new Set([key]));
    setFocus([key]);
  };

  const ctx: CanvasCtx = {
    spot: hovered && visible.some((n) => n.key === hovered) ? oneHop(edges, hovered) : null,
    selected,
    expand: (path) => {
      if (!view.expanded.has(path)) changeExpanded(new Set(view.expanded).add(path), "expand", path);
    },
    collapse: (path) => {
      if (path !== ROOT) changeExpanded(collapseSet(tree, view.expanded, path), "collapse", path);
    },
    neighbors: (key) => setSelected((prev) => new Set([...prev, ...oneHop(edges, key).nodes])),
    raw: (id, source) => setDrawer({ kind: "file", id, source }),
    openFunction: (id) => setDrawer({ kind: "function", id }),
    openModule: (path) => setDrawer({ kind: "module", path }),
    accept: (ids) => act("accept", ids),
    revert: (ids) => act("revert", ids),
    showStaged: () => setDrawer({ kind: "staged" }),
  };

  // Node objects depend only on layout and data, never on hover or selection.
  const computedNodes = useMemo<CanvasNode[]>(() => {
    const frameNodes: FrameNode[] = [...frames].map(([path, r]: [string, Rect]) => {
      const dir = tree.dirs.get(path)!;
      const mod = modules.get(path)!;
      return {
        id: `frame:${path}`,
        type: "frame",
        position: { x: r.x, y: r.y },
        width: r.width,
        height: r.height,
        style: { width: r.width, height: r.height },
        zIndex: dir.depth,
        selectable: false,
        draggable: false,
        data: {
          label: dir.label,
          path,
          parent: dir.parent,
          interfaceNames: mod.interface.map((e) => e.name),
          entryNames: mod.entryExports.map((r) => r.fn.name),
          internalCount: mod.internal.length - mod.entryExports.length,
          files: mod.files,
        },
      };
    });
    const cardNodes = visible.flatMap((n): (FileNode | DirNode)[] => {
      const position = view.positions.get(n.key);
      if (!position) return [];
      if (n.kind === "file") {
        return [{ id: n.key, type: "file", position, zIndex: CARD_Z, data: fileModels.get(n.id)! }];
      }
      return [{ id: n.key, type: "dir", position, zIndex: CARD_Z, data: dirModels.get(n.path)! }];
    });
    return [...frameNodes, ...cardNodes];
  }, [frames, visible, view.positions, tree, modules, fileModels, dirModels]);

  // React Flow stores each node's measured size on the node object through onNodesChange.
  // Carry measurements over to the recomputed nodes so existing cards are not re-hidden.
  const [nodes, setNodes] = useState<CanvasNode[]>(computedNodes);
  useLayoutEffect(() => {
    setNodes((prev) => {
      const measured = new Map(prev.map((n) => [n.id, n.measured]));
      return computedNodes.map((n) => ({ ...n, measured: measured.get(n.id) ?? n.measured }) as CanvasNode);
    });
  }, [computedNodes]);
  const onNodesChange = useCallback(
    (changes: NodeChange<CanvasNode>[]) => setNodes((ns) => applyNodeChanges(changes, ns)),
    [],
  );

  const rfEdges = useMemo<Edge[]>(
    () =>
      edges.map((e) => {
        const lit = !!ctx.spot && ctx.spot.edges.has(e.key);
        const dim = !!ctx.spot && !lit;
        return {
          id: e.key,
          source: e.from,
          target: e.to,
          zIndex: CARD_Z - 1,
          label: e.count > 1 ? String(e.count) : undefined,
          className: ["edge", lit && "is-lit", dim && "is-dimmed", e.typeOnly && "is-type-only"]
            .filter(Boolean)
            .join(" "),
          markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14 },
          style: { strokeWidth: Math.min(1 + Math.log2(e.count), 4) },
        };
      }),
    // ctx.spot is recomputed each render; key the memo on what it is derived from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [edges, hovered, visible],
  );

  // Frame focused nodes using layout positions (React Flow may not have measured them yet).
  useEffect(() => {
    if (!focus) return;
    const keys = focus === "all" ? [...view.positions.keys()] : focus;
    const boxes = keys.flatMap((key) => {
      const p = view.positions.get(key);
      if (!p) return [];
      const s = sizeOf(key);
      return [{ x0: p.x, y0: p.y, x1: p.x + s.width, y1: p.y + s.height }];
    });
    setFocus(null);
    if (boxes.length === 0) return;
    const x = Math.min(...boxes.map((b) => b.x0));
    const y = Math.min(...boxes.map((b) => b.y0));
    const rect = {
      x,
      y,
      width: Math.max(...boxes.map((b) => b.x1)) - x,
      height: Math.max(...boxes.map((b) => b.y1)) - y,
    };
    requestAnimationFrame(() => flow.fitBounds(rect, { duration: focus === "all" ? 0 : 400, padding: 0.1 }));
  }, [focus, view.positions, sizeOf, flow]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (drawer) setDrawer(null);
      else setSelected(new Set());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer]);

  const selectedFiles = [...selected].flatMap((k) =>
    k.startsWith("f:") ? [k.slice(2)] : filesUnder(tree, k.slice(2)),
  );
  const relayout = (expanded: Set<string>) => {
    setHovered(null);
    setView(fullLayout(expanded));
    setFocus("all");
  };
  const contractIdBySource = useMemo(
    () => new Map([...tree.contracts.values()].map((c) => [c.source, c.id])),
    [tree],
  );

  return (
    <CanvasContext.Provider value={ctx}>
      <div className="canvas">
        <ReactFlow
          nodes={nodes}
          edges={rfEdges}
          onNodesChange={onNodesChange}
          nodeTypes={nodeTypes}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          minZoom={0.1}
          maxZoom={1.75}
          proOptions={{ hideAttribution: true }}
          onNodeMouseEnter={(_, n) => n.type !== "frame" && setHovered(n.id)}
          onNodeMouseLeave={(_, n) => n.type !== "frame" && setHovered(null)}
          onNodeClick={(e, n) => {
            if (n.type === "frame") return;
            // A plain click on the card that is already the only selection opens its drawer:
            // the module contract for a folder, the contract file and source for a file.
            if (!e.shiftKey && !e.metaKey && selected.size === 1 && selected.has(n.id)) {
              if (n.type === "dir") setDrawer({ kind: "module", path: (n as DirNode).data.path });
              else if (n.type === "file") {
                const { contract } = (n as FileNode).data;
                setDrawer({ kind: "file", id: contract.id, source: contract.source });
              }
              return;
            }
            setSelected((prev) => {
              if (e.shiftKey || e.metaKey) {
                const next = new Set(prev);
                if (next.has(n.id)) next.delete(n.id);
                else next.add(n.id);
                return next;
              }
              return new Set([n.id]);
            });
          }}
          onNodeDoubleClick={(_, n) => {
            if (n.type === "dir") ctx.expand((n as DirNode).data.path);
          }}
          onPaneClick={() => setSelected(new Set())}
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="var(--dot)" />
          <MiniMap
            position="bottom-left"
            pannable
            zoomable
            nodeColor={(n) =>
              n.type === "frame" ? "transparent" : n.type === "dir" ? "var(--mini-dir)" : "var(--mini-file)"
            }
            nodeStrokeColor={(n) => (n.type === "frame" ? "var(--mini-dir)" : "transparent")}
            maskColor="var(--mini-mask)"
          />
          <Controls position="bottom-right" showInteractive={false} />
          <Panel position="top-right" className="legend">
            <span className="legend-title">Side effects</span>
            {EFFECT_LEGEND.map((l) => (
              <span key={l.group} className={`chip chip-${l.group}`}>
                {l.label}
              </span>
            ))}
            <span className="legend-title">Functions</span>
            <span className="legend-row">
              <span className="swatch is-interface" /> interface: imported from outside its folder
            </span>
            <span className="legend-row">
              <span className="swatch is-exported" /> exported, used only inside its folder
            </span>
            <span className="legend-row">
              <span className="swatch is-private" /> not exported
            </span>
            <span className="legend-note">
              Arrows are function calls: A → B means a function in A calls a function in B. The number is how many
              caller → callee function pairs the arrow stands for. Hover a card to highlight its callers and callees.
            </span>
          </Panel>
          <Panel position="top-left" className="toolbar">
            <button onClick={() => relayout(defaultExpanded(tree))}>Reset view</button>
            <button onClick={() => relayout(view.expanded)} title="Re-run the layout for the folders that are open now">
              Tidy layout
            </button>
            <button onClick={() => relayout(new Set([ROOT]))}>Collapse all</button>
            <button onClick={() => relayout(new Set(tree.dirs.keys()))}>Expand all</button>
            <button
              className={graph.drift.staged.length > 0 ? "staged-button has-staged" : "staged-button"}
              onClick={() => setDrawer({ kind: "staged" })}
              title="Every staged diff in the repo, including inside collapsed folders"
            >
              {graph.drift.staged.length} staged
              {graph.drift.broken.length > 0 && <span className="diff-broken-label"> · {graph.drift.broken.length} ✕</span>}
            </button>
            <span className="muted">
              {visible.length} cards · {edges.length} edges
            </span>
          </Panel>
          {selected.size > 0 && (
            <Panel position="bottom-center" className="selection-bar">
              <span>
                {selected.size} selected · {selectedFiles.length} files
              </span>
              <button onClick={() => setSelected(new Set())}>Clear</button>
            </Panel>
          )}
        </ReactFlow>
        {drawer?.kind === "staged" && (
          <StagedPanel
            drift={graph.drift}
            contracts={tree.contracts}
            accept={(ids) => act("accept", ids)}
            revert={(ids) => act("revert", ids)}
            reveal={reveal}
            onClose={() => setDrawer(null)}
          />
        )}
        {drawer && drawer.kind !== "staged" && (
          <Drawer
            target={drawer}
            fns={fns}
            moduleAt={(p) => modules.get(p) ?? moduleContract(tree, fns, p)}
            moduleOfFile={(source) => modules.get(tree.fileDir.get(contractIdBySource.get(source)!)!)!}
            contractIdOf={(source) => contractIdBySource.get(source)}
            open={setDrawer}
            onClose={() => setDrawer(null)}
          />
        )}
      </div>
    </CanvasContext.Provider>
  );
}
</source>
```

## 24. `fn:src/summaries.ts#SummaryWorker.run`

Tags: function long private effects

```text
Write the purpose of the function `SummaryWorker.run` in `src/summaries.ts`.

<contract>
signature: SummaryWorker.run(): Promise<void>
returns: Promise<void>
side effects: fs_read, fs_write
  fs_read: src/summaries.ts#SummaryWorker.run -> src/summaries.ts#summaryTargets -> fs.readFileSync() at src/summaries.ts:115
  fs_write: src/summaries.ts#SummaryWorker.run -> src/summaries.ts#writeSummary -> fs.rmSync() at src/summaries.ts:235
calls: src/summaries.ts#nextSummary, src/summaries.ts#pendingTargets, src/summaries.ts#summaryTargets, src/summaries.ts#writeSummary
called by: src/summaries.ts#SummaryWorker.kick
</contract>

<source>
  private async run(): Promise<void> {
    this.running = true;
    // Targets whose call failed in this run are not retried until the next kick.
    const failed = new Set<string>();
    const pending = () =>
      pendingTargets(summaryTargets(this.root, this.readContracts())).filter((t) => !failed.has(t.id));
    try {
      do {
        this.again = false;
        // Write in order levels: a file's input includes its functions' purposes,
        // and a module's input includes its files' purposes.
        let queue = pending();
        while (queue.length > 0 && !this.again) {
          const order = queue[0].order;
          const level = queue.filter((t) => t.order === order);
          this.events.onProgress(queue.length, "running");
          for (let i = 0; i < level.length; i += this.concurrency) {
            const batch = level.slice(i, i + this.concurrency);
            const results = await Promise.allSettled(batch.map((t) => this.summarize(t.input)));
            results.forEach((r, j) => {
              if (r.status === "fulfilled") writeSummary(this.root, batch[j], nextSummary(batch[j], r.value));
              else {
                failed.add(batch[j].id);
                this.events.onError(`${batch[j].id}: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`);
              }
            });
            if (results.every((r) => r.status === "rejected")) {
              // Every call failed (bad credentials, network): stop until the next kick.
              this.events.onProgress(queue.length, "idle");
              return;
            }
            this.events.onProgress(queue.length - i - batch.length, "running");
            if (this.again) break;
          }
          queue = pending();
        }
      } while (this.again);
      this.events.onProgress(0, "idle");
    } finally {
      this.running = false;
    }
  }
</source>
```

## 25. `file:src/workspace.ts`

Tags: file

```text
Write the purpose of the file `src/workspace.ts`: what it provides to the rest of the codebase.

<exports>
- function toPosix
- function relPath
- function isTestPath
- function walkRepo
- function findWorkspacePackages
- function resolveWorkspaceImport
- interface RepoFiles
- interface WorkspacePackage
</exports>

<functions>
- toPosix(p: string): string (exported)
- relPath(root: string, abs: string): string (exported)
- isTestPath(rel: string): boolean (exported)
- walkRepo(root: string): RepoFiles (exported)
- readJson(file: string): Record<string, unknown> | undefined
- workspaceGlobs(root: string): string[]
- expandGlob(root: string, glob: string): string[]
- findWorkspacePackages(root: string): WorkspacePackage[] (exported)
- pickExportTarget(target: unknown): string | undefined
- firstExisting(dir: string, stems: string[]): string | undefined
- resolveWorkspaceImport(specifier: string, packages: WorkspacePackage[]): string | undefined (exported)
</functions>

<side_effects>
fs_read
</side_effects>

<source>
import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";

/** Directory names never walked when collecting source files. */
const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  "out",
  "coverage",
  "__fixtures__",
  "fixtures",
]);

const TS_FILE = /\.(c|m)?tsx?$/;
const DECL_FILE = /\.d\.(c|m)?ts$/;
const CONFIG_FILE = /\.config\.(c|m)?ts$/;
const TEST_FILE = /\.(test|spec)\.(c|m)?tsx?$/;
const TEST_DIRS = new Set([
  "__tests__",
  "__mocks__",
  "test",
  "tests",
  "testing",
  "test-utils",
  "test-helpers",
  "testutils",
]);
/** Helper files that only tests import: `test-utils.ts`, `testUtils.ts`, `test-helpers.ts`, `testing.ts`. */
const TEST_HELPER_FILE = /^(test[-_]?utils?|test[-_]?helpers?|testing)\.(c|m)?tsx?$/i;

export interface RepoFiles {
  /** Absolute paths of files that become Contract Nodes. */
  sources: string[];
  /** Absolute paths of test files and test helpers. */
  tests: string[];
  /** Absolute paths of project `.d.ts` files (ambient declarations). */
  decls: string[];
}

export function toPosix(p: string): string {
  return p.split(path.sep).join("/");
}

export function relPath(root: string, abs: string): string {
  return toPosix(path.relative(root, abs));
}

export function isTestPath(rel: string): boolean {
  if (TEST_FILE.test(rel)) return true;
  const parts = rel.split("/");
  if (TEST_HELPER_FILE.test(parts[parts.length - 1])) return true;
  return parts.slice(0, -1).some((d) => TEST_DIRS.has(d));
}

export function walkRepo(root: string): RepoFiles {
  const files: RepoFiles = { sources: [], tests: [], decls: [] };
  const visit = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) visit(abs);
        continue;
      }
      if (!entry.isFile() || !TS_FILE.test(entry.name)) continue;
      const rel = relPath(root, abs);
      if (DECL_FILE.test(entry.name)) files.decls.push(toPosix(abs));
      else if (isTestPath(rel)) files.tests.push(toPosix(abs));
      else if (CONFIG_FILE.test(entry.name)) continue;
      else files.sources.push(toPosix(abs));
    }
  };
  visit(root);
  for (const list of Object.values(files)) list.sort();
  return files;
}

export interface WorkspacePackage {
  name: string;
  dir: string;
  manifest: Record<string, unknown>;
}

function readJson(file: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

function workspaceGlobs(root: string): string[] {
  const pnpm = path.join(root, "pnpm-workspace.yaml");
  if (fs.existsSync(pnpm)) {
    const doc = parseYaml(fs.readFileSync(pnpm, "utf8")) as { packages?: string[] } | null;
    return doc?.packages ?? [];
  }
  const manifest = readJson(path.join(root, "package.json"));
  const ws = manifest?.workspaces;
  if (Array.isArray(ws)) return ws as string[];
  if (ws && typeof ws === "object" && Array.isArray((ws as { packages?: unknown }).packages)) {
    return (ws as { packages: string[] }).packages;
  }
  return [];
}

function expandGlob(root: string, glob: string): string[] {
  const clean = glob.replace(/\/+$/, "");
  const listDirs = (dir: string) =>
    fs.existsSync(dir)
      ? fs
          .readdirSync(dir, { withFileTypes: true })
          .filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules")
          .map((e) => path.join(dir, e.name))
      : [];
  if (clean.endsWith("/**")) {
    const out: string[] = [];
    const visit = (dir: string) => {
      for (const d of listDirs(dir)) {
        out.push(d);
        visit(d);
      }
    };
    visit(path.join(root, clean.slice(0, -3)));
    return out;
  }
  if (clean.endsWith("/*")) return listDirs(path.join(root, clean.slice(0, -2)));
  return [path.join(root, clean)];
}

export function findWorkspacePackages(root: string): WorkspacePackage[] {
  const packages: WorkspacePackage[] = [];
  for (const glob of workspaceGlobs(root)) {
    if (glob.startsWith("!")) continue;
    for (const dir of expandGlob(root, glob)) {
      const manifest = readJson(path.join(dir, "package.json"));
      if (manifest && typeof manifest.name === "string") {
        packages.push({ name: manifest.name, dir: toPosix(dir), manifest });
      }
    }
  }
  return packages;
}

/** First string target in a package.json `exports` condition object. */
function pickExportTarget(target: unknown): string | undefined {
  if (typeof target === "string") return target;
  if (!target || typeof target !== "object") return undefined;
  const obj = target as Record<string, unknown>;
  for (const key of ["source", "import", "default", "require", "types"]) {
    const t = pickExportTarget(obj[key]);
    if (t) return t;
  }
  for (const value of Object.values(obj)) {
    const t = pickExportTarget(value);
    if (t) return t;
  }
  return undefined;
}

const SOURCE_EXTS = [".ts", ".tsx", ".mts", ".cts", "/index.ts", "/index.tsx"];

function firstExisting(dir: string, stems: string[]): string | undefined {
  for (const stem of stems) {
    for (const ext of SOURCE_EXTS) {
      const candidate = path.join(dir, stem + ext);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return toPosix(candidate);
    }
  }
  return undefined;
}

/**
 * Resolve an import of a workspace package name to that package's source file,
 * so analysis crosses package boundaries instead of stopping at built `dist/` output.
 */
export function resolveWorkspaceImport(
  specifier: string,
  packages: WorkspacePackage[],
): string | undefined {
  const pkg = packages.find((p) => specifier === p.name || specifier.startsWith(p.name + "/"));
  if (!pkg) return undefined;
  const sub = specifier === pkg.name ? "" : specifier.slice(pkg.name.length + 1);
  const exportKey = sub ? `./${sub}` : ".";

  const stems: string[] = [];
  const exportsField = pkg.manifest.exports;
  let target: string | undefined;
  if (typeof exportsField === "string" && !sub) target = exportsField;
  else if (exportsField && typeof exportsField === "object") {
    const map = exportsField as Record<string, unknown>;
    target = pickExportTarget(exportKey in map ? map[exportKey] : sub ? undefined : map);
  }
  if (!target && !sub) {
    for (const key of ["source", "module", "main", "types"]) {
      const v = pkg.manifest[key];
      if (typeof v === "string") {
        target = v;
        break;
      }
    }
  }
  if (target) {
    const stripped = target.replace(/^\.\//, "").replace(/(\.d)?\.(c|m)?(j|t)sx?$/, "");
    stems.push(stripped, stripped.replace(/^(dist|build|lib|out|esm|cjs)\//, "src/"));
  }
  if (sub) stems.push(`src/${sub}`, sub);
  else stems.push("src/index", "index");
  return firstExisting(pkg.dir, stems);
}

</source>
```

## 26. `file:src/cli.ts`

Tags: file

```text
Write the purpose of the file `src/cli.ts`: what it provides to the rest of the codebase.

<functions>
- init(dir: string): void
- serve(dir: string, port: number, open: boolean, summaries: boolean, model: string): Promise<void>
- flag(name: string): true | undefined
- option(name: string): string | undefined
</functions>

<side_effects>
fs_read, fs_write, env_read, process_spawn, clock
</side_effects>

<source>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { extract } from "./extract/index.ts";
import { EventHub } from "./server/events.ts";
import type { SummaryState } from "./server/api.ts";
import { createServer, listen, readGraph, type WorkerStatus } from "./server/server.ts";
import { SummaryWorker } from "./summaries.ts";
import { anthropicSummarizer, hasCredentials, SUMMARY_MODEL, SUMMARY_MODELS } from "./summarizer.ts";
import { TOPOLOGY_DIR, writeTopology } from "./topology/write.ts";
import { EFFECTS } from "./types.ts";
import { refresh, watchRepo } from "./watcher.ts";

const UI_DIR = path.resolve(import.meta.dirname, "../dist/ui");
const DEFAULT_PORT = 4870;

const USAGE = `Usage:
  patchbay init [dir]                       Extract Contract Nodes into <dir>/${TOPOLOGY_DIR}/
  patchbay [dir] [--port N] [--no-open]     Start the canvas for <dir> and watch it for changes
           [--no-summaries]                 (runs init first if needed). Purposes are written by
           [--summary-model ID]             ${SUMMARY_MODEL} when Anthropic credentials are set
                                            (ANTHROPIC_API_KEY or \`ant auth login\`);
                                            --summary-model picks one of ${SUMMARY_MODELS.join(", ")};
                                            --no-summaries turns them off.`;

function init(dir: string) {
  const started = performance.now();
  const extraction = extract(dir);
  const summary = writeTopology(extraction, { seed: true });
  const seconds = ((performance.now() - started) / 1000).toFixed(1);

  const counts = new Map<string, number>();
  for (const f of extraction.files) {
    for (const e of f.derived.side_effects) counts.set(e, (counts.get(e) ?? 0) + 1);
  }
  const pure = extraction.files.filter((f) => f.derived.side_effects.length === 0).length;
  const untested = extraction.files.filter((f) => f.derived.tests.length === 0).length;

  console.log(`patchbay init ${extraction.root} (${seconds}s)`);
  console.log(`  contract nodes: ${summary.written} (${summary.created} new)`);
  console.log(`  import edges:   ${extraction.edges.length}`);
  console.log(`  tests:          ${extraction.testCount} in ${extraction.testFiles.length} files; ${untested} nodes have no linked tests`);
  console.log(`  side effects (files with each, transitive):`);
  for (const e of EFFECTS) if (counts.get(e)) console.log(`    ${e.padEnd(14)} ${counts.get(e)}`);
  console.log(`    ${"none".padEnd(14)} ${pure}`);
  if (summary.stale.length > 0) {
    console.log(`  stale contracts (source deleted, left in place): ${summary.stale.join(", ")}`);
  }
}

async function serve(dir: string, port: number, open: boolean, summaries: boolean, model: string) {
  if (!fs.existsSync(path.join(UI_DIR, "index.html"))) {
    console.error(`UI is not built (${UI_DIR} is missing). Run: npm run build:ui`);
    process.exitCode = 1;
    return;
  }
  if (!fs.existsSync(path.join(dir, TOPOLOGY_DIR, "graph.json"))) init(dir);
  else {
    // Code may have changed while nothing was watching.
    const { ms, changed } = refresh(dir);
    console.log(`patchbay refreshed ${changed.length} contracts (${ms} ms)`);
  }
  const events = new EventHub();
  const status: WorkerStatus = {
    worker: !summaries ? "off" : hasCredentials() ? "idle" : "no-credentials",
  };
  const pending = () => readGraph(dir).summaries.pending.length;
  const announce = (count: number, worker: SummaryState["worker"]) => events.send({ type: "summaries", pending: count, worker });
  let lastLogged = -1;
  const worker =
    status.worker === "idle"
      ? new SummaryWorker(dir, () => readGraph(dir).contracts, anthropicSummarizer({ model }), {
          onProgress: (count, state) => {
            // Stopping with targets left means every call in a batch failed.
            status.worker = state === "idle" && count > 0 ? "error" : state;
            if (status.worker !== "error") delete status.error;
            announce(count, status.worker);
            if (state === "idle" && count === 0 && lastLogged !== 0) console.log("  purposes up to date");
            else if (status.worker === "error") console.error(`  purposes stopped with ${count} left: ${status.error}`);
            lastLogged = count;
          },
          onError: (message) => {
            status.error = message;
          },
        })
      : null;
  const kick = () => void worker?.kick().catch((err) => console.error(`  summary worker failed: ${err}`));

  const server = createServer({ root: dir, uiDir: UI_DIR, port, events, workerStatus: () => ({ ...status }), onSummaryChange: kick });
  const bound = await listen(server, port);
  const url = `http://127.0.0.1:${bound}`;
  const staged = () => readGraph(dir).drift.staged.length;
  console.log(`patchbay serving ${dir}\n  ${url}\n  watching for changes · ${staged()} staged diffs`);
  if (status.worker === "no-credentials") {
    console.log(`  ${pending()} purposes queued; set ANTHROPIC_API_KEY or run \`ant auth login\` to write them`);
  } else if (worker) {
    console.log(`  writing ${pending()} queued purposes with ${model}`);
  }
  kick();
  watchRepo(dir, {
    onStart: () => events.send({ type: "extracting" }),
    onDone: ({ ms, changed }) => {
      events.send({ type: "updated", at: new Date().toISOString(), ms, changed });
      if (changed.length > 0) {
        console.log(`  updated ${changed.join(", ")} (${ms} ms) · ${staged()} staged diffs`);
        // A changed contract changes basis hashes, which queues its purposes again.
        kick();
      }
    },
    onError: (err) => {
      const message = err instanceof Error ? err.message : String(err);
      events.send({ type: "error", message });
      console.error(`  extraction failed: ${message}`);
    },
  });
  if (open) {
    const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open";
    spawn(opener, [url], { stdio: "ignore", detached: true }).on("error", () => {}).unref();
  }
}

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  if (i === -1) return undefined;
  args.splice(i, 1);
  return true;
};
const option = (name: string) => {
  const i = args.indexOf(name);
  if (i === -1) return undefined;
  const [, value] = args.splice(i, 2);
  return value;
};

if (flag("--help") || flag("-h")) {
  console.log(USAGE);
} else if (args[0] === "init") {
  init(path.resolve(args[1] ?? process.cwd()));
} else {
  const noOpen = flag("--no-open");
  const noSummaries = flag("--no-summaries");
  const model = option("--summary-model") ?? SUMMARY_MODEL;
  const port = Number(option("--port") ?? DEFAULT_PORT);
  if (!(SUMMARY_MODELS as readonly string[]).includes(model)) {
    console.error(`--summary-model must be one of ${SUMMARY_MODELS.join(", ")}`);
    process.exitCode = 2;
  } else {
    await serve(path.resolve(args[0] ?? process.cwd()), port, !noOpen, !noSummaries, model);
  }
}

</source>
```

## 27. `file:src/server/api.ts`

Tags: file

```text
Write the purpose of the file `src/server/api.ts`: what it provides to the rest of the codebase.

<exports>
- interface Summary
- interface SummaryState
- interface SummaryAction
- interface ContractDoc
- interface GraphEdge
- interface GraphPayload
- interface DiffAction
- type ServerEvent
- interface RawPayload
</exports>

<source>
import type { Drift } from "../drift.ts";
import type { ContractDerived } from "../types.ts";

/**
 * A summarized field (SPEC §3.1.2): written by a model from derived fields and linked
 * intent, rewritten when its basis changes, unless the user overrode it.
 */
export interface Summary {
  text: string;
  /** Hash of the inputs the text was written from. A different current hash queues an update. */
  basis: string;
  status: "unreviewed" | "confirmed" | "overridden";
}

/** State of the summary queue, in `GraphPayload.summaries`. */
export interface SummaryState {
  /** Module purposes, by module path. */
  modules: Record<string, Summary>;
  /** Target ids waiting for a summary: `fn:<source>#<name>`, `file:<source>`, `mod:<path>`. */
  pending: string[];
  /** Overridden summaries whose basis changed: the user's text may be out of date. */
  stale: string[];
  worker: "idle" | "running" | "no-credentials" | "error" | "off";
  error?: string;
}

/** Body of `POST /api/summaries`. */
export interface SummaryAction {
  target: string;
  action: "confirm" | "override" | "regenerate";
  /** New text, for `override`. */
  text?: string;
}

/** One Contract Node as read from `.topology/contracts/*.contract.toml`. */
export interface ContractDoc {
  id: string;
  source: string;
  title: string;
  /** Ids of Intent Nodes (ADR, PRD, ticket) this contract comes from: why it exists. */
  intent: string[];
  /** Summarized purposes: `"(file)"` for the file, function names for functions. */
  summaries?: Record<string, Summary>;
  side_effects_declared: string[];
  /** Accepted export lines (`exportLine` in src/drift.ts). */
  exports_declared: string[];
  invariants: string[];
  derived: ContractDerived;
  /** Path of the contract file relative to the repo root. */
  contract_file: string;
}

export interface GraphEdge {
  kind: "imports" | "calls";
  from: string;
  to: string;
  type_only: boolean;
}

/** Response of `GET /api/graph`. */
export interface GraphPayload {
  root: string;
  name: string;
  contracts: ContractDoc[];
  edges: GraphEdge[];
  /** Drift between authored and derived fields. */
  drift: Drift;
  /** Sources of contract files whose source file no longer exists. Not in `contracts`. */
  stale: string[];
  summaries: SummaryState;
}

/** Body of `POST /api/diffs/accept` and `POST /api/diffs/revert`. */
export interface DiffAction {
  ids: string[];
}

/** Server-sent event on `GET /api/events`. */
export type ServerEvent =
  | { type: "extracting" }
  | { type: "updated"; at: string; ms: number; changed: string[] }
  | { type: "error"; message: string }
  | { type: "summaries"; pending: number; worker: SummaryState["worker"] };

/** Response of `GET /api/raw?id=<contract id>&kind=contract|source`. */
export interface RawPayload {
  path: string;
  text: string;
}

</source>
```

## 28. `file:src/server/server.ts`

Tags: file

```text
Write the purpose of the file `src/server/server.ts`: what it provides to the rest of the codebase.

<exports>
- function readGraph
- function actOnDiffs
- function createServer
- function listen
- type WorkerStatus
- interface ServerOptions
</exports>

<functions>
- readGraph(root: string, worker?: WorkerStatus): GraphPayload (exported)
- readSummaries(root: string, contracts: ContractDoc[], worker: WorkerStatus): SummaryState
- readDrift(root: string, contracts: ContractDoc[]): import("/Users/akaisenghor/Projects/patchbay/src/drift").Drift
- actOnDiffs(root: string, action: "accept" | "revert", ids: string[]): string[] (exported)
- createServer(opts: ServerOptions): http.Server (exported)
- listen(server: http.Server, port: number, host?: string): Promise<number> (exported)
</functions>

<side_effects>
fs_read, fs_write, clock
</side_effects>

<source>
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { parse as parseToml } from "smol-toml";
import { computeDrift, contractDrift } from "../drift.ts";
import { applySummaryAction, pendingTargets, readModuleSummaries, staleOverrides, summaryTargets } from "../summaries.ts";
import { readReverted, writeReverted } from "../topology/streams.ts";
import { acceptDiffs, TOPOLOGY_DIR } from "../topology/write.ts";
import type { ContractDoc, DiffAction, GraphEdge, GraphPayload, RawPayload, SummaryAction, SummaryState } from "./api.ts";
import type { EventHub } from "./events.ts";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
};

/** State of the summary worker in the serving process. Without a worker it is `off`. */
export type WorkerStatus = Pick<SummaryState, "worker" | "error">;

export function readGraph(root: string, worker: WorkerStatus = { worker: "off" }): GraphPayload {
  const dir = path.join(root, TOPOLOGY_DIR);
  const contractsDir = path.join(dir, "contracts");
  const contracts: ContractDoc[] = [];
  const stale: string[] = [];
  for (const name of fs.readdirSync(contractsDir).sort()) {
    if (!name.endsWith(".contract.toml")) continue;
    const doc = parseToml(fs.readFileSync(path.join(contractsDir, name), "utf8")) as unknown as ContractDoc;
    if (!fs.existsSync(path.join(root, doc.source))) {
      stale.push(doc.source);
      continue;
    }
    contracts.push({
      ...doc,
      side_effects_declared: doc.side_effects_declared ?? [],
      exports_declared: doc.exports_declared ?? [],
      contract_file: `${TOPOLOGY_DIR}/contracts/${name}`,
    });
  }
  const graph = JSON.parse(fs.readFileSync(path.join(dir, "graph.json"), "utf8")) as { edges: GraphEdge[] };
  return {
    root,
    name: path.basename(root),
    contracts,
    edges: graph.edges,
    drift: readDrift(root, contracts),
    stale,
    summaries: readSummaries(root, contracts, worker),
  };
}

/** The summary queue is recomputed from basis hashes on every read; it is not stored. */
function readSummaries(root: string, contracts: ContractDoc[], worker: WorkerStatus): SummaryState {
  const targets = summaryTargets(root, contracts);
  return {
    modules: readModuleSummaries(root),
    pending: pendingTargets(targets).map((t) => t.id),
    stale: staleOverrides(targets),
    ...worker,
  };
}

/** Drift for `contracts`. Forgets reverted ids whose drift is gone, so a recurrence is staged again. */
function readDrift(root: string, contracts: ContractDoc[]) {
  const reverted = readReverted(root);
  const current = new Set(contracts.flatMap((c) => contractDrift(c).map((d) => d.id)));
  const kept = new Set([...reverted].filter((id) => current.has(id)));
  if (kept.size !== reverted.size) writeReverted(root, kept);
  return computeDrift(contracts, kept);
}

/** Accept or revert staged diffs by id. Unknown ids are ignored. Returns contract ids touched. */
export function actOnDiffs(root: string, action: "accept" | "revert", ids: string[]): string[] {
  const wanted = new Set(ids);
  const { drift } = readGraph(root);
  // A reverted diff that breaks the contract can still be accepted later.
  const diffs = [...drift.staged, ...drift.broken].filter((d) => wanted.has(d.id));
  if (action === "accept") {
    const written = acceptDiffs(root, diffs);
    const reverted = readReverted(root);
    diffs.forEach((d) => reverted.delete(d.id));
    writeReverted(root, reverted);
    return written;
  }
  const reverted = readReverted(root);
  diffs.forEach((d) => reverted.add(d.id));
  writeReverted(root, reverted);
  return [...new Set(diffs.map((d) => d.node))].sort();
}

export interface ServerOptions {
  root: string;
  /** Directory holding the built UI (`index.html` + assets). */
  uiDir: string;
  port: number;
  host?: string;
  /** Server-sent events for `/api/events`. Without it, the endpoint returns 404. */
  events?: EventHub;
  /** Current summary worker state, reported in `/api/graph`. */
  workerStatus?: () => WorkerStatus;
  /** Called after `POST /api/summaries` changes a purpose, so the worker can recompute its queue. */
  onSummaryChange?: () => void;
}

/**
 * HTTP server for one target directory.
 * `/api/raw` serves only files named by a Contract Node (its contract file or its source),
 * so the server never reads arbitrary paths. The only writes are `POST /api/diffs/accept`
 * (authored fields in contract files), `POST /api/diffs/revert` (`.streams/reverted.json`)
 * and `POST /api/summaries` (`[summaries]` in contract files, `.topology/modules/`).
 */
export function createServer(opts: ServerOptions): http.Server {
  const root = path.resolve(opts.root);
  const uiDir = path.resolve(opts.uiDir);

  const send = (res: http.ServerResponse, status: number, body: string | Buffer, type: string) => {
    res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
    res.end(body);
  };
  const json = (res: http.ServerResponse, status: number, value: unknown) =>
    send(res, status, JSON.stringify(value), MIME[".json"]);
  /**
   * Every write endpoint is JSON-only and same-origin: a page on another site cannot send
   * this request without a CORS preflight, which this server never answers.
   */
  const postJson = (req: http.IncomingMessage, res: http.ServerResponse, handle: (body: unknown) => void) => {
    if (req.method !== "POST" || !req.headers["content-type"]?.startsWith("application/json")) {
      return json(res, 405, { error: "POST application/json only" });
    }
    const origin = req.headers.origin;
    if (origin && origin !== `http://${req.headers.host}`) return json(res, 403, { error: "cross-origin request" });
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        handle(JSON.parse(body));
      } catch (err) {
        json(res, 500, { error: err instanceof Error ? err.message : String(err) });
      }
    });
  };

  return http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      if (url.pathname === "/api/graph") return json(res, 200, readGraph(root, opts.workerStatus?.()));

      if (url.pathname === "/api/events" && opts.events) {
        opts.events.attach(res);
        return;
      }

      const diffAction = url.pathname.match(/^\/api\/diffs\/(accept|revert)$/)?.[1] as "accept" | "revert" | undefined;
      if (diffAction) {
        return postJson(req, res, (body) => {
          const { ids } = body as DiffAction;
          if (!Array.isArray(ids) || !ids.every((i) => typeof i === "string")) {
            return json(res, 400, { error: "expected { ids: string[] }" });
          }
          const touched = actOnDiffs(root, diffAction, ids);
          opts.events?.send({ type: "updated", at: new Date().toISOString(), ms: 0, changed: touched });
          json(res, 200, { touched });
        });
      }

      if (url.pathname === "/api/summaries") {
        return postJson(req, res, (body) => {
          const action = body as SummaryAction;
          if (typeof action.target !== "string" || !["confirm", "override", "regenerate"].includes(action.action)) {
            return json(res, 400, { error: "expected { target: string, action: confirm|override|regenerate, text? }" });
          }
          if (!applySummaryAction(root, readGraph(root).contracts, action)) {
            return json(res, 404, { error: "unknown target, no purpose to confirm, or empty override text" });
          }
          opts.onSummaryChange?.();
          opts.events?.send({ type: "updated", at: new Date().toISOString(), ms: 0, changed: [] });
          json(res, 200, { ok: true });
        });
      }

      if (url.pathname === "/api/raw") {
        const id = url.searchParams.get("id");
        const kind = url.searchParams.get("kind");
        const contract = readGraph(root).contracts.find((c) => c.id === id);
        if (!contract || (kind !== "contract" && kind !== "source")) {
          return json(res, 404, { error: "unknown contract id or kind" });
        }
        const rel = kind === "contract" ? contract.contract_file : contract.source;
        const abs = path.resolve(root, rel);
        if (!abs.startsWith(root + path.sep)) return json(res, 403, { error: "path outside root" });
        const payload: RawPayload = { path: rel, text: fs.readFileSync(abs, "utf8") };
        return json(res, 200, payload);
      }

      if (url.pathname.startsWith("/api/")) return json(res, 404, { error: "not found" });

      // Static UI. Unknown paths fall back to index.html.
      const requested = path.resolve(uiDir, "." + decodeURIComponent(url.pathname));
      const file =
        requested.startsWith(uiDir + path.sep) && fs.existsSync(requested) && fs.statSync(requested).isFile()
          ? requested
          : path.join(uiDir, "index.html");
      if (!fs.existsSync(file)) {
        return send(res, 500, "UI is not built. Run `npm run build:ui` in the patchbay repo.", "text/plain");
      }
      send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] ?? "application/octet-stream");
    } catch (err) {
      json(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  });
}

/** Listen on `port`, or the next free port up to `port + 20`. Resolves to the bound port. */
export function listen(server: http.Server, port: number, host = "127.0.0.1"): Promise<number> {
  return new Promise((resolve, reject) => {
    const attempt = (p: number) => {
      server.once("error", (err: NodeJS.ErrnoException) => {
        if (err.code === "EADDRINUSE" && p < port + 20) attempt(p + 1);
        else reject(err);
      });
      server.listen(p, host, () => resolve(p));
    };
    attempt(port);
  });
}

</source>
```

## 29. `file:ui/src/layout.ts`

Tags: file

```text
Write the purpose of the file `ui/src/layout.ts`: what it provides to the rest of the codebase.

<exports>
- function layoutLR
- function layoutNested
- function computeFrames
- function expandInPlace
- function collapseInPlace
- function resizeInPlace
- interface Box
- interface Pos
- type Size
- type Rect
- const FRAME_INSET
- interface LayoutLevel
</exports>

<functions>
- layoutLR(boxes: Box[], edges: { from: string; to: string; }[]): Map<string, Pos> (exported)
- normalised(boxes: Box[], edges: { from: string; to: string; }[]): { pos: Map<string, Pos>; size: Size; }
- layoutNested(level: LayoutLevel): Map<string, Pos> (exported)
- computeFrames(openFolders: string[], children: (folder: string) => { cards: string[]; folders: string[]; }, positions: Map<string, P… (exported)
- shiftAround(prev: Map<string, Pos>, sizeOf: (key: string) => Size, kept: string[], from: Rect, dx: number, dy: number): Map<string…
- expandInPlace(prev: Map<string, Pos>, sizeOf: (key: string) => Size, anchor: string, added: string[], internalEdges: { from: string;… (exported)
- collapseInPlace(prev: Map<string, Pos>, sizeOf: (key: string) => Size, frame: Rect, replacement: string, kept: string[]): Map<string, … (exported)
- resizeInPlace(prev: Map<string, Pos>, oldHeight: (key: string) => number, sizeOf: (key: string) => Size, columnOf: (key: string) => … (exported)
</functions>

<source>
import dagre from "@dagrejs/dagre";

export interface Box {
  key: string;
  width: number;
  height: number;
}

export interface Pos {
  x: number;
  y: number;
}

export type Size = { width: number; height: number };
export type Rect = Pos & Size;

/** Space between an open folder's frame and the cards inside it. `top` holds the frame header. */
export const FRAME_INSET = { left: 18, right: 18, top: 44, bottom: 18 };

/** Left-to-right dagre layout. Returns top-left positions keyed by node key. */
export function layoutLR(boxes: Box[], edges: { from: string; to: string }[]): Map<string, Pos> {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: "LR", nodesep: 28, ranksep: 110, marginx: 0, marginy: 0 });
  g.setDefaultEdgeLabel(() => ({}));
  const keys = new Set(boxes.map((b) => b.key));
  for (const b of boxes) g.setNode(b.key, { width: b.width, height: b.height });
  for (const e of edges) if (keys.has(e.from) && keys.has(e.to) && e.from !== e.to) g.setEdge(e.from, e.to);
  dagre.layout(g);
  const out = new Map<string, Pos>();
  for (const b of boxes) {
    const n = g.node(b.key);
    out.set(b.key, { x: n.x - b.width / 2, y: n.y - b.height / 2 });
  }
  return out;
}

/** Layout normalised so the top-left of its bounding box is (0, 0). */
function normalised(boxes: Box[], edges: { from: string; to: string }[]): { pos: Map<string, Pos>; size: Size } {
  if (boxes.length === 0) return { pos: new Map(), size: { width: 0, height: 0 } };
  const pos = layoutLR(boxes, edges);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of boxes) {
    const p = pos.get(b.key)!;
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x + b.width);
    maxY = Math.max(maxY, p.y + b.height);
  }
  for (const [k, p] of pos) pos.set(k, { x: p.x - minX, y: p.y - minY });
  return { pos, size: { width: maxX - minX, height: maxY - minY } };
}

/** One level of the folder tree, as the nested layout sees it. */
export interface LayoutLevel {
  /** Visible cards directly at this level (files and collapsed folders). */
  cards: Box[];
  /** Open subfolders at this level, each laid out as its own block. */
  blocks: { key: string; level: LayoutLevel }[];
  /** Edges between items of this level (cards and blocks), by item key. */
  edges: { from: string; to: string }[];
}

/**
 * Lay out each open folder as a block of its own, then place blocks as single items in
 * their parent's layout. Cards of one folder stay together inside its frame.
 */
export function layoutNested(level: LayoutLevel): Map<string, Pos> {
  const out = new Map<string, Pos>();
  const place = (lvl: LayoutLevel, ox: number, oy: number): Size => {
    const inner = new Map<string, { size: Size; lvl: LayoutLevel }>();
    for (const b of lvl.blocks) inner.set(b.key, { size: measure(b.level), lvl: b.level });
    const boxes: Box[] = [
      ...lvl.cards,
      ...[...inner].map(([key, v]) => ({
        key,
        width: v.size.width + FRAME_INSET.left + FRAME_INSET.right,
        height: v.size.height + FRAME_INSET.top + FRAME_INSET.bottom,
      })),
    ];
    const { pos, size } = normalised(boxes, lvl.edges);
    for (const c of lvl.cards) {
      const p = pos.get(c.key)!;
      out.set(c.key, { x: ox + p.x, y: oy + p.y });
    }
    for (const [key, v] of inner) {
      const p = pos.get(key)!;
      place(v.lvl, ox + p.x + FRAME_INSET.left, oy + p.y + FRAME_INSET.top);
    }
    return size;
  };
  const measureCache = new Map<LayoutLevel, Size>();
  const measure = (lvl: LayoutLevel): Size => {
    const cached = measureCache.get(lvl);
    if (cached) return cached;
    const boxes: Box[] = [
      ...lvl.cards,
      ...lvl.blocks.map((b) => {
        const s = measure(b.level);
        return { key: b.key, width: s.width + FRAME_INSET.left + FRAME_INSET.right, height: s.height + FRAME_INSET.top + FRAME_INSET.bottom };
      }),
    ];
    const size = normalised(boxes, lvl.edges).size;
    measureCache.set(lvl, size);
    return size;
  };
  place(level, 0, 0);
  return out;
}

/**
 * Frame rectangle of every open folder: the bounding box of its cards and its open
 * subfolders' frames, plus FRAME_INSET. `children` lists, per open folder key, the
 * keys of its visible cards and of its open subfolders.
 */
export function computeFrames(
  openFolders: string[],
  children: (folder: string) => { cards: string[]; folders: string[] },
  positions: Map<string, Pos>,
  sizeOf: (key: string) => Size,
): Map<string, Rect> {
  const out = new Map<string, Rect>();
  const frame = (folder: string): Rect | undefined => {
    if (out.has(folder)) return out.get(folder);
    const { cards, folders } = children(folder);
    const rects: Rect[] = [];
    for (const key of cards) {
      const p = positions.get(key);
      if (p) rects.push({ ...p, ...sizeOf(key) });
    }
    for (const f of folders) {
      const r = frame(f);
      if (r) rects.push(r);
    }
    if (rects.length === 0) return undefined;
    const x0 = Math.min(...rects.map((r) => r.x));
    const y0 = Math.min(...rects.map((r) => r.y));
    const x1 = Math.max(...rects.map((r) => r.x + r.width));
    const y1 = Math.max(...rects.map((r) => r.y + r.height));
    const rect = {
      x: x0 - FRAME_INSET.left,
      y: y0 - FRAME_INSET.top,
      width: x1 - x0 + FRAME_INSET.left + FRAME_INSET.right,
      height: y1 - y0 + FRAME_INSET.top + FRAME_INSET.bottom,
    };
    out.set(folder, rect);
    return rect;
  };
  for (const f of openFolders) frame(f);
  return out;
}

/** Move `kept` cards out of the way of a block that grows from `from` to `to` (same top-left). */
function shiftAround(
  prev: Map<string, Pos>,
  sizeOf: (key: string) => Size,
  kept: string[],
  from: Rect,
  dx: number,
  dy: number,
): Map<string, Pos> {
  const out = new Map<string, Pos>();
  for (const key of kept) {
    const p = prev.get(key);
    if (!p) continue;
    const s = sizeOf(key);
    const right = p.x >= from.x + from.width;
    const sameColumn = p.x < from.x + from.width && p.x + s.width > from.x;
    const below = p.y >= from.y + from.height;
    if (right) out.set(key, { x: p.x + dx, y: p.y });
    else if (sameColumn && below) out.set(key, { x: p.x, y: p.y + dy });
    else out.set(key, p);
  }
  return out;
}

/**
 * Replace the card `anchor` with the cards `added`, laid out as a block inside a frame
 * whose top-left is the anchor's top-left. Cards right of the anchor shift right by the
 * frame's extra width; cards below it in its column shift down by the extra height.
 */
export function expandInPlace(
  prev: Map<string, Pos>,
  sizeOf: (key: string) => Size,
  anchor: string,
  added: string[],
  internalEdges: { from: string; to: string }[],
  kept: string[],
): Map<string, Pos> {
  const a = { ...prev.get(anchor)!, ...sizeOf(anchor) };
  const { pos, size } = normalised(
    added.map((key) => ({ key, ...sizeOf(key) })),
    internalEdges,
  );
  const frameW = size.width + FRAME_INSET.left + FRAME_INSET.right;
  const frameH = size.height + FRAME_INSET.top + FRAME_INSET.bottom;
  const out = shiftAround(prev, sizeOf, kept, a, Math.max(0, frameW - a.width), Math.max(0, frameH - a.height));
  for (const key of added) {
    const p = pos.get(key)!;
    out.set(key, { x: a.x + FRAME_INSET.left + p.x, y: a.y + FRAME_INSET.top + p.y });
  }
  return out;
}

/**
 * Replace a folder's frame `frame` (and everything in it) with one card `replacement` at
 * the frame's top-left. The inverse of `expandInPlace`, so expanding and then collapsing
 * a folder restores every card's position.
 */
export function collapseInPlace(
  prev: Map<string, Pos>,
  sizeOf: (key: string) => Size,
  frame: Rect,
  replacement: string,
  kept: string[],
): Map<string, Pos> {
  const r = sizeOf(replacement);
  // Shift relative to where the card will sit, so `right`/`below` match expandInPlace.
  const card = { x: frame.x, y: frame.y, width: r.width, height: r.height };
  const dx = Math.max(0, frame.width - r.width);
  const dy = Math.max(0, frame.height - r.height);
  // Cards right of the frame were shifted by dx; test them against the frame's extent.
  const out = new Map<string, Pos>();
  for (const key of kept) {
    const p = prev.get(key);
    if (!p) continue;
    const s = sizeOf(key);
    const right = p.x >= frame.x + frame.width;
    const sameColumn = p.x < card.x + card.width && p.x + s.width > card.x;
    const below = p.y >= frame.y + frame.height;
    if (right) out.set(key, { x: p.x - dx, y: p.y });
    else if (sameColumn && below) out.set(key, { x: p.x, y: p.y - dy });
    else out.set(key, p);
  }
  out.set(replacement, { x: frame.x, y: frame.y });
  return out;
}

/**
 * Keep cards in place when card heights change (a live update added diff lines or
 * functions). For each card whose height changed by `dy`, every other card that starts
 * at or below the card's old bottom and overlaps `columnOf(card)` horizontally moves by
 * `dy`. `columnOf` is the x-range to clear: the card itself, or the outermost open
 * folder frame around it, so content below a growing frame moves too.
 */
export function resizeInPlace(
  prev: Map<string, Pos>,
  oldHeight: (key: string) => number,
  sizeOf: (key: string) => Size,
  columnOf: (key: string) => { x: number; width: number },
): Map<string, Pos> {
  const out = new Map(prev);
  const changed = [...prev.keys()]
    .filter((k) => sizeOf(k).height !== oldHeight(k))
    .sort((a, b) => prev.get(a)!.y - prev.get(b)!.y);
  for (const key of changed) {
    const p = out.get(key)!;
    const dy = sizeOf(key).height - oldHeight(key);
    const oldBottom = p.y + oldHeight(key);
    const col = columnOf(key);
    for (const [other, q] of out) {
      if (other === key) continue;
      const w = sizeOf(other).width;
      const overlaps = q.x < col.x + col.width && q.x + w > col.x;
      if (overlaps && q.y >= oldBottom - 0.5) out.set(other, { x: q.x, y: q.y + dy });
    }
  }
  return out;
}

</source>
```

## 30. `file:ui/src/StagedPanel.tsx`

Tags: file

```text
Write the purpose of the file `ui/src/StagedPanel.tsx`: what it provides to the rest of the codebase.

<exports>
- function StagedPanel
- interface StagedPanelProps
</exports>

<functions>
- shortName(step: string): string
- Line({ d, broken, props }: { d: StagedDiff; broken: boolean; props: StagedPanelProps; }): import("/Users/akaisenghor/Projec…
- causeGroups(staged: StagedDiff[]): Group[]
- StagedPanel(props: StagedPanelProps): import("/Users/akaisenghor/Projects/patchbay/node_modules/@types/react/index").JSX.Element (exported)
</functions>

<source>
import type { Drift, StagedDiff } from "../../src/drift.ts";
import type { ContractDoc } from "../../src/server/api.ts";

export interface StagedPanelProps {
  drift: Drift;
  contracts: Map<string, ContractDoc>;
  accept(ids: string[]): void;
  revert(ids: string[]): void;
  /** Expand the folders down to a contract's card, select it and frame it. */
  reveal(contractId: string): void;
  onClose(): void;
}

const FIELD_LABEL: Record<StagedDiff["field"], string> = {
  side_effects_declared: "effect",
  exports_declared: "export",
};

/** `a/b.ts#fn` -> `fn`; call sites (`Date.now() at a/b.ts:13`) stay as they are. */
const shortName = (step: string) => (step.includes("#") ? step.slice(step.lastIndexOf("#") + 1) : step);

function Line({ d, broken, props }: { d: StagedDiff; broken: boolean; props: StagedPanelProps }) {
  return (
    <>
      <div className={`diff-line is-${d.op}${broken ? " is-broken" : ""}`} title={d.cause ? d.cause.path.join(" → ") : undefined}>
        <span className="diff-sign">{broken ? "✕" : d.op === "add" ? "+" : "−"}</span>
        <span className="diff-field">{FIELD_LABEL[d.field]}</span>
        <span className="diff-value">{d.value}</span>
        <button className="diff-btn" onClick={() => props.accept([d.id])} title="Accept: write this change into the contract">
          ✓
        </button>
        {!broken && (
          <button className="diff-btn" onClick={() => props.revert([d.id])} title="Revert: keep the contract as it is">
            ↺
          </button>
        )}
      </div>
      {d.cause && <div className="diff-cause">via {d.cause.path.map(shortName).join(" → ")}</div>}
    </>
  );
}

type Group = { key: string; op: StagedDiff["op"]; effect: string; site?: string; diffs: StagedDiff[] };

/**
 * Effect diffs that come from one change in the code: added effects that share a call
 * site, and removals of the same effect. Only groups of two or more are shown.
 */
function causeGroups(staged: StagedDiff[]): Group[] {
  const groups = new Map<string, Group>();
  for (const d of staged) {
    if (d.field !== "side_effects_declared") continue;
    if (d.op === "add" && !d.cause) continue;
    const key = d.op === "add" ? `+|${d.value}|${d.cause!.site}` : `-|${d.value}`;
    if (!groups.has(key)) groups.set(key, { key, op: d.op, effect: d.value, site: d.cause?.site, diffs: [] });
    groups.get(key)!.diffs.push(d);
  }
  return [...groups.values()].filter((g) => g.diffs.length > 1).sort((a, b) => b.diffs.length - a.diffs.length);
}

/** Every staged diff in the repo, grouped by Contract Node, including ones inside collapsed folders. */
export function StagedPanel(props: StagedPanelProps) {
  const nodes = [...new Set([...props.drift.staged, ...props.drift.broken].map((d) => d.node))].sort((a, b) =>
    (props.contracts.get(a)?.source ?? a).localeCompare(props.contracts.get(b)?.source ?? b),
  );
  return (
    <aside className="drawer" role="dialog" aria-label="Staged diffs">
      <div className="drawer-head">
        <strong>
          Staged diffs <span className="muted">· {props.drift.staged.length}</span>
          {props.drift.broken.length > 0 && <span className="diff-broken-label"> · {props.drift.broken.length} breaks contract</span>}
        </strong>
        <button className="ghost" onClick={props.onClose} title="Close (Esc)">
          ✕
        </button>
      </div>
      <div className="drawer-body contract staged-list">
        <p className="muted small">
          The extractor stages a diff when the code no longer matches a contract's <code>side_effects_declared</code> or{" "}
          <code>exports_declared</code>. Accept writes the change into the contract. Revert keeps the contract; if the code
          then breaks it, the line stays as ✕ until the code changes back or you accept it.
        </p>
        {nodes.length === 0 && <p className="muted">No drift: every contract matches its code.</p>}
        {causeGroups(props.drift.staged).map((g) => (
          <section key={g.key} className={`staged-group cause-group is-${g.op}`}>
            <div className="staged-group-head">
              {g.op === "add" ? (
                <span className="grow">
                  <span className="diff-sign is-add">+</span> <strong>{g.effect}</strong> in {g.diffs.length} files, caused by{" "}
                  <code title={g.site}>{g.site}</code>
                </span>
              ) : (
                <span className="grow">
                  <span className="diff-sign is-remove">−</span> <strong>{g.effect}</strong>: {g.diffs.length} files no longer
                  reach it
                </span>
              )}
              <button className="ghost" onClick={() => props.accept(g.diffs.map((d) => d.id))} title="Accept on every file in this group">
                Accept all {g.diffs.length}
              </button>
              <button className="ghost" onClick={() => props.revert(g.diffs.map((d) => d.id))} title="Revert on every file: the contracts stay as they are">
                Revert all
              </button>
            </div>
          </section>
        ))}
        {nodes.map((node) => {
          const staged = props.drift.staged.filter((d) => d.node === node);
          const broken = props.drift.broken.filter((d) => d.node === node);
          const source = props.contracts.get(node)?.source ?? node;
          return (
            <section key={node} className="staged-group">
              <div className="staged-group-head">
                <code className="grow" title={source}>
                  {source}
                </code>
                <button className="ghost" onClick={() => props.reveal(node)} title="Open the folders down to this card">
                  Show
                </button>
                {staged.length > 1 && (
                  <button className="ghost" onClick={() => props.accept(staged.map((d) => d.id))}>
                    Accept all
                  </button>
                )}
              </div>
              <div className="diffs">
                {staged.map((d) => (
                  <Line key={d.id} d={d} broken={false} props={props} />
                ))}
                {broken.map((d) => (
                  <Line key={d.id} d={d} broken props={props} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </aside>
  );
}

</source>
```

## 31. `file:ui/src/Drawer.tsx`

Tags: file

```text
Write the purpose of the file `ui/src/Drawer.tsx`: what it provides to the rest of the codebase.

<exports>
- function Drawer
- type DrawerTarget
- interface DrawerProps
</exports>

<functions>
- FnLink({ id, fns, open }: { id: string; fns: Map<string, FunctionRef>; open: DrawerProps["open"]; }): import("/Users/akaiseng…
- Fields({ fields }: { fields?: TypeField[]; }): import("/Users/akaisenghor/Projects/patchbay/node_modules/@types/react/index")…
- Param({ p }: { p: ParamInfo; }): import("/Users/akaisenghor/Projects/patchbay/node_modules/@types/react/index").JSX.Element
- FunctionView({ fnRef, props }: { fnRef: FunctionRef; props: DrawerProps; }): import("/Users/akaisenghor/Projects/patchbay/node_modu…
- SourceLink({ source, props }: { source: string; props: DrawerProps; }): import("/Users/akaisenghor/Projects/patchbay/node_modules…
- ModuleView({ path, props }: { path: string; props: DrawerProps; }): import("/Users/akaisenghor/Projects/patchbay/node_modules/@ty…
- RawView({ id, kind, line }: { id: string; kind: "contract" | "source"; line?: number; }): import("/Users/akaisenghor/Projects/…
- Drawer(props: DrawerProps): import("/Users/akaisenghor/Projects/patchbay/node_modules/@types/react/index").JSX.Element (exported)
- ClassOrValueView({ id, props }: { id: string; props: DrawerProps; }): import("/Users/akaisenghor/Projects/patchbay/node_modules/@types/…
</functions>

<side_effects>
net_out
</side_effects>

<source>
import { useEffect, useRef, useState } from "react";
import type { RawPayload } from "../../src/server/api.ts";
import type { FunctionContract, ParamInfo, TypeField } from "../../src/types.ts";
import { EffectChips } from "./effects.tsx";
import { functionStatus, splitId, type FunctionRef, type ModuleContract } from "../../src/modules.ts";

export type DrawerTarget =
  | { kind: "file"; id: string; source: string }
  | { kind: "function"; id: string }
  | { kind: "module"; path: string };

export interface DrawerProps {
  target: DrawerTarget;
  fns: Map<string, FunctionRef>;
  /** Module contract of a folder; `moduleOfFile` gives the folder a file is directly in. */
  moduleAt(path: string): ModuleContract;
  moduleOfFile(source: string): ModuleContract;
  contractIdOf(source: string): string | undefined;
  open(target: DrawerTarget): void;
  onClose(): void;
}

const STATUS_LABEL = {
  interface: "interface",
  exported: "exported, used only inside its folder",
  private: "not exported",
} as const;

/** `a/b/c.ts#fn` -> "fn" with "a/b/c.ts" as a secondary label. */
function FnLink({ id, fns, open }: { id: string; fns: Map<string, FunctionRef>; open: DrawerProps["open"] }) {
  const [file, name] = splitId(id);
  const known = fns.has(id);
  return (
    <span className="fn-link">
      {known ? (
        <button className="link" onClick={() => open({ kind: "function", id })}>
          {name}
        </button>
      ) : (
        <span>{name}</span>
      )}
      <span className="muted small"> {file}</span>
    </span>
  );
}

function Fields({ fields }: { fields?: TypeField[] }) {
  if (!fields || fields.length === 0) return null;
  return (
    <ul className="fields">
      {fields.map((f) => (
        <li key={f.name}>
          <code>
            {f.name}
            {f.optional ? "?" : ""}: {f.type}
          </code>
        </li>
      ))}
    </ul>
  );
}

function Param({ p }: { p: ParamInfo }) {
  return (
    <li>
      <code>
        {p.name}
        {p.optional ? "?" : ""}: {p.type}
      </code>
      <Fields fields={p.fields} />
    </li>
  );
}

function FunctionView({ fnRef, props }: { fnRef: FunctionRef; props: DrawerProps }) {
  const fn: FunctionContract = fnRef.fn;
  const status = functionStatus(props.moduleOfFile(fnRef.source), fnRef);
  const module = props.moduleOfFile(fnRef.source);
  const entry = module.interface.find((e) => e.id === fnRef.id);
  return (
    <div className="contract">
      <h2>
        {fn.name}
        <span className={`status status-${status}`}>{STATUS_LABEL[status]}</span>
      </h2>
      <div className="muted small">
        {fnRef.source}:{fn.line}
      </div>

      <section>
        <h3>Purpose</h3>
        <p className="muted">
          Unlinked. A purpose comes from an Intent Node (PRD, ticket or ADR) that states it or that this function was
          built for. This repo has no Intent Nodes yet.
        </p>
      </section>

      <section>
        <h3>Inputs</h3>
        {fn.params.length === 0 ? <p className="muted">none</p> : <ul className="params">{fn.params.map((p) => <Param key={p.name} p={p} />)}</ul>}
      </section>

      <section>
        <h3>Output</h3>
        <code>{fn.returns || "unknown"}</code>
        <Fields fields={fn.return_fields} />
      </section>

      <section>
        <h3>Side effects</h3>
        {fn.side_effects.length === 0 ? (
          <p className="muted">none found</p>
        ) : (
          <ul className="effect-paths">
            {fn.effect_paths.map((p) => (
              <li key={p.effect}>
                <EffectChips effects={[p.effect]} />
                <ol className="path">
                  {p.path.slice(0, -1).map((step, i) => (
                    <li key={i}>
                      <FnLink id={step} fns={props.fns} open={props.open} />
                    </li>
                  ))}
                  <li className="site">
                    <code>{p.path[p.path.length - 1]}</code>
                  </li>
                </ol>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h3>Called by ({fn.called_by.length})</h3>
        {fn.called_by.length === 0 ? (
          <p className="muted">{fn.exported ? "No project code calls it (it may be called from outside the repo)." : "Nothing."}</p>
        ) : (
          <ul className="links">
            {fn.called_by.map((id) => (
              <li key={id}>
                <FnLink id={id} fns={props.fns} open={props.open} />
              </li>
            ))}
          </ul>
        )}
        {entry && (
          <p className="muted small">
            Imported from outside {module.path || "/"} by: {entry.usedBy.join(", ")}
          </p>
        )}
      </section>

      <section>
        <h3>Calls ({fn.calls.length})</h3>
        {fn.calls.length === 0 ? (
          <p className="muted">No project functions.</p>
        ) : (
          <ul className="links">
            {fn.calls.map((id) => (
              <li key={id}>
                <FnLink id={id} fns={props.fns} open={props.open} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h3>Signature</h3>
        <code className="block">{fn.signature}</code>
      </section>
      <SourceLink source={fnRef.source} props={props} />
    </div>
  );
}

function SourceLink({ source, props }: { source: string; props: DrawerProps }) {
  const contractId = props.contractIdOf(source);
  if (!contractId) return null;
  return (
    <button className="ghost" onClick={() => props.open({ kind: "file", id: contractId, source })}>
      View source and contract TOML
    </button>
  );
}

function ModuleView({ path, props }: { path: string; props: DrawerProps }) {
  const mod = props.moduleAt(path);
  const byFile = new Map<string, FunctionRef[]>();
  for (const ref of mod.internal) {
    if (!byFile.has(ref.source)) byFile.set(ref.source, []);
    byFile.get(ref.source)!.push(ref);
  }
  return (
    <div className="contract">
      <h2>{path || "/"}/</h2>
      <div className="muted small">
        Module contract · {mod.interface.length} in the interface · {mod.internal.length} internal functions ·{" "}
        {mod.files} files
      </div>
      <section>
        <h3>Interface</h3>
        <p className="muted small">What source files outside this folder import from it.</p>
        {mod.interface.length === 0 ? (
          mod.entryExports.length > 0 ? (
            <>
              <p className="muted">
                Nothing in the repo imports from this folder. Its index file exports these, which code outside the repo
                may call:
              </p>
              <ul className="iface">
                {mod.entryExports.map((r) => (
                  <li key={r.id}>
                    <div>
                      <button className="link" onClick={() => props.open({ kind: "function", id: r.id })}>
                        {r.fn.name}
                      </button>
                      <code className="small"> {r.fn.signature}</code>
                    </div>
                    <EffectChips effects={r.fn.side_effects} empty="no side effects" />
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="muted">Nothing outside this folder imports from it.</p>
          )
        ) : (
          <ul className="iface">
            {mod.interface.map((e) => (
              <li key={e.id}>
                <div>
                  {e.fn ? (
                    <button className="link" onClick={() => props.open({ kind: "function", id: e.id })}>
                      {e.name}
                    </button>
                  ) : (
                    <span>
                      {e.name} <span className="muted small">{e.kind}</span>
                    </span>
                  )}
                  {e.fn && <code className="small"> {e.fn.signature}</code>}
                </div>
                {e.fn && <EffectChips effects={e.fn.side_effects} empty="no side effects" />}
                <div className="muted small">
                  in {e.source} · used by {e.usedBy.length}: {e.usedBy.join(", ")}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h3>Internal ({mod.internal.length})</h3>
        <p className="muted small">Functions in this folder that nothing outside it imports.</p>
        {[...byFile].map(([file, refs]) => (
          <div key={file} className="internal-file">
            <div className="muted small">{file}</div>
            <ul className="links">
              {refs.map((r) => (
                <li key={r.id}>
                  <button className="link" onClick={() => props.open({ kind: "function", id: r.id })}>
                    {r.fn.name}
                  </button>
                  <span className="muted small"> {r.fn.exported ? "exported" : "private"}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );
}

function RawView({ id, kind, line }: { id: string; kind: "contract" | "source"; line?: number }) {
  const [raw, setRaw] = useState<RawPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lineRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    setRaw(null);
    setError(null);
    fetch(`/api/raw?id=${encodeURIComponent(id)}&kind=${kind}`)
      .then((r) => (r.ok ? r.json() : r.json().then((b) => Promise.reject(new Error(b.error)))))
      .then(setRaw)
      .catch((e: Error) => setError(e.message));
  }, [id, kind]);
  useEffect(() => lineRef.current?.scrollIntoView({ block: "center" }), [raw]);
  if (error) return <div className="warn">{error}</div>;
  if (!raw) return <div className="muted">Loading…</div>;
  const lines = raw.text.replace(/\n$/, "").split("\n");
  return (
    <>
      <div className="drawer-path">{raw.path}</div>
      <pre className="code">
        {lines.map((text, i) => (
          <div key={i} ref={i + 1 === line ? lineRef : undefined} className={i + 1 === line ? "code-line is-target" : "code-line"}>
            <span className="ln">{i + 1}</span>
            <span>{text || " "}</span>
          </div>
        ))}
      </pre>
    </>
  );
}

/** Slide-over: a function contract, a module contract, or a file's contract TOML and source. */
export function Drawer(props: DrawerProps) {
  const { target } = props;
  const [tab, setTab] = useState<"contract" | "toml" | "source">("contract");
  useEffect(() => setTab(target.kind === "file" ? "toml" : "contract"), [target]);

  const fnRef = target.kind === "function" ? props.fns.get(target.id) : undefined;
  const source = target.kind === "file" ? target.source : target.kind === "function" ? splitId(target.id)[0] : undefined;
  const contractId = source ? props.contractIdOf(source) : undefined;

  const tabs: { key: typeof tab; label: string }[] =
    target.kind === "module"
      ? [{ key: "contract", label: "Module contract" }]
      : target.kind === "function"
        ? [
            { key: "contract", label: "Function contract" },
            { key: "source", label: "Source" },
            { key: "toml", label: "TOML" },
          ]
        : [
            { key: "toml", label: "Contract (.toml)" },
            { key: "source", label: "Source" },
          ];

  return (
    <aside className="drawer" role="dialog" aria-label="Contract details">
      <div className="drawer-head">
        <div className="drawer-tabs">
          {tabs.map((t) => (
            <button key={t.key} className={tab === t.key ? "tab is-active" : "tab"} onClick={() => setTab(t.key)}>
              {t.label}
            </button>
          ))}
        </div>
        <button className="ghost" onClick={props.onClose} title="Close (Esc)">
          ✕
        </button>
      </div>
      <div className="drawer-body">
        {tab === "contract" && target.kind === "module" && <ModuleView path={target.path} props={props} />}
        {tab === "contract" && target.kind === "function" &&
          (fnRef ? (
            <FunctionView fnRef={fnRef} props={props} />
          ) : (
            <ClassOrValueView id={target.id} props={props} />
          ))}
        {tab !== "contract" && contractId && (
          <RawView id={contractId} kind={tab === "toml" ? "contract" : "source"} line={tab === "source" ? fnRef?.fn.line : undefined} />
        )}
      </div>
    </aside>
  );
}

/** Interface entries that are not functions: a class (with its methods) or a type/value. */
function ClassOrValueView({ id, props }: { id: string; props: DrawerProps }) {
  const [file, name] = splitId(id);
  const methods = [...props.fns.values()].filter((r) => r.source === file && r.fn.name.startsWith(name + "."));
  return (
    <div className="contract">
      <h2>{name}</h2>
      <div className="muted small">{file}</div>
      {methods.length > 0 ? (
        <section>
          <h3>Methods</h3>
          <ul className="links">
            {methods.map((m) => (
              <li key={m.id}>
                <button className="link" onClick={() => props.open({ kind: "function", id: m.id })}>
                  {m.fn.name}
                </button>
                <code className="small"> {m.fn.signature}</code>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="muted">A type or value, not a function.</p>
      )}
    </div>
  );
}

</source>
```

## 32. `file:ui/src/App.tsx`

Tags: file

```text
Write the purpose of the file `ui/src/App.tsx`: what it provides to the rest of the codebase.

<exports>
- function App
</exports>

<functions>
- WatchBadge({ status }: { status: WatchStatus; }): import("/Users/akaisenghor/Projects/patchbay/node_modules/@types/react/index").…
- collapseSet(tree: Tree, expanded: Set<string>, path: string): Set<string>
- App(): import("/Users/akaisenghor/Projects/patchbay/node_modules/@types/react/index").JSX.Element (exported)
- framesOf(tree: Tree, expanded: Set<string>, positions: Map<string, Pos>, sizeOf: (key: string) => Size): Map<string, Rect>
- ancestorsOf(tree: Tree, key: string): string[]
- ContractCanvas({ graph, act }: { graph: GraphPayload; act: (action: "accept" | "revert", ids: string[]) => void; }): import("/Users/a…
</functions>

<side_effects>
net_out
</side_effects>

<source>
import {
  applyNodeChanges,
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  Panel,
  ReactFlow,
  useReactFlow,
  type Edge,
  type NodeChange,
} from "@xyflow/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Drift } from "../../src/drift.ts";
import type { GraphPayload, ServerEvent } from "../../src/server/api.ts";
import { CanvasContext, type CanvasCtx } from "./canvas-context.ts";
import {
  CARD_WIDTH,
  DirCard,
  dirCardModel,
  FileCard,
  fileCardModel,
  FrameCard,
  type CardDrift,
  type DirCardModel,
  type DirNode,
  type FileCardModel,
  type FileNode,
  type FrameNode,
} from "./cards.tsx";
import { Drawer, type DrawerTarget } from "./Drawer.tsx";
import { EFFECT_LEGEND } from "./effects.tsx";
import { StagedPanel } from "./StagedPanel.tsx";
import {
  buildTree,
  callEdges,
  dirStats,
  filesUnder,
  functionIndex,
  moduleContract,
  ROOT,
  type ModuleContract,
  type Tree,
} from "../../src/modules.ts";
import { aggregateEdges, defaultExpanded, dirKey, fileKey, oneHop, visibleNodes } from "./graph.ts";
import {
  collapseInPlace,
  computeFrames,
  expandInPlace,
  layoutNested,
  resizeInPlace,
  type LayoutLevel,
  type Pos,
  type Rect,
  type Size,
} from "./layout.ts";

type Layer = "intent" | "contract" | "data";
type CanvasNode = FileNode | DirNode | FrameNode;
const nodeTypes = { file: FileCard, dir: DirCard, frame: FrameCard };
const CARD_Z = 1000;

/** What the watcher last reported over `/api/events`. */
type WatchStatus =
  | { state: "connecting" }
  | { state: "extracting" }
  | { state: "idle"; at?: string; ms?: number }
  | { state: "error"; message: string }
  | { state: "offline" };

function WatchBadge({ status }: { status: WatchStatus }) {
  switch (status.state) {
    case "extracting":
      return <span className="watch-status is-busy">extracting…</span>;
    case "error":
      return (
        <span className="watch-status is-error" title={status.message}>
          extraction failed
        </span>
      );
    case "offline":
      return <span className="watch-status is-error">not watching (server stopped)</span>;
    case "idle":
      return (
        <span className="watch-status muted" title="The server re-extracts on every source change">
          watching{status.at ? ` · updated ${new Date(status.at).toLocaleTimeString()}` : ""}
          {status.ms ? ` (${status.ms} ms)` : ""}
        </span>
      );
    default:
      return <span className="watch-status muted">connecting…</span>;
  }
}

/** Remove a directory and everything below it from the expanded set. */
function collapseSet(tree: Tree, expanded: Set<string>, path: string): Set<string> {
  const next = new Set(expanded);
  const drop = (p: string) => {
    next.delete(p);
    tree.dirs.get(p)!.childDirs.forEach(drop);
  };
  if (path !== ROOT) drop(path);
  return next;
}

export function App() {
  const [graph, setGraph] = useState<GraphPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [layer, setLayer] = useState<Layer>("contract");
  const [status, setStatus] = useState<WatchStatus>({ state: "connecting" });
  const lastText = useRef("");

  const load = useCallback(() => {
    fetch("/api/graph")
      .then((r) => (r.ok ? r.text() : r.json().then((b) => Promise.reject(new Error(b.error)))))
      .then((text: string) => {
        // Unchanged data keeps the same graph object, so nothing re-renders.
        if (text === lastText.current) return;
        lastText.current = text;
        setGraph(JSON.parse(text) as GraphPayload);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  // The server re-extracts on every source change and announces it here.
  useEffect(() => {
    const es = new EventSource("/api/events");
    es.onopen = () => setStatus((s) => (s.state === "connecting" || s.state === "offline" ? { state: "idle" } : s));
    es.onmessage = (m) => {
      const ev = JSON.parse(m.data) as ServerEvent;
      if (ev.type === "extracting") setStatus({ state: "extracting" });
      else if (ev.type === "error") setStatus({ state: "error", message: ev.message });
      else if (ev.type === "updated") {
        setStatus({ state: "idle", at: ev.at, ms: ev.ms || undefined });
        load();
      } else if (ev.type === "summaries") load();
    };
    es.onerror = () => setStatus({ state: "offline" });
    return () => es.close();
  }, [load]);

  const act = useCallback(
    (action: "accept" | "revert", ids: string[]) => {
      fetch(`/api/diffs/${action}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids }),
      })
        .then((r) => (r.ok ? undefined : r.json().then((b) => Promise.reject(new Error(b.error)))))
        .then(load)
        .catch((e: Error) => setError(e.message));
    },
    [load],
  );

  if (error) return <div className="empty">Could not load /api/graph: {error}</div>;
  if (!graph) return <div className="empty">Loading…</div>;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">◇</span> patchbay <span className="muted">/ {graph.name}</span>
        </div>
        <nav className="tabs">
          {(["intent", "contract", "data"] as Layer[]).map((l) => (
            <button key={l} className={layer === l ? "tab is-active" : "tab"} onClick={() => setLayer(l)}>
              {l[0].toUpperCase() + l.slice(1)}
              <span className="count">{l === "contract" ? graph.contracts.length : 0}</span>
            </button>
          ))}
        </nav>
        <div className="topbar-right">
          <WatchBadge status={status} />
          <span className="muted">
            {graph.contracts.reduce((n, c) => n + c.derived.functions.length, 0)} functions ·{" "}
            {new Set(graph.contracts.flatMap((c) => c.derived.tests)).size} tests
          </span>
          {graph.stale.length > 0 && (
            <span className="warn" title={`Contract files whose source was deleted:\n${graph.stale.join("\n")}`}>
              {graph.stale.length} stale
            </span>
          )}
          <button className="ghost" onClick={load} title="Re-read .topology/ from disk">
            Reload
          </button>
        </div>
      </header>
      {/* Kept mounted while hidden so expanded folders and the camera survive tab switches. */}
      <div className="layer" hidden={layer !== "contract"}>
        <ContractCanvas graph={graph} act={act} />
      </div>
      {layer !== "contract" && (
        <div className="empty">
          No {layer === "intent" ? "Intent Nodes (PRDs, tickets, ADRs, invariants)" : "Data Nodes"} yet.
          <span className="muted">This tab is filled in build step {layer === "intent" ? 4 : 7}.</span>
        </div>
      )}
    </div>
  );
}

/** Which folders are open, and where every visible card is. Changed together. */
interface View {
  /** The tree the positions were computed for. A new tree (live update) is reconciled. */
  tree: Tree;
  expanded: Set<string>;
  positions: Map<string, Pos>;
  /** Card heights when the positions were computed, to move cards when heights change. */
  heights: Map<string, number>;
}

/** Frames of the open folders of `tree`, from card positions. */
function framesOf(tree: Tree, expanded: Set<string>, positions: Map<string, Pos>, sizeOf: (key: string) => Size) {
  const open = [...expanded].filter((p) => p !== ROOT && tree.dirs.has(p));
  const children = (path: string) => {
    const dir = tree.dirs.get(path)!;
    return {
      cards: [...dir.files.map(fileKey), ...dir.childDirs.filter((c) => !expanded.has(c)).map(dirKey)],
      folders: dir.childDirs.filter((c) => expanded.has(c)),
    };
  };
  return computeFrames(open, children, positions, sizeOf);
}

/** Open folders from the outermost down to the one holding the card `key`. */
function ancestorsOf(tree: Tree, key: string): string[] {
  let p: string | null | undefined = key.startsWith("f:") ? tree.fileDir.get(key.slice(2)) : tree.dirs.get(key.slice(2))?.parent;
  const out: string[] = [];
  while (p !== undefined && p !== null && p !== ROOT) {
    out.unshift(p);
    p = tree.dirs.get(p)?.parent;
  }
  return out;
}

function ContractCanvas({ graph, act }: { graph: GraphPayload; act: (action: "accept" | "revert", ids: string[]) => void }) {
  const tree = useMemo(() => buildTree(graph.contracts), [graph]);
  const flow = useReactFlow();

  // Staged and broken diffs per contract id, and counts per folder.
  const driftByNode = useMemo(() => {
    const m = new Map<string, CardDrift>();
    const add = (d: Drift["staged"][number], kind: keyof CardDrift) => {
      if (!m.has(d.node)) m.set(d.node, { staged: [], broken: [] });
      m.get(d.node)![kind].push(d);
    };
    graph.drift.staged.forEach((d) => add(d, "staged"));
    graph.drift.broken.forEach((d) => add(d, "broken"));
    return m;
  }, [graph]);

  // Contracts: every function, every folder's module contract, and every card's content.
  const fns = useMemo(() => functionIndex(tree), [tree]);
  // Edges are function calls between files, not imports.
  const calls = useMemo(() => callEdges(tree), [tree]);
  const modules = useMemo(() => {
    const m = new Map<string, ModuleContract>();
    for (const path of tree.dirs.keys()) m.set(path, moduleContract(tree, fns, path));
    return m;
  }, [tree, fns]);
  const fileModels = useMemo(() => {
    const m = new Map<string, FileCardModel>();
    for (const c of tree.contracts.values()) {
      const dirPath = tree.fileDir.get(c.id)!;
      m.set(
        c.id,
        fileCardModel(
          c,
          dirPath === ROOT ? "/" : dirPath,
          tree.dirs.get(dirPath)!.label,
          dirPath === ROOT ? null : dirPath,
          fns,
          modules.get(dirPath)!,
          driftByNode.get(c.id),
        ),
      );
    }
    return m;
  }, [tree, fns, modules, driftByNode]);
  const dirModels = useMemo(() => {
    const m = new Map<string, DirCardModel>();
    for (const dir of tree.dirs.values()) {
      if (dir.path === ROOT) continue;
      const count = { staged: 0, broken: 0, files: 0 };
      for (const id of filesUnder(tree, dir.path)) {
        const d = driftByNode.get(id);
        if (!d) continue;
        count.staged += d.staged.length;
        count.broken += d.broken.length;
        count.files++;
      }
      m.set(
        dir.path,
        dirCardModel(dir.label, dir.path, dir.parent === ROOT ? null : dir.parent, dirStats(tree, dir.path), modules.get(dir.path)!, count),
      );
    }
    return m;
  }, [tree, modules, driftByNode]);

  const sizeOf = useCallback(
    (key: string): Size => ({
      width: CARD_WIDTH,
      height: key.startsWith("f:") ? fileModels.get(key.slice(2))!.height : dirModels.get(key.slice(2))!.height,
    }),
    [fileModels, dirModels],
  );

  const makeView = useCallback(
    (expanded: Set<string>, positions: Map<string, Pos>): View => ({
      tree,
      expanded,
      positions,
      heights: new Map([...positions.keys()].map((k) => [k, sizeOf(k).height])),
    }),
    [tree, sizeOf],
  );

  /** Every open folder is laid out as its own block, so its cards stay inside its frame. */
  const fullLayout = useCallback(
    (expanded: Set<string>): View => {
      const level = (path: string): LayoutLevel => {
        const dir = tree.dirs.get(path)!;
        const itemOf = (contractId: string): string | undefined => {
          let p = tree.fileDir.get(contractId)!;
          if (p === path) return fileKey(contractId);
          while (p !== ROOT) {
            const d = tree.dirs.get(p)!;
            if (d.parent === path) return dirKey(p);
            p = d.parent!;
          }
          return undefined;
        };
        const edges = new Map<string, { from: string; to: string }>();
        for (const e of calls) {
          const from = itemOf(e.from);
          const to = itemOf(e.to);
          if (from && to && from !== to) edges.set(`${from}->${to}`, { from, to });
        }
        return {
          cards: [
            ...dir.files.map((id) => ({ key: fileKey(id), ...sizeOf(fileKey(id)) })),
            ...dir.childDirs.filter((c) => !expanded.has(c)).map((c) => ({ key: dirKey(c), ...sizeOf(dirKey(c)) })),
          ],
          blocks: dir.childDirs.filter((c) => expanded.has(c)).map((c) => ({ key: dirKey(c), level: level(c) })),
          edges: [...edges.values()],
        };
      };
      return makeView(expanded, layoutNested(level(ROOT)));
    },
    [tree, calls, sizeOf, makeView],
  );

  const [rawView, setView] = useState<View>(() => fullLayout(defaultExpanded(tree)));
  // New data from disk (the watcher, or Accept/Revert): keep open folders and card
  // positions. Cards whose height changed push the cards below them; a card that did
  // not exist before (new file or folder) triggers a full layout of the open folders.
  const view = useMemo((): View => {
    if (rawView.tree === tree) return rawView;
    const expanded = new Set([...rawView.expanded].filter((p) => p === ROOT || tree.dirs.has(p)));
    const keys = visibleNodes(tree, expanded).map((n) => n.key);
    if (!keys.every((k) => rawView.positions.has(k))) return fullLayout(expanded);
    const positions = new Map(keys.map((k) => [k, rawView.positions.get(k)!]));
    const oldSize = (k: string): Size => ({ width: CARD_WIDTH, height: rawView.heights.get(k) ?? sizeOf(k).height });
    const oldFrames = framesOf(rawView.tree, rawView.expanded, rawView.positions, oldSize);
    const columnOf = (k: string) => {
      const outer = ancestorsOf(rawView.tree, k).find((p) => oldFrames.has(p));
      return outer ? oldFrames.get(outer)! : { x: positions.get(k)!.x, width: CARD_WIDTH };
    };
    return makeView(expanded, resizeInPlace(positions, (k) => oldSize(k).height, sizeOf, columnOf));
  }, [rawView, tree, fullLayout, makeView, sizeOf]);
  useLayoutEffect(() => {
    if (view !== rawView) setView(view);
  }, [view, rawView]);
  const [hovered, setHovered] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [drawer, setDrawer] = useState<DrawerTarget | { kind: "staged" } | null>(null);
  /** Node keys to frame after the next layout; "all" frames every visible node. */
  const [focus, setFocus] = useState<string[] | "all" | null>("all");

  const visible = useMemo(() => visibleNodes(tree, view.expanded), [tree, view.expanded]);
  const edges = useMemo(() => aggregateEdges(tree, view.expanded, calls), [tree, view.expanded, calls]);

  // Frames around open folders, from card positions.
  const frames = useMemo(() => framesOf(tree, view.expanded, view.positions, sizeOf), [view, tree, sizeOf]);

  /** Open one folder in `v`, laying its contents out where its card was. */
  const expandStep = (v: View, path: string): { view: View; added: string[] } => {
    const expanded = new Set(v.expanded).add(path);
    const before = new Set(visibleNodes(tree, v.expanded).map((n) => n.key));
    const after = visibleNodes(tree, expanded).map((n) => n.key);
    const added = after.filter((k) => !before.has(k));
    const kept = after.filter((k) => before.has(k));
    if (v.positions.has(dirKey(path))) {
      const addedSet = new Set(added);
      const internal = aggregateEdges(tree, expanded, calls).filter((e) => addedSet.has(e.from) && addedSet.has(e.to));
      const positions = expandInPlace(v.positions, sizeOf, dirKey(path), added, internal, kept);
      if (after.every((k) => positions.has(k))) return { view: makeView(expanded, positions), added };
    }
    // Fall back to a full layout if any visible card ended up without a position.
    return { view: fullLayout(expanded), added };
  };

  /** Apply a new expanded set, keeping cards in place where possible. */
  const changeExpanded = (expanded: Set<string>, mode: "expand" | "collapse", path: string) => {
    let next: View;
    let focusKeys: string[];
    if (mode === "expand") {
      const step = expandStep(view, path);
      next = step.view;
      focusKeys = step.added;
    } else {
      const after = visibleNodes(tree, expanded).map((n) => n.key);
      const before = new Set(visible.map((n) => n.key));
      const kept = after.filter((k) => before.has(k));
      const positions = frames.has(path)
        ? collapseInPlace(view.positions, sizeOf, frames.get(path)!, dirKey(path), kept)
        : undefined;
      next = positions && after.every((k) => positions.has(k)) ? makeView(expanded, positions) : fullLayout(expanded);
      focusKeys = [dirKey(path)];
    }
    setHovered(null);
    setView(next);
    setFocus(focusKeys);
  };

  /** Open every folder down to a contract's card, then select and frame it. */
  const reveal = (contractId: string) => {
    const key = fileKey(contractId);
    let v = view;
    for (const p of ancestorsOf(tree, key)) if (!v.expanded.has(p)) v = expandStep(v, p).view;
    setHovered(null);
    setView(v);
    setSelected(new Set([key]));
    setFocus([key]);
  };

  const ctx: CanvasCtx = {
    spot: hovered && visible.some((n) => n.key === hovered) ? oneHop(edges, hovered) : null,
    selected,
    expand: (path) => {
      if (!view.expanded.has(path)) changeExpanded(new Set(view.expanded).add(path), "expand", path);
    },
    collapse: (path) => {
      if (path !== ROOT) changeExpanded(collapseSet(tree, view.expanded, path), "collapse", path);
    },
    neighbors: (key) => setSelected((prev) => new Set([...prev, ...oneHop(edges, key).nodes])),
    raw: (id, source) => setDrawer({ kind: "file", id, source }),
    openFunction: (id) => setDrawer({ kind: "function", id }),
    openModule: (path) => setDrawer({ kind: "module", path }),
    accept: (ids) => act("accept", ids),
    revert: (ids) => act("revert", ids),
    showStaged: () => setDrawer({ kind: "staged" }),
  };

  // Node objects depend only on layout and data, never on hover or selection.
  const computedNodes = useMemo<CanvasNode[]>(() => {
    const frameNodes: FrameNode[] = [...frames].map(([path, r]: [string, Rect]) => {
      const dir = tree.dirs.get(path)!;
      const mod = modules.get(path)!;
      return {
        id: `frame:${path}`,
        type: "frame",
        position: { x: r.x, y: r.y },
        width: r.width,
        height: r.height,
        style: { width: r.width, height: r.height },
        zIndex: dir.depth,
        selectable: false,
        draggable: false,
        data: {
          label: dir.label,
          path,
          parent: dir.parent,
          interfaceNames: mod.interface.map((e) => e.name),
          entryNames: mod.entryExports.map((r) => r.fn.name),
          internalCount: mod.internal.length - mod.entryExports.length,
          files: mod.files,
        },
      };
    });
    const cardNodes = visible.flatMap((n): (FileNode | DirNode)[] => {
      const position = view.positions.get(n.key);
      if (!position) return [];
      if (n.kind === "file") {
        return [{ id: n.key, type: "file", position, zIndex: CARD_Z, data: fileModels.get(n.id)! }];
      }
      return [{ id: n.key, type: "dir", position, zIndex: CARD_Z, data: dirModels.get(n.path)! }];
    });
    return [...frameNodes, ...cardNodes];
  }, [frames, visible, view.positions, tree, modules, fileModels, dirModels]);

  // React Flow stores each node's measured size on the node object through onNodesChange.
  // Carry measurements over to the recomputed nodes so existing cards are not re-hidden.
  const [nodes, setNodes] = useState<CanvasNode[]>(computedNodes);
  useLayoutEffect(() => {
    setNodes((prev) => {
      const measured = new Map(prev.map((n) => [n.id, n.measured]));
      return computedNodes.map((n) => ({ ...n, measured: measured.get(n.id) ?? n.measured }) as CanvasNode);
    });
  }, [computedNodes]);
  const onNodesChange = useCallback(
    (changes: NodeChange<CanvasNode>[]) => setNodes((ns) => applyNodeChanges(changes, ns)),
    [],
  );

  const rfEdges = useMemo<Edge[]>(
    () =>
      edges.map((e) => {
        const lit = !!ctx.spot && ctx.spot.edges.has(e.key);
        const dim = !!ctx.spot && !lit;
        return {
          id: e.key,
          source: e.from,
          target: e.to,
          zIndex: CARD_Z - 1,
          label: e.count > 1 ? String(e.count) : undefined,
          className: ["edge", lit && "is-lit", dim && "is-dimmed", e.typeOnly && "is-type-only"]
            .filter(Boolean)
            .join(" "),
          markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14 },
          style: { strokeWidth: Math.min(1 + Math.log2(e.count), 4) },
        };
      }),
    // ctx.spot is recomputed each render; key the memo on what it is derived from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [edges, hovered, visible],
  );

  // Frame focused nodes using layout positions (React Flow may not have measured them yet).
  useEffect(() => {
    if (!focus) return;
    const keys = focus === "all" ? [...view.positions.keys()] : focus;
    const boxes = keys.flatMap((key) => {
      const p = view.positions.get(key);
      if (!p) return [];
      const s = sizeOf(key);
      return [{ x0: p.x, y0: p.y, x1: p.x + s.width, y1: p.y + s.height }];
    });
    setFocus(null);
    if (boxes.length === 0) return;
    const x = Math.min(...boxes.map((b) => b.x0));
    const y = Math.min(...boxes.map((b) => b.y0));
    const rect = {
      x,
      y,
      width: Math.max(...boxes.map((b) => b.x1)) - x,
      height: Math.max(...boxes.map((b) => b.y1)) - y,
    };
    requestAnimationFrame(() => flow.fitBounds(rect, { duration: focus === "all" ? 0 : 400, padding: 0.1 }));
  }, [focus, view.positions, sizeOf, flow]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (drawer) setDrawer(null);
      else setSelected(new Set());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer]);

  const selectedFiles = [...selected].flatMap((k) =>
    k.startsWith("f:") ? [k.slice(2)] : filesUnder(tree, k.slice(2)),
  );
  const relayout = (expanded: Set<string>) => {
    setHovered(null);
    setView(fullLayout(expanded));
    setFocus("all");
  };
  const contractIdBySource = useMemo(
    () => new Map([...tree.contracts.values()].map((c) => [c.source, c.id])),
    [tree],
  );

  return (
    <CanvasContext.Provider value={ctx}>
      <div className="canvas">
        <ReactFlow
          nodes={nodes}
          edges={rfEdges}
          onNodesChange={onNodesChange}
          nodeTypes={nodeTypes}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          minZoom={0.1}
          maxZoom={1.75}
          proOptions={{ hideAttribution: true }}
          onNodeMouseEnter={(_, n) => n.type !== "frame" && setHovered(n.id)}
          onNodeMouseLeave={(_, n) => n.type !== "frame" && setHovered(null)}
          onNodeClick={(e, n) => {
            if (n.type === "frame") return;
            // A plain click on the card that is already the only selection opens its drawer:
            // the module contract for a folder, the contract file and source for a file.
            if (!e.shiftKey && !e.metaKey && selected.size === 1 && selected.has(n.id)) {
              if (n.type === "dir") setDrawer({ kind: "module", path: (n as DirNode).data.path });
              else if (n.type === "file") {
                const { contract } = (n as FileNode).data;
                setDrawer({ kind: "file", id: contract.id, source: contract.source });
              }
              return;
            }
            setSelected((prev) => {
              if (e.shiftKey || e.metaKey) {
                const next = new Set(prev);
                if (next.has(n.id)) next.delete(n.id);
                else next.add(n.id);
                return next;
              }
              return new Set([n.id]);
            });
          }}
          onNodeDoubleClick={(_, n) => {
            if (n.type === "dir") ctx.expand((n as DirNode).data.path);
          }}
          onPaneClick={() => setSelected(new Set())}
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="var(--dot)" />
          <MiniMap
            position="bottom-left"
            pannable
            zoomable
            nodeColor={(n) =>
              n.type === "frame" ? "transparent" : n.type === "dir" ? "var(--mini-dir)" : "var(--mini-file)"
            }
            nodeStrokeColor={(n) => (n.type === "frame" ? "var(--mini-dir)" : "transparent")}
            maskColor="var(--mini-mask)"
          />
          <Controls position="bottom-right" showInteractive={false} />
          <Panel position="top-right" className="legend">
            <span className="legend-title">Side effects</span>
            {EFFECT_LEGEND.map((l) => (
              <span key={l.group} className={`chip chip-${l.group}`}>
                {l.label}
              </span>
            ))}
            <span className="legend-title">Functions</span>
            <span className="legend-row">
              <span className="swatch is-interface" /> interface: imported from outside its folder
            </span>
            <span className="legend-row">
              <span className="swatch is-exported" /> exported, used only inside its folder
            </span>
            <span className="legend-row">
              <span className="swatch is-private" /> not exported
            </span>
            <span className="legend-note">
              Arrows are function calls: A → B means a function in A calls a function in B. The number is how many
              caller → callee function pairs the arrow stands for. Hover a card to highlight its callers and callees.
            </span>
          </Panel>
          <Panel position="top-left" className="toolbar">
            <button onClick={() => relayout(defaultExpanded(tree))}>Reset view</button>
            <button onClick={() => relayout(view.expanded)} title="Re-run the layout for the folders that are open now">
              Tidy layout
            </button>
            <button onClick={() => relayout(new Set([ROOT]))}>Collapse all</button>
            <button onClick={() => relayout(new Set(tree.dirs.keys()))}>Expand all</button>
            <button
              className={graph.drift.staged.length > 0 ? "staged-button has-staged" : "staged-button"}
              onClick={() => setDrawer({ kind: "staged" })}
              title="Every staged diff in the repo, including inside collapsed folders"
            >
              {graph.drift.staged.length} staged
              {graph.drift.broken.length > 0 && <span className="diff-broken-label"> · {graph.drift.broken.length} ✕</span>}
            </button>
            <span className="muted">
              {visible.length} cards · {edges.length} edges
            </span>
          </Panel>
          {selected.size > 0 && (
            <Panel position="bottom-center" className="selection-bar">
              <span>
                {selected.size} selected · {selectedFiles.length} files
              </span>
              <button onClick={() => setSelected(new Set())}>Clear</button>
            </Panel>
          )}
        </ReactFlow>
        {drawer?.kind === "staged" && (
          <StagedPanel
            drift={graph.drift}
            contracts={tree.contracts}
            accept={(ids) => act("accept", ids)}
            revert={(ids) => act("revert", ids)}
            reveal={reveal}
            onClose={() => setDrawer(null)}
          />
        )}
        {drawer && drawer.kind !== "staged" && (
          <Drawer
            target={drawer}
            fns={fns}
            moduleAt={(p) => modules.get(p) ?? moduleContract(tree, fns, p)}
            moduleOfFile={(source) => modules.get(tree.fileDir.get(contractIdBySource.get(source)!)!)!}
            contractIdOf={(source) => contractIdBySource.get(source)}
            open={setDrawer}
            onClose={() => setDrawer(null)}
          />
        )}
      </div>
    </CanvasContext.Provider>
  );
}

</source>
```

## 33. `mod:src`

Tags: module

```text
Write the purpose of the module (folder) `src`: what its interface lets the rest of the codebase do.

<interface (imported by code outside the folder)>
- ModuleContract (in src/modules.ts)
- ContractDoc (in src/server/api.ts)
- Drift (in src/drift.ts)
- Effect (in src/types.ts)
- FunctionContract (in src/types.ts)
- FunctionRef (in src/modules.ts)
- functionStatus(contract: ModuleContract, ref: FunctionRef): FunctionStatus (in src/modules.ts)
- ROOT (in src/modules.ts)
- StagedDiff (in src/drift.ts)
- Tree (in src/modules.ts)
- buildTree(contracts: ContractDoc[]): Tree (in src/modules.ts)
- callEdges(tree: Tree): GraphEdge[] (in src/modules.ts)
- dirStats(tree: Tree, path: string): DirStats (in src/modules.ts)
- DirStats (in src/modules.ts)
- filesUnder(tree: Tree, path: string): string[] (in src/modules.ts)
- functionIndex(tree: Tree): Map<string, FunctionRef> (in src/modules.ts)
- FunctionStatus (in src/modules.ts)
- GraphEdge (in src/server/api.ts)
- GraphPayload (in src/server/api.ts)
- InterfaceEntry (in src/modules.ts)
- moduleContract(tree: Tree, fns: Map<string, FunctionRef>, path: string): ModuleContract (in src/modules.ts)
- ParamInfo (in src/types.ts)
- RawPayload (in src/server/api.ts)
- ServerEvent (in src/server/api.ts)
- splitId(id: string): [file: string, name: string] (in src/modules.ts)
- TypeField (in src/types.ts)
</interface (imported by code outside the folder)>

<internal>
99 internal functions in 21 files
</internal>

<files>
- src/cli.ts
- src/drift.ts
- src/effects/table.ts
- src/extract/effects.ts
- src/extract/exports.ts
- src/extract/functions.ts
- src/extract/imports.ts
- src/extract/index.ts
- src/extract/tests.ts
- src/modules.ts
- src/program.ts
- src/server/api.ts
- src/server/events.ts
- src/server/server.ts
- src/summaries.ts
- src/summarizer.ts
- src/topology/streams.ts
- src/topology/write.ts
- src/types.ts
- src/watcher.ts
- src/workspace.ts
</files>
```

## 34. `mod:src/extract`

Tags: module

```text
Write the purpose of the module (folder) `src/extract`: what its interface lets the rest of the codebase do.

<interface (imported by code outside the folder)>
- extract(rootDir: string): Extraction (in src/extract/index.ts)
</interface (imported by code outside the folder)>

<internal>
22 internal functions in 6 files
</internal>

<files>
- src/extract/effects.ts
- src/extract/exports.ts
- src/extract/functions.ts
- src/extract/imports.ts
- src/extract/index.ts
- src/extract/tests.ts
</files>
```

## 35. `mod:src/server`

Tags: module

```text
Write the purpose of the module (folder) `src/server`: what its interface lets the rest of the codebase do.

<interface (imported by code outside the folder)>
- ContractDoc (in src/server/api.ts)
- GraphEdge (in src/server/api.ts)
- createServer(opts: ServerOptions): http.Server (in src/server/server.ts)
- EventHub (in src/server/events.ts)
- GraphPayload (in src/server/api.ts)
- listen(server: http.Server, port: number, host?: string): Promise<number> (in src/server/server.ts)
- RawPayload (in src/server/api.ts)
- readGraph(root: string, worker?: WorkerStatus): GraphPayload (in src/server/server.ts)
- ServerEvent (in src/server/api.ts)
- Summary (in src/server/api.ts)
- SummaryAction (in src/server/api.ts)
- SummaryState (in src/server/api.ts)
- WorkerStatus (in src/server/server.ts)
</interface (imported by code outside the folder)>

<internal>
3 internal functions in 3 files
</internal>

<files>
- src/server/api.ts
- src/server/events.ts
- src/server/server.ts
</files>
```

## 36. `mod:src/topology`

Tags: module

```text
Write the purpose of the module (folder) `src/topology`: what its interface lets the rest of the codebase do.

<interface (imported by code outside the folder)>
- TOPOLOGY_DIR (in src/topology/write.ts)
- writeTopology(extraction: Extraction, opts?: WriteOptions): WriteSummary (in src/topology/write.ts)
- acceptDiffs(root: string, diffs: StagedDiff[]): string[] (in src/topology/write.ts)
- contractFile(root: string, id: string): string | undefined (in src/topology/write.ts)
- readReverted(root: string): Set<string> (in src/topology/streams.ts)
- renderContract(doc: Record<string, unknown>): string (in src/topology/write.ts)
- writeReverted(root: string, ids: Set<string>): void (in src/topology/streams.ts)
</interface (imported by code outside the folder)>

<internal>
4 internal functions in 2 files
</internal>

<files>
- src/topology/streams.ts
- src/topology/write.ts
</files>
```

## 37. `mod:ui/src`

Tags: module

```text
Write the purpose of the module (folder) `ui/src`: what its interface lets the rest of the codebase do.

<internal>
47 internal functions in 9 files
</internal>

<files>
- ui/src/App.tsx
- ui/src/canvas-context.ts
- ui/src/cards.tsx
- ui/src/Drawer.tsx
- ui/src/effects.tsx
- ui/src/graph.ts
- ui/src/layout.ts
- ui/src/main.tsx
- ui/src/StagedPanel.tsx
</files>
```
