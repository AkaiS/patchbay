import { applyNodeChanges, Background, BackgroundVariant, Controls, MarkerType, MiniMap, Panel, ReactFlow, useReactFlow } from "@xyflow/react";
import type { Edge, NodeChange } from "@xyflow/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Drift } from "../../src/drift.ts";
import type { Build, BuildsPayload, Discussion, DiscussionsPayload, GraphPayload, ServerEvent, SummaryAction, SummaryState } from "../../src/server/api.ts";
import type { BuildActions } from "./BuildStatus.tsx";
import { DiscussionComposer, DiscussionPanel } from "./DiscussionPanel.tsx";
import type { DiscussionAction } from "./DiscussionPanel.tsx";
import { CanvasContext } from "./canvas-context.ts";
import type { CanvasCtx } from "./canvas-context.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { CARD_WIDTH, DirCard, dirCardModel, FileCard, fileCardModel, FrameCard } from "./cards.tsx";
import type { CardDrift, DirCardModel, DirNode, FileCardModel, FileNode, FrameNode } from "./cards.tsx";
import { Drawer } from "./Drawer.tsx";
import type { DrawerTarget } from "./Drawer.tsx";
import { IntentLayer } from "./IntentLayer.tsx";
import { crossLinks, diffsUnder, requestColors } from "./intent-tree.ts";
import { EFFECT_LEGEND } from "./effects.tsx";
import { StagedPanel } from "./StagedPanel.tsx";
import { buildTree, callEdges, dirStats, filesUnder, functionIndex, moduleContract, ROOT } from "../../src/modules.ts";
import type { Dir, ModuleContract, Tree } from "../../src/modules.ts";
import { aggregateEdges, defaultExpanded, dirKey, fileKey, newCallLine, oneHop, subgraph, visibleNodes } from "./graph.ts";
import type { AggregatedEdge } from "./graph.ts";
import { purposeIndex } from "./purpose.ts";
import { collapseInPlace, computeFrames, expandInPlace, layoutLR, layoutNested, resizeInPlace } from "./layout.ts";
import type { LayoutLevel, Pos, Rect, Size } from "./layout.ts";

type Layer = "intent" | "contract" | "data";
const LAYERS: ReadonlyArray<Layer> = ["intent", "contract", "data"];
const isLayer = (v: string): v is Layer => LAYERS.some((l) => l === v);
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

/** `map.get(key)` for a key the caller knows is in the map. */
function present<K, V>(map: Map<K, V>, key: K, what: string): V {
  const value = map.get(key);
  if (value === undefined) { throw new Error(`expected ${what}`); }
  return value;
}

const dirAt = (tree: Tree, path: string): Dir => present(tree.dirs, path, `a directory ${JSON.stringify(path)} in the tree`);

/** Remove a directory and everything below it from the expanded set. */
function collapseSet(tree: Tree, expanded: Set<string>, path: string): Set<string> {
  const next = new Set(expanded);
  const drop = (p: string) => {
    next.delete(p);
    dirAt(tree, p).childDirs.forEach(drop);
  };
  if (path !== ROOT) { drop(path); }
  return next;
}

export function App() {
  const [graph, setGraph] = useState<GraphPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [layer, setLayer] = useState<Layer>("contract");
  // Cross-layer badges (SPEC §4.1): the node to center after switching tab. `n` changes on
  // every click, so clicking the same badge twice centers it again.
  const [intentTarget, setIntentTarget] = useState<{ id: string; n: number } | null>(null);
  const [contractTarget, setContractTarget] = useState<{ id: string; n: number } | null>(null);
  const showIntent = useCallback((id: string) => {
    setIntentTarget((t) => ({ id, n: (t?.n ?? 0) + 1 }));
    setLayer("intent");
  }, []);
  const showContract = useCallback((id: string) => {
    setContractTarget((t) => ({ id, n: (t?.n ?? 0) + 1 }));
    setLayer("contract");
  }, []);
  /** A subgraph to open on the Contract tab: a Discussion's touched nodes (SPEC §7.3). */
  const [subTarget, setSubTarget] = useState<SubTarget | null>(null);
  const showSubgraph = useCallback((title: string, core: Array<string>, extra: Array<string>) => {
    setSubTarget((t) => ({ title, core, extra, n: (t?.n ?? 0) + 1 }));
    setLayer("contract");
  }, []);
  /** The intent focus: the Intent Node whose staged diffs the Contract canvas highlights. */
  const [intentFocus, setIntentFocus] = useState<string | null>(null);
  const [status, setStatus] = useState<WatchStatus>({ state: "connecting" });
  // Discussions (SPEC §7.3): the list, the panel, and the nodes for a new one.
  const [discussions, setDiscussions] = useState<Array<Discussion>>([]);
  /**
   * `window`: the floating Discussions window is open (else the composer bubble shows).
   * `open`: the Discussion shown in the window and replied to from the bubble.
   * `draft`: nodes for a new Discussion; [] is the whole project.
   */
  const [disc, setDisc] = useState<{ window: boolean; open: string | null; draft: Array<string> | null }>({ window: false, open: null, draft: null });
  const loadDiscussions = useCallback(
    () =>
      fetch("/api/discussions")
        .then((r) => (r.ok ? (r.json() as Promise<DiscussionsPayload>) : { discussions: [] }))
        .then((p) => setDiscussions(p.discussions))
        .catch(() => {}),
    [],
  );
  useEffect(() => void loadDiscussions(), [loadDiscussions]);
  // Builds (SPEC §7.5): one per request, shown on the request in Staged and on the Intent tab.
  const [builds, setBuilds] = useState<Array<Build>>([]);
  const loadBuilds = useCallback(
    () =>
      fetch("/api/builds")
        .then((r) => (r.ok ? (r.json() as Promise<BuildsPayload>) : { builds: [] }))
        .then((p) => setBuilds(p.builds))
        .catch(() => {}),
    [],
  );
  useEffect(() => void loadBuilds(), [loadBuilds]);
  const discuss = useCallback((nodes: Array<string>) => setDisc({ window: true, open: null, draft: nodes }), []);
  const startDiscussion = (nodes: Array<string>, text: string) =>
    fetch("/api/discussions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ nodes, text }) })
      .then((r) => r.json().then((b: { id: string; error?: string }) => (r.ok ? b : Promise.reject(new Error(b.error)))))
      .then((b: { id: string }) => {
        setDisc((p) => ({ ...p, open: b.id, draft: null }));
        return loadDiscussions();
      });
  const actDiscussion = (action: DiscussionAction, id: string, text?: string, free?: boolean, nodes?: Array<string>) =>
    fetch(`/api/discussions/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, text, free, nodes }) })
      .then((r) => (r.ok ? undefined : r.json().then((b: { error?: string }) => { throw new Error(b.error); })))
      .then(() => {
        if (action === "clear") { setDisc((p) => ({ ...p, open: null, draft: null })); }
        return loadDiscussions();
      });
  const openDiscussion = disc.open ? discussions.find((d) => d.id === disc.open) : undefined;
  const lastText = useRef("");
  const lastLoad = useRef(0);
  const trailing = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(() => {
    lastLoad.current = Date.now();
    return fetch("/api/graph")
      .then((r) => (r.ok ? r.text() : r.json().then((b: { error?: string }) => { throw new Error(b.error); })))
      .then((text: string) => {
        // Unchanged data keeps the same graph object, so nothing re-renders.
        if (text === lastText.current) { return; }
        lastText.current = text;
        setGraph(JSON.parse(text) as GraphPayload);
        setError(null);
      })
      .catch((error_: unknown) => setError(error_ instanceof Error ? error_.message : String(error_)));
  }, []);
  useEffect(() => void load(), [load]);
  /** The summary worker announces every batch; reload at most once a second while it runs. */
  const loadSoon = useCallback(() => {
    if (trailing.current) { return; }
    const wait = Math.max(0, 1000 - (Date.now() - lastLoad.current));
    trailing.current = setTimeout(() => {
      trailing.current = null;
      void load();
    }, wait);
  }, [load]);

  // The server re-extracts on every source change and announces it here.
  useEffect(() => {
    const es = new EventSource("/api/events");
    es.onopen = () => setStatus((s) => (s.state === "connecting" || s.state === "offline" ? { state: "idle" } : s));
    es.onmessage = (m: MessageEvent<string>) => {
      const ev = JSON.parse(m.data) as ServerEvent;
      if (ev.type === "extracting") { setStatus({ state: "extracting" }); }
      else if (ev.type === "error") { setStatus({ state: "error", message: ev.message }); }
      else if (ev.type === "updated") {
        setStatus({ state: "idle", at: ev.at, ms: ev.ms || undefined });
        void load();
      } else if (ev.type === "summaries") { loadSoon(); }
      else if (ev.type === "discussions") { void loadDiscussions(); }
      else if (ev.type === "builds") { void loadBuilds(); }
    };
    es.onerror = () => setStatus({ state: "offline" });
    return () => es.close();
  }, [load, loadSoon, loadDiscussions, loadBuilds]);

  const act = useCallback(
    (action: "accept" | "revert", ids: Array<string>) => {
      fetch(`/api/diffs/${action}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids }),
      })
        .then((r) => (r.ok ? undefined : r.json().then((b: { error?: string }) => { throw new Error(b.error); })))
        .then(load)
        .catch((error_: unknown) => setError(error_ instanceof Error ? error_.message : String(error_)));
    },
    [load],
  );
  /** Errors go back to the Purpose section that sent the action, not to the whole page. */
  const post = useCallback(
    (url: string, body: unknown) =>
      fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
        .then((r) => (r.ok ? undefined : r.json().then((b: { error?: string }) => { throw new Error(b.error); })))
        .then(load),
    [load],
  );
  const startRequest = useCallback((title: string, text: string) => post("/api/requests", { title, text }).catch((error_: unknown) => setError(error_ instanceof Error ? error_.message : String(error_))), [post]);
  const setActiveRequest = useCallback((id: string | null) => post("/api/requests/active", { id }), [post]);
  const setRequestStatus = useCallback((id: string, status: "open" | "done") => post("/api/requests/status", { id, status }), [post]);
  /** Commit contract (SPEC §7.5): commit a request's accepted contract files and its request file. */
  const commitContract = useCallback((id: string) => void post("/api/requests/commit", { id }).catch((error_: unknown) => setError(error_ instanceof Error ? error_.message : String(error_))), [post]);
  const buildActions = useMemo<BuildActions>(
    () => ({
      build: (request) => void post("/api/builds", { request }).then(loadBuilds).catch((error_: unknown) => setError(error_ instanceof Error ? error_.message : String(error_))),
      stop: (id) => void post("/api/builds/stop", { id }).then(loadBuilds).catch((error_: unknown) => setError(error_ instanceof Error ? error_.message : String(error_))),
      commitCode: (id, files) => void post("/api/requests/commit-code", files ? { id, files } : { id }).then(loadBuilds).catch((error_: unknown) => setError(error_ instanceof Error ? error_.message : String(error_))),
    }),
    [post, loadBuilds],
  );
  /** Accept or revert staged Intent Nodes (SPEC §3.2). */
  const actIntent = useCallback(
    (action: "accept" | "revert", ids: Array<string>) => {
      post(`/api/intent/${action}`, { ids }).catch((error_: unknown) => setError(error_ instanceof Error ? error_.message : String(error_)));
    },
    [post],
  );

  const setSummariesEnabled = useCallback(
    (enabled: boolean) =>
      fetch("/api/summaries/enabled", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled }),
      }).then(load),
    [load],
  );

  const summarize = useCallback(
    (action: SummaryAction) =>
      fetch("/api/summaries", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(action),
      })
        .then((r) => (r.ok ? undefined : r.json().then((b: { error?: string }) => { throw new Error(b.error); })))
        .then(load),
    [load],
  );


  if (error) { return <div className="empty">Could not load /api/graph: {error}</div>; }
  if (!graph) { return <div className="empty">Loading…</div>; }

  return (
    <div className={disc.window ? "app" : "app has-composer"}>
      <header className="topbar">
        <div className="brand">
          <span className="logo">◇</span> patchbay <span className="muted">/ {graph.name}</span>
          <Button
            variant="outline"
            size="sm"
            className={cn("discussion-toggle", disc.window && "border-primary text-foreground dark:border-primary")}
            aria-pressed={disc.window}
            onClick={() => setDisc((p) => ({ ...p, window: !p.window, draft: null }))}
            title="Discussions with the agent about the project or selected nodes"
          >
            Discussions
            {discussions.length > 0 && <span className="text-[11px] text-muted-foreground tabular-nums">{discussions.length}</span>}
            {discussions.some((d) => d.state === "running" || d.state === "checking") && <span className="text-[11px] text-muted-foreground tabular-nums"> · running</span>}
          </Button>
        </div>
        <Tabs value={layer} onValueChange={(v) => {
          if (isLayer(v)) { setLayer(v); }
        }}>
          <TabsList>
            {LAYERS.map((l) => (
              <TabsTrigger key={l} value={l} className="px-3">
                {l[0].toUpperCase() + l.slice(1)}
                <span className="text-[11px] text-muted-foreground tabular-nums">{l === "contract" ? graph.contracts.length : l === "intent" ? graph.intent.length : 0}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="topbar-right">
          <RequestChip graph={graph} start={startRequest} stop={() => setActiveRequest(null)} open={() => setLayer("intent")} />
          <WatchBadge status={status} />
          <PurposeBadge s={graph.summaries} setEnabled={setSummariesEnabled} />
          <span className="muted">
            {graph.contracts.reduce((n, c) => n + c.derived.functions.length, 0)} functions ·{" "}
            {graph.tests.length} tests
          </span>
          {graph.stale.length > 0 && (
            <span className="warn" title={`Contract files whose source was deleted:\n${graph.stale.join("\n")}`}>
              {graph.stale.length} stale
            </span>
          )}
          <Button variant="outline" size="sm" onClick={() => void load()} title="Re-read .topology/ from disk">
            Reload
          </Button>
        </div>
      </header>
      {/* Kept mounted while hidden so expanded folders and the camera survive tab switches. */}
      <div className="layer" hidden={layer !== "contract"}>
        <ContractCanvas
          graph={graph}
          act={act}
          actIntent={actIntent}
          summarize={summarize}
          intentFocus={intentFocus}
          setIntentFocus={setIntentFocus}
          active={layer === "contract"}
          showIntent={showIntent}
          target={contractTarget}
          subTarget={subTarget}
          discuss={discuss}
          link={(ids, request) => void post("/api/diffs/link", { ids, request }).catch((error_: unknown) => setError(error_ instanceof Error ? error_.message : String(error_)))}
          commit={commitContract}
          builds={builds}
          buildActions={buildActions}
        />
      </div>
      {layer === "intent" && (
        <div className="layer layer-scroll">
          <IntentLayer
            graph={graph}
            setActive={setActiveRequest}
            setStatus={setRequestStatus}
            writeIssue={(title, text) => post("/api/issues", { title, text })}
            setIssueStatus={(id, status) => post("/api/issues/status", { id, status }).catch((error_: unknown) => setError(error_ instanceof Error ? error_.message : String(error_)))}
            commit={commitContract}
            builds={builds}
            buildActions={buildActions}
            actIntent={actIntent}
            actDiffs={act}
            target={intentTarget}
            showContract={showContract}
            showIntent={showIntent}
            discuss={discuss}
            unacceptIntent={(ids) => void post("/api/intent/unaccept", { ids }).catch((error_: unknown) => setError(error_ instanceof Error ? error_.message : String(error_)))}
            showOnCanvas={(id) => {
              setIntentFocus(id);
              setLayer("contract");
            }}
          />
        </div>
      )}
      {disc.window ? (
        <DiscussionPanel
          graph={graph}
          discussions={discussions}
          draft={disc.draft}
          open={disc.open}
          setOpen={(id) => setDisc({ window: true, open: id, draft: null })}
          onClose={() => setDisc((p) => ({ ...p, window: false, draft: null }))}
          newProject={() => setDisc({ window: true, open: null, draft: [] })}
          start={startDiscussion}
          act={actDiscussion}
          showContract={showContract}
          showIntent={showIntent}
          showSubgraph={showSubgraph}
        />
      ) : (
        <DiscussionComposer
          target={openDiscussion}
          running={discussions.filter((d) => d.state === "running" || d.state === "checking").length}
          start={startDiscussion}
          say={(id, text) => actDiscussion("say", id, text)}
          stop={(id) => actDiscussion("stop", id)}
          detach={() => setDisc((p) => ({ ...p, open: null }))}
          expand={() => setDisc((p) => ({ ...p, window: true, draft: null }))}
        />
      )}
      {layer === "data" && (
        <div className="empty">
          No Data Nodes yet.
          <span className="muted">This tab is filled in build step 7.</span>
        </div>
      )}
    </div>
  );
}

/** A subgraph opened from outside the canvas: `core` and `extra` are contract ids. */
type SubTarget = { title: string; core: Array<string>; extra: Array<string>; n: number };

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
/**
 * An edge's label: its pair count, "+N new" for new calls, and for a new edge an SVG
 * `<title>` listing each new call with its effects, shown on hover (SPEC §4.4).
 */
function newEdgeLabel(e: AggregatedEdge): ReactNode {
  const text = [e.count > 1 && String(e.count), e.fresh > 0 && `+${e.fresh} new`].filter(Boolean).join(" · ");
  if (e.newCalls.length === 0) { return text || undefined; }
  return (
    <>
      <title>{e.newCalls.map(newCallLine).join("\n")}</title>
      {text}
    </>
  );
}

function framesOf(tree: Tree, expanded: Set<string>, positions: Map<string, Pos>, sizeOf: (key: string) => Size) {
  const open = [...expanded].filter((p) => p !== ROOT && tree.dirs.has(p));
  const children = (path: string) => {
    const dir = dirAt(tree, path);
    return {
      cards: [...dir.files.map(fileKey), ...dir.childDirs.filter((c) => !expanded.has(c)).map(dirKey)],
      folders: dir.childDirs.filter((c) => expanded.has(c)),
    };
  };
  return computeFrames(open, children, positions, sizeOf);
}

/** Open folders from the outermost down to the one holding the card `key`. */
function ancestorsOf(tree: Tree, key: string): Array<string> {
  let p: string | null | undefined = key.startsWith("f:") ? tree.fileDir.get(key.slice(2)) : tree.dirs.get(key.slice(2))?.parent;
  const out: Array<string> = [];
  while (p !== undefined && p !== null && p !== ROOT) {
    out.unshift(p);
    p = tree.dirs.get(p)?.parent;
  }
  return out;
}

/**
 * The active request in the top bar: new staged diffs are linked to it. "+ Request"
 * opens a small form over the page, so a request can be started from any tab; clicking
 * the active request opens the Intent tab; ✕ stops linking.
 */
function RequestChip({
  graph,
  start,
  stop,
  open,
}: {
  graph: GraphPayload;
  start: (title: string, text: string) => Promise<void>;
  stop: () => Promise<void>;
  open: () => void;
}) {
  const [writing, setWriting] = useState(false);
  const req = graph.intent.find((n) => n.id === graph.activeRequest);
  return (
    <>
      {req ? (
        <span className="request-chip is-active" title={`Active request: new staged diffs are linked to it.\n${req.body || req.title}`}>
          <Button variant="ghost" size="xs" className="block max-w-[220px] truncate leading-6 text-primary hover:text-primary" onClick={open}>
            ● {req.title}
          </Button>
          <Button variant="ghost" size="icon-xs" className="text-primary hover:text-primary" onClick={() => void stop()} title="Stop linking new diffs to this request">
            ✕
          </Button>
        </span>
      ) : (
        <Button variant="outline" size="sm" className="request-chip" onClick={() => setWriting(true)} title="No active request: new staged diffs are not linked to one. Start one.">
          + Request
        </Button>
      )}
      {writing && (
        <div className="overlay-backdrop" onClick={() => setWriting(false)}>
          <div className="overlay-panel" onClick={(e) => e.stopPropagation()}>
            <NewRequest start={start} close={() => setWriting(false)} />
          </div>
        </div>
      )}
    </>
  );
}

function NewRequest({ start, close }: { start: (title: string, text: string) => Promise<void>; close: () => void }) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = () => {
    if (!title.trim()) { return; }
    setBusy(true);
    void start(title.trim(), text)
      .then(() => {
        setTitle("");
        setText("");
        close();
      })
      .finally(() => setBusy(false));
  };
  return (
    <form
      className="new-request"
      onKeyDown={(e) => e.key === "Escape" && close()}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Input className="col-start-1" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New request: a short name for what you are asking for" />
      <Textarea className="col-start-1" value={text} onChange={(e) => setText(e.target.value)} placeholder="What you asked, in your words (optional)" rows={2} />
      <Button
        size="sm"
        className="col-start-2 row-span-2 row-start-1 self-start disabled:pointer-events-auto disabled:cursor-not-allowed"
        type="submit"
        disabled={busy || !title.trim()}
        title="Write the request and make it active: diffs first seen from now on are linked to it"
      >
        Start request
      </Button>
    </form>
  );
}

const tokens = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));

const allInput = (c: { input_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number }) =>
  c.input_tokens + c.cache_read_input_tokens + c.cache_creation_input_tokens;

/** Token use of every recorded purpose call, for the Purposes switch tooltip. */
function usageLine(u: SummaryState["usage"] | undefined): string {
  if (!u || u.calls === 0) { return "No purpose calls recorded yet."; }
  const kinds = (["function", "file", "module"] as const).flatMap((k) => {
    const c = u.by_kind[k];
    if (!c) { return []; }
    return [`${k}: ${c.calls} calls, ${tokens(Math.round(allInput(c) / c.calls))} in / ${tokens(Math.round(c.output_tokens / c.calls))} out each`];
  });
  return [
    `${u.calls} purpose calls since ${u.since?.slice(0, 10)}: ${tokens(allInput(u))} input tokens ` +
      `(${tokens(u.cache_read_input_tokens)} read from cache), ${tokens(u.output_tokens)} output tokens.`,
    `API-price estimate: $${u.cost_usd.toFixed(2)}. A subscription counts this against its usage limits instead of billing it.`,
    ...kinds,
  ].join("\n");
}

/** Purpose queue in the top bar: what is waiting, and why when the worker cannot write. */
function PurposeBadge({ s, setEnabled }: { s: SummaryState; setEnabled: (enabled: boolean) => Promise<void> }) {
  const p = { pending: s.pending.length, stale: s.stale.length, worker: s.worker, error: s.error };
  const stale = p.stale > 0 && (
    <span className="warn" title="Purposes you wrote whose code has changed since. Open one to Confirm or Edit it.">
      {p.stale} of your purposes may be out of date
    </span>
  );
  const on = p.worker !== "paused" && p.worker !== "off";
  const toggle = p.worker !== "off" && (
    <Button
      variant="outline"
      size="xs"
      className={cn("purpose-toggle", on && "on text-foreground")}
      role="switch"
      aria-checked={on}
      onClick={() => void setEnabled(!on)}
      title={
        (on
          ? "Turn purpose generation off for this repo. Each purpose is one model call on your Claude login."
          : "Turn purpose generation on for this repo.") +
        "\n\n" +
        usageLine(s.usage)
      }
    >
      Purposes {on ? "on" : "off"}
    </Button>
  );
  if (p.pending === 0) { return (
    <>
      {toggle}
      {stale}
    </>
  ); }
  const [text, title, cls] =
    p.worker === "paused"
      ? [`${p.pending} purposes queued · paused`, "Purpose generation is off for this repo.", "muted"]
      : p.worker === "running"
      ? [`writing purposes · ${p.pending} left`, "The model is writing queued purposes.", "muted"]
      : p.worker === "no-login"
        ? [`${p.pending} purposes queued · not logged in`, "Run `claude`, then /login, then restart patchbay.", "warn"]
        : p.worker === "off"
          ? [`${p.pending} purposes queued · summaries off`, "patchbay was started with --no-summaries.", "muted"]
          : p.worker === "error"
            ? [`${p.pending} purposes queued · worker stopped`, p.error ?? "Every call in a batch failed. It retries on the next change.", "warn"]
            : [`${p.pending} purposes queued`, "The worker starts on the next change.", "muted"];
  return (
    <>
      {toggle}
      <span className={cls} title={title}>
        {text}
      </span>
      {stale}
    </>
  );
}

/** Side-effect legend chips. Literal class strings so Tailwind sees them. */
const CHIP_CLASS: Record<string, string> = {
  db: "border-transparent text-(--c-db) bg-(--c-db)/12",
  net: "border-transparent text-(--c-net) bg-(--c-net)/12",
  fs: "border-transparent text-(--c-fs) bg-(--c-fs)/12",
  proc: "border-transparent text-(--c-proc) bg-(--c-proc)/12",
  env: "border-transparent text-(--c-env) bg-(--c-env)/12",
  time: "border-transparent text-(--c-time) bg-(--c-time)/12",
  none: "text-muted-foreground",
};

function ContractCanvas({
  graph,
  act,
  actIntent,
  summarize,
  intentFocus,
  setIntentFocus,
  active,
  showIntent,
  target,
  subTarget,
  discuss,
  link,
  commit,
  builds,
  buildActions,
}: {
  graph: GraphPayload;
  /** Commit contract for a request (SPEC §7.5). */
  commit: (id: string) => void;
  builds: Array<Build>;
  buildActions: BuildActions;
  /** Link staged diffs to another request, or to none. */
  link: (ids: Array<string>, request: string | null) => void;
  showIntent: (id: string) => void;
  /** Open a new Discussion about the selected files (SPEC §7.3). */
  discuss: (nodes: Array<string>) => void;
  /** A contract to reveal when the tab is shown, from an Intent card's file link. */
  target: { id: string; n: number } | null;
  /** A subgraph to open when the tab is shown, from a Discussion's "Show on canvas". */
  subTarget: SubTarget | null;
  intentFocus: string | null;
  setIntentFocus: (id: string | null) => void;
  /** Whether the Contract tab is showing; the canvas stays mounted while hidden. */
  active: boolean;
  act: (action: "accept" | "revert", ids: Array<string>) => void;
  actIntent: (action: "accept" | "revert", ids: Array<string>) => void;
  summarize: (action: SummaryAction) => Promise<void>;
}) {
  const tree = useMemo(() => buildTree(graph.contracts), [graph]);
  const stagedIntent = graph.intent.filter((n) => n.staged).length;
  const purposes = useMemo(() => purposeIndex(tree, graph.summaries), [tree, graph]);
  const flow = useReactFlow();

  // Staged and broken diffs per contract id, and counts per folder.
  const driftByNode = useMemo(() => {
    const m = new Map<string, CardDrift>();
    const add = (d: Drift["staged"][number], kind: keyof CardDrift) => {
      let drift = m.get(d.node);
      if (!drift) {
        drift = { staged: [], broken: [] };
        m.set(d.node, drift);
      }
      drift[kind].push(d);
    };
    graph.drift.staged.forEach((d) => add(d, "staged"));
    graph.drift.broken.forEach((d) => add(d, "broken"));
    return m;
  }, [graph]);

  // Contracts: every function, every folder's module contract, and every card's content.
  const fns = useMemo(() => functionIndex(tree), [tree]);
  // Edges are function calls between files, not imports.
  // New calls (SPEC §4.4) are drawn as new edges.
  const newCallKeys = useMemo(() => new Map((graph.newCalls ?? []).map((c) => [`${c.from}->${c.to}`, c])), [graph.newCalls]);
  const calls = useMemo(() => callEdges(tree, newCallKeys), [tree, newCallKeys]);
  const modules = useMemo(() => {
    const m = new Map<string, ModuleContract>();
    for (const path of tree.dirs.keys()) { m.set(path, moduleContract(tree, fns, path)); }
    return m;
  }, [tree, fns]);
  const fileModels = useMemo(() => {
    const m = new Map<string, FileCardModel>();
    for (const c of tree.contracts.values()) {
      const dirPath = present(tree.fileDir, c.id, `a directory for contract ${c.id}`);
      m.set(
        c.id,
        fileCardModel(
          c,
          dirPath === ROOT ? "/" : dirPath,
          dirAt(tree, dirPath).label,
          dirPath === ROOT ? null : dirPath,
          fns,
          present(modules, dirPath, `a module contract for ${dirPath}`),
          driftByNode.get(c.id),
          purposes,
        ),
      );
    }
    return m;
  }, [tree, fns, modules, driftByNode, purposes]);
  const dirModels = useMemo(() => {
    const m = new Map<string, DirCardModel>();
    for (const dir of tree.dirs.values()) {
      if (dir.path === ROOT) { continue; }
      const count = { staged: 0, broken: 0, files: 0 };
      for (const id of filesUnder(tree, dir.path)) {
        const d = driftByNode.get(id);
        if (!d) { continue; }
        count.staged += d.staged.length;
        count.broken += d.broken.length;
        count.files++;
      }
      m.set(
        dir.path,
        dirCardModel(
          dir.label,
          dir.path,
          dir.parent === ROOT ? null : dir.parent,
          dirStats(tree, dir.path),
          present(modules, dir.path, `a module contract for ${dir.path}`),
          count,
          purposes,
        ),
      );
    }
    return m;
  }, [tree, modules, driftByNode, purposes]);

  const sizeOf = useCallback(
    (key: string): Size => ({
      width: CARD_WIDTH,
      height: key.startsWith("f:")
        ? present(fileModels, key.slice(2), `a file card for ${key}`).height
        : present(dirModels, key.slice(2), `a folder card for ${key}`).height,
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
        const dir = dirAt(tree, path);
        const itemOf = (contractId: string): string | undefined => {
          let p = present(tree.fileDir, contractId, `a directory for contract ${contractId}`);
          if (p === path) { return fileKey(contractId); }
          while (p !== ROOT) {
            const d = dirAt(tree, p);
            if (d.parent === path) { return dirKey(p); }
            if (d.parent === null) { throw new Error(`expected directory ${JSON.stringify(p)} to have a parent`); }
            p = d.parent;
          }
          return undefined;
        };
        const edges = new Map<string, { from: string; to: string }>();
        for (const e of calls) {
          const from = itemOf(e.from);
          const to = itemOf(e.to);
          if (from && to && from !== to) { edges.set(`${from}->${to}`, { from, to }); }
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
    if (rawView.tree === tree) { return rawView; }
    const expanded = new Set([...rawView.expanded].filter((p) => p === ROOT || tree.dirs.has(p)));
    const keys = visibleNodes(tree, expanded).map((n) => n.key);
    const positions = new Map<string, Pos>();
    for (const k of keys) {
      const p = rawView.positions.get(k);
      if (!p) { return fullLayout(expanded); }
      positions.set(k, p);
    }
    const oldSize = (k: string): Size => ({ width: CARD_WIDTH, height: rawView.heights.get(k) ?? sizeOf(k).height });
    const oldFrames = framesOf(rawView.tree, rawView.expanded, rawView.positions, oldSize);
    const columnOf = (k: string) => {
      for (const p of ancestorsOf(rawView.tree, k)) {
        const frame = oldFrames.get(p);
        if (frame) { return frame; }
      }
      return { x: present(positions, k, `a position for ${k}`).x, width: CARD_WIDTH };
    };
    return makeView(expanded, resizeInPlace(positions, (k) => oldSize(k).height, sizeOf, columnOf));
  }, [rawView, tree, fullLayout, makeView, sizeOf]);
  useLayoutEffect(() => {
    if (view !== rawView) { setView(view); }
  }, [view, rawView]);
  const [hovered, setHovered] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [drawer, setDrawer] = useState<DrawerTarget | { kind: "staged" } | null>(null);
  /** Node keys to frame after the next layout; "all" frames every visible node. */
  const [focus, setFocus] = useState<Array<string> | "all" | null>("all");

  const visible = useMemo(() => visibleNodes(tree, view.expanded), [tree, view.expanded]);
  const edges = useMemo(() => aggregateEdges(tree, view.expanded, calls), [tree, view.expanded, calls]);

  /**
   * The subgraph view (SPEC §4.6): only the `core` files (and, with `neighbors`, every file
   * one call away), laid out on their own. The whole graph keeps its layout while it shows.
   * A subgraph exists only while it is on screen: leaving it clears it (`leaveSub`).
   */
  const [sub, setSub] = useState<{ title: string; core: Array<string>; extra?: Array<string>; neighbors: boolean } | null>(null);
  const fileEdges = useMemo(() => aggregateEdges(tree, new Set(tree.dirs.keys()), calls), [tree, calls]);
  const subView = useMemo(() => {
    if (!sub) { return null; }
    const core = sub.core.filter((k) => tree.contracts.has(k.slice(2)));
    const s = subgraph(fileEdges, core, sub.neighbors, (sub.extra ?? []).filter((k) => tree.contracts.has(k.slice(2))));
    const members = [...s.members].sort();
    const positions = layoutLR(
      members.map((key) => ({ key, ...sizeOf(key) })),
      s.edges,
    );
    return { core: new Set(core), members: new Set(members), edges: s.edges, positions };
  }, [sub, fileEdges, tree, sizeOf]);
  const shownEdges = subView ? subView.edges : edges;
  const openSubgraph = (title: string, core: Array<string>, extra: Array<string> = []) => {
    setSub({ title, core, extra, neighbors: sub?.neighbors ?? true });
    setSelected(new Set());
    setHovered(null);
    setFocus("all");
  };
  /**
   * Back to the whole graph, with the subgraph's core files open, selected and framed, so
   * Subgraph on the selection bar opens the same subgraph again.
   */
  const leaveSub = () => {
    if (!sub) { return; }
    const keys = sub.core.filter((k) => tree.contracts.has(k.slice(2)));
    let v = view;
    for (const key of keys) { for (const p of ancestorsOf(tree, key)) { if (!v.expanded.has(p)) { v = expandStep(v, p).view; } } }
    setSub(null);
    setHovered(null);
    setView(v);
    setSelected(new Set(keys));
    setFocus(keys.length > 0 ? keys : "all");
  };

  // Frames around open folders, from card positions.
  const frames = useMemo(() => framesOf(tree, view.expanded, view.positions, sizeOf), [view, tree, sizeOf]);

  /** Open one folder in `v`, laying its contents out where its card was. */
  const expandStep = (v: View, path: string): { view: View; added: Array<string> } => {
    const expanded = new Set(v.expanded).add(path);
    const before = new Set(visibleNodes(tree, v.expanded).map((n) => n.key));
    const after = visibleNodes(tree, expanded).map((n) => n.key);
    const added = after.filter((k) => !before.has(k));
    const kept = after.filter((k) => before.has(k));
    if (v.positions.has(dirKey(path))) {
      const addedSet = new Set(added);
      const internal = aggregateEdges(tree, expanded, calls).filter((e) => addedSet.has(e.from) && addedSet.has(e.to));
      const positions = expandInPlace(v.positions, sizeOf, dirKey(path), added, internal, kept);
      if (after.every((k) => positions.has(k))) { return { view: makeView(expanded, positions), added }; }
    }
    // Fall back to a full layout if any visible card ended up without a position.
    return { view: fullLayout(expanded), added };
  };

  /** Apply a new expanded set, keeping cards in place where possible. */
  const changeExpanded = (expanded: Set<string>, mode: "expand" | "collapse", path: string) => {
    let next: View;
    // Expand frames the new cards; collapse leaves the camera where it is.
    let focusKeys: Array<string> | null = null;
    if (mode === "expand") {
      const step = expandStep(view, path);
      next = step.view;
      focusKeys = step.added;
    } else {
      const after = visibleNodes(tree, expanded).map((n) => n.key);
      const before = new Set(visible.map((n) => n.key));
      const kept = after.filter((k) => before.has(k));
      const frame = frames.get(path);
      const positions = frame ? collapseInPlace(view.positions, sizeOf, frame, dirKey(path), kept) : undefined;
      next = positions && after.every((k) => positions.has(k)) ? makeView(expanded, positions) : fullLayout(expanded);
    }
    setHovered(null);
    setView(next);
    if (focusKeys) { setFocus(focusKeys); }
  };

  /** Open every folder down to a contract's card, then select and frame it. */
  const reveal = (contractId: string) => {
    const key = fileKey(contractId);
    if (subView?.members.has(key)) {
      setSelected(new Set([key]));
      setFocus([key]);
      return;
    }
    setSub(null);
    let v = view;
    for (const p of ancestorsOf(tree, key)) { if (!v.expanded.has(p)) { v = expandStep(v, p).view; } }
    setHovered(null);
    setView(v);
    setSelected(new Set([key]));
    setFocus([key]);
  };

  const colors = useMemo(() => requestColors(graph.intent), [graph.intent]);
  const focusInfo = useMemo(() => {
    const node = intentFocus ? graph.intent.find((n) => n.id === intentFocus) : undefined;
    if (!node) { return null; }
    const ds = diffsUnder(graph.intent, [...graph.drift.staged, ...graph.drift.broken], node.id);
    const nodes = new Set<string>();
    for (const d of ds) {
      const k = fileKey(d.node);
      nodes.add(k);
      for (const p of ancestorsOf(tree, k)) { nodes.add(dirKey(p)); }
    }
    return { id: node.id, title: node.title, kind: node.kind, diffs: new Set(ds.map((d) => d.id)), nodes, files: [...new Set(ds.map((d) => d.node))] };
  }, [intentFocus, graph, tree]);

  /** Open every folder down to the cards holding the focused diffs, then frame them. */
  const revealFocus = () => {
    if (!focusInfo || focusInfo.files.length === 0) { return; }
    const keys = focusInfo.files.map(fileKey);
    let v = view;
    for (const key of keys) { for (const p of ancestorsOf(tree, key)) { if (!v.expanded.has(p)) { v = expandStep(v, p).view; } } }
    setHovered(null);
    setView(v);
    setFocus(keys);
  };
  // Reveal when the focus is set or changed, and when the tab is shown with a new focus.
  const revealed = useRef<string | null>(null);
  useEffect(() => {
    if (!active || !focusInfo || revealed.current === focusInfo.id) { return; }
    revealed.current = focusInfo.id;
    revealFocus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, focusInfo?.id]);
  useEffect(() => {
    if (!intentFocus) { revealed.current = null; }
  }, [intentFocus]);

  const links = useMemo(
    () => crossLinks(graph.contracts, graph.intent, [...graph.drift.staged, ...graph.drift.broken]).toIntent,
    [graph],
  );
  const openedSub = useRef(0);
  useEffect(() => {
    if (!active || !subTarget || openedSub.current === subTarget.n) { return; }
    openedSub.current = subTarget.n;
    openSubgraph(subTarget.title, subTarget.core.map(fileKey), subTarget.extra.map(fileKey));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, subTarget?.n]);

  const revealedTarget = useRef(0);
  useEffect(() => {
    if (!active || !target || revealedTarget.current === target.n) { return; }
    revealedTarget.current = target.n;
    if (tree.contracts.has(target.id)) { reveal(target.id); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, target?.n]);

  const ctx: CanvasCtx = {
    testResults: graph.testResults,
    links: (id) => links.get(id) ?? [],
    filesUnder: (path) => filesUnder(tree, path),
    contract: (id) => tree.contracts.get(id),
    showIntent,
    intentFocus: focusInfo,
    focusIntent: setIntentFocus,
    requestOf: (id) => {
      const n = id ? graph.intent.find((x) => x.id === id) : undefined;
      const color = n ? colors.get(n.id) : undefined;
      return n && color !== undefined ? { color, title: n.title } : undefined;
    },
    spot:
      hovered && (subView ? subView.members.has(hovered) : visible.some((n) => n.key === hovered))
        ? oneHop(shownEdges, hovered)
        : null,
    subgraphCore: subView?.core ?? null,
    selected,
    expand: (path) => {
      if (!view.expanded.has(path)) { changeExpanded(new Set(view.expanded).add(path), "expand", path); }
    },
    collapse: (path) => {
      if (path !== ROOT) { changeExpanded(collapseSet(tree, view.expanded, path), "collapse", path); }
    },
    neighbors: (key) => setSelected((prev) => new Set([...prev, ...oneHop(shownEdges, key).nodes])),
    raw: (id, source) => setDrawer({ kind: "file", id, source }),
    openFunction: (id) => setDrawer({ kind: "function", id }),
    openModule: (path) => setDrawer({ kind: "module", path }),
    accept: (ids) => act("accept", ids),
    revert: (ids) => act("revert", ids),
    showStaged: () => setDrawer({ kind: "staged" }),
  };

  // Node objects depend only on layout and data, never on hover or selection.
  const computedNodes = useMemo<Array<CanvasNode>>(() => {
    if (subView) {
      return [...subView.members].map(
        (key): FileNode => ({
          id: key,
          type: "file",
          position: present(subView.positions, key, `a subgraph position for ${key}`),
          zIndex: CARD_Z,
          data: present(fileModels, key.slice(2), `a file card for ${key}`),
        }),
      );
    }
    const frameNodes: Array<FrameNode> = [...frames].map(([path, r]: [string, Rect]) => {
      const dir = dirAt(tree, path);
      const mod = present(modules, path, `a module contract for ${path}`);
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
          purpose: purposes.module(path).text ?? undefined,
        },
      };
    });
    const cardNodes = visible.flatMap((n): Array<FileNode | DirNode> => {
      const position = view.positions.get(n.key);
      if (!position) { return []; }
      if (n.kind === "file") {
        return [{ id: n.key, type: "file", position, zIndex: CARD_Z, data: present(fileModels, n.id, `a file card for ${n.id}`) }];
      }
      return [{ id: n.key, type: "dir", position, zIndex: CARD_Z, data: present(dirModels, n.path, `a folder card for ${n.path}`) }];
    });
    return [...frameNodes, ...cardNodes];
  }, [frames, visible, view.positions, tree, modules, fileModels, dirModels, purposes, subView]);

  // React Flow stores each node's measured size on the node object through onNodesChange.
  // Carry measurements over to the recomputed nodes so existing cards are not re-hidden.
  const [nodes, setNodes] = useState<Array<CanvasNode>>(computedNodes);
  useLayoutEffect(() => {
    setNodes((prev) => {
      const measured = new Map(prev.map((n) => [n.id, n.measured]));
      return computedNodes.map((n) => ({ ...n, measured: measured.get(n.id) ?? n.measured }));
    });
  }, [computedNodes]);
  const onNodesChange = useCallback(
    (changes: Array<NodeChange<CanvasNode>>) => setNodes((ns) => applyNodeChanges(changes, ns)),
    [],
  );

  /**
   * Edges lit by the selection: every edge touching a selected card on screen. Hovering a
   * card lights that card's edges instead; when the pointer leaves, these come back.
   */
  const selectedEdges = useMemo(() => {
    const onScreen = (k: string) => (subView ? subView.members.has(k) : visible.some((n) => n.key === k));
    const keys = [...selected].filter(onScreen);
    if (keys.length === 0) { return null; }
    const lit = new Set<string>();
    for (const k of keys) { for (const e of oneHop(shownEdges, k).edges) { lit.add(e); } }
    return lit;
  }, [selected, shownEdges, visible, subView]);

  const rfEdges = useMemo<Array<Edge>>(
    () =>
      shownEdges.map((e) => {
        const spotEdges = ctx.spot?.edges ?? selectedEdges;
        // In the subgraph, calls into and out of the core files are always lit.
        const lit = spotEdges ? spotEdges.has(e.key) : !!subView && (subView.core.has(e.from) || subView.core.has(e.to));
        const offFocus = !!focusInfo && !(focusInfo.nodes.has(e.from) && focusInfo.nodes.has(e.to));
        const dim = (!!spotEdges && !lit) || offFocus;
        return {
          id: e.key,
          source: e.from,
          target: e.to,
          zIndex: CARD_Z - 1,
          label: newEdgeLabel(e),
          className: ["edge", lit && "is-lit", dim && "is-dimmed", e.typeOnly && "is-type-only", e.fresh > 0 && "is-new"]
            .filter(Boolean)
            .join(" "),
          markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14 },
          style: { strokeWidth: Math.min(1 + Math.log2(e.count), 4) },
        };
      }),
    // ctx.spot is recomputed each render; key the memo on what it is derived from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shownEdges, hovered, visible, focusInfo, subView, selectedEdges],
  );

  // Frame focused nodes using layout positions (React Flow may not have measured them yet).
  useEffect(() => {
    if (!focus) { return; }
    const positions = subView?.positions ?? view.positions;
    const keys = focus === "all" ? [...positions.keys()] : focus;
    const boxes = keys.flatMap((key) => {
      const p = positions.get(key);
      if (!p) { return []; }
      const s = sizeOf(key);
      return [{ x0: p.x, y0: p.y, x1: p.x + s.width, y1: p.y + s.height }];
    });
    setFocus(null);
    if (boxes.length === 0) { return; }
    const x = Math.min(...boxes.map((b) => b.x0));
    const y = Math.min(...boxes.map((b) => b.y0));
    const rect = {
      x,
      y,
      width: Math.max(...boxes.map((b) => b.x1)) - x,
      height: Math.max(...boxes.map((b) => b.y1)) - y,
    };
    requestAnimationFrame(() => void flow.fitBounds(rect, { duration: focus === "all" ? 0 : 400, padding: 0.1 }));
  }, [focus, view.positions, subView, sizeOf, flow]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") { return; }
      if (drawer) { setDrawer(null); }
      else if (selected.size > 0) { setSelected(new Set()); }
      else if (sub) { leaveSub(); }
      else if (intentFocus) { setIntentFocus(null); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawer, selected, sub, intentFocus]);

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
            if (n.type === "frame") { return; }
            // A plain click on the card that is already the only selection opens its drawer:
            // the module contract for a folder, the contract file and source for a file.
            if (!e.shiftKey && !e.metaKey && selected.size === 1 && selected.has(n.id)) {
              if (n.type === "dir") { setDrawer({ kind: "module", path: n.data.path }); }
              else if (n.type === "file") {
                const { contract } = n.data;
                setDrawer({ kind: "file", id: contract.id, source: contract.source });
              }
              return;
            }
            setSelected((prev) => {
              if (e.shiftKey || e.metaKey) {
                const next = new Set(prev);
                if (next.has(n.id)) { next.delete(n.id); }
                else { next.add(n.id); }
                return next;
              }
              return new Set([n.id]);
            });
          }}
          onNodeDoubleClick={(_, n) => {
            if (n.type === "dir") { ctx.expand(n.data.path); }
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
              <Badge key={l.group} variant="outline" className={CHIP_CLASS[l.group] ?? CHIP_CLASS.none}>
                {l.label}
              </Badge>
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
              caller → callee function pairs the arrow stands for. Hover or select a card to highlight its callers and callees.
            </span>
          </Panel>
          <Panel position="top-left" className="toolbar">
            {subView && sub ? (
              <>
                <Button variant="outline" size="sm" onClick={leaveSub} title="Back to every file, in its folders, with these files selected (Esc)">
                  ← Whole graph
                </Button>
                <span className="subgraph-title" title={sub.title}>
                  <span className="muted">Subgraph:</span> 
                  {sub.title}
                </span>
                <label className="subgraph-option" title="Also show every file that calls into or is called by these files">
                  <input
                    type="checkbox"
                    className="accent-primary"
                    checked={sub.neighbors}
                    onChange={(e) => {
                      setSub({ ...sub, neighbors: e.target.checked });
                      setFocus("all");
                    }}
                  />
                  connected files
                </label>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    // Core files first, so the cap of 20 drops connected files before core ones.
                    const keys = [...subView.core, ...[...subView.members].filter((k) => !subView.core.has(k))];
                    discuss(keys.map((k) => k.slice(2)).slice(0, 20));
                  }}
                  title="Ask the agent about the files in this subgraph (at most 20, its own files first)"
                >
                  Discuss
                </Button>
              </>
            ) : (
              <>
                <Button variant="outline" size="sm" onClick={() => relayout(defaultExpanded(tree))}>Reset view</Button>
                <Button variant="outline" size="sm" onClick={() => relayout(view.expanded)} title="Re-run the layout for the folders that are open now">
                  Tidy layout
                </Button>
                <Button variant="outline" size="sm" onClick={() => relayout(new Set([ROOT]))}>Collapse all</Button>
                <Button variant="outline" size="sm" onClick={() => relayout(new Set(tree.dirs.keys()))}>Expand all</Button>
              </>
            )}
            <Button
              variant="outline"
              size="sm"
              className={cn(
                "staged-button",
                graph.drift.staged.length + stagedIntent > 0 &&
                  "has-staged border-(--c-add) text-(--c-add) hover:text-(--c-add) dark:border-(--c-add)",
              )}
              onClick={() => setDrawer({ kind: "staged" })}
              title="Every staged diff in the repo, including inside collapsed folders, and every proposed Intent Node"
            >
              {graph.drift.staged.length + stagedIntent} staged
              {graph.drift.broken.length > 0 && <span className="diff-broken-label"> · {graph.drift.broken.length} ✕</span>}
            </Button>
            <span className="muted">
              {subView && sub
                ? `${subView.core.size} files${sub.neighbors ? ` + ${subView.members.size - subView.core.size} connected` : ""} · ${shownEdges.length} edges`
                : `${visible.length} cards · ${edges.length} edges`}
            </span>
          </Panel>
          {focusInfo && (
            <Panel position="bottom-center" className="focus-bar" style={selected.size > 0 ? { marginBottom: 56 } : undefined}>
              {focusInfo.kind === "request" && colors.has(focusInfo.id) && (
                <span className="request-dot is-static" style={{ background: colors.get(focusInfo.id) }} />
              )}
              <span className="grow">
                <span className="muted">{focusInfo.kind}</span> <strong>{focusInfo.title}</strong>
                <span className="muted">
                  {" "}
                  ·{" "}
                  {focusInfo.diffs.size === 0
                    ? "no staged diffs"
                    : `${focusInfo.diffs.size} staged ${focusInfo.diffs.size === 1 ? "diff" : "diffs"} in ${focusInfo.files.length} ${focusInfo.files.length === 1 ? "file" : "files"}`}
                </span>
              </span>
              {focusInfo.files.length > 0 && (
                <Button variant="outline" size="sm" onClick={revealFocus} title="Open the folders down to these cards and frame them">
                  Show all
                </Button>
              )}
              {focusInfo.files.length > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => openSubgraph(focusInfo.title, focusInfo.files.map(fileKey))}
                  title="Show only these files and the files they call or are called by, laid out together"
                >
                  Subgraph
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => discuss([focusInfo.id, ...focusInfo.files].slice(0, 20))}
                title="Ask the agent about these diffs: binds the request and its files (at most 20)"
              >
                Discuss
              </Button>
              <Button variant="outline" size="icon-xs" onClick={() => setIntentFocus(null)} title="Stop highlighting (Esc)">
                ✕
              </Button>
            </Panel>
          )}
          {selected.size > 0 && (
            <Panel position="bottom-center" className="selection-bar">
              <span>
                {selected.size} selected · {selectedFiles.length} files
              </span>
              <Button variant="outline" size="sm" onClick={() => discuss(selectedFiles.slice(0, 20))} title="Ask the agent about the selected files (at most 20)">
                Discuss
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const ids = [...new Set(selectedFiles)];
                  const title = ids.length === 1 ? present(tree.contracts, ids[0], `contract ${ids[0]}`).source : `${ids.length} selected files`;
                  setSelected(new Set());
                  openSubgraph(title, ids.map(fileKey));
                }}
                title="Show only the selected files and the files they call or are called by, laid out together"
              >
                Subgraph
              </Button>
              <Button variant="outline" size="sm" onClick={() => setSelected(new Set())}>Clear</Button>
            </Panel>
          )}
        </ReactFlow>
        {drawer?.kind === "staged" && (
          <StagedPanel
            drift={graph.drift}
            newCalls={graph.newCalls ?? []}
            contracts={tree.contracts}
            accept={(ids) => act("accept", ids)}
            revert={(ids) => act("revert", ids)}
            link={link}
            reveal={reveal}
            showIntent={showIntent}
            intent={graph.intent}
            actIntent={actIntent}
            requests={new Map(graph.intent.filter((n) => n.kind === "request").map((n) => [n.id, n]))}
            activeRequest={graph.activeRequest}
            git={graph.git}
            commit={commit}
            builds={builds}
            buildActions={buildActions}
            onClose={() => setDrawer(null)}
          />
        )}
        {drawer && drawer.kind !== "staged" && (
          <Drawer
            target={drawer}
            fns={fns}
            moduleAt={(p) => modules.get(p) ?? moduleContract(tree, fns, p)}
            moduleOfFile={(source) => {
              const id = present(contractIdBySource, source, `a contract for ${source}`);
              const dirPath = present(tree.fileDir, id, `a directory for contract ${id}`);
              return present(modules, dirPath, `a module contract for ${dirPath}`);
            }}
            contractIdOf={(source) => contractIdBySource.get(source)}
            contract={(id) => tree.contracts.get(id)}
            open={setDrawer}
            onClose={() => setDrawer(null)}
            purposes={purposes}
            summarize={summarize}
          />
        )}
      </div>
    </CanvasContext.Provider>
  );
}
