import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { StagedDiff } from "../../src/drift.ts";
import { OUTCOME_MARK, outcome, ranLabel, tally } from "./test-status.ts";
import type { Build, GraphPayload, IntentKind, IntentNode } from "../../src/server/api.ts";
import { IntentCanvas } from "./IntentCanvas.tsx";
import { IntentDiffs } from "./IntentDiffs.tsx";
import { CommitButton } from "./StagedPanel.tsx";
import { BuildStatus } from "./BuildStatus.tsx";
import type { BuildActions } from "./BuildStatus.tsx";
import { crossLinks, descendants, diffsUnder, nestingParents, requestColors, sectionStatus } from "./intent-tree.ts";
import type { SectionStatus } from "./intent-tree.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface IntentLayerProps {
  graph: GraphPayload;
  setActive: (id: string | null) => Promise<void>;
  setStatus: (id: string, status: "open" | "done") => Promise<void>;
  /** "+ Issue" (SPEC §3.2): write an open issue in the user's words. */
  writeIssue: (title: string, text: string) => Promise<void>;
  /** Close or reopen an issue. */
  setIssueStatus: (id: string, status: "open" | "done") => Promise<void>;
  /** Commit contract for a request (SPEC §7.5). */
  commit: (id: string) => void;
  builds: Array<Build>;
  buildActions: BuildActions;
  /** Accept or revert staged Intent Nodes. */
  actIntent: (action: "accept" | "revert", ids: Array<string>) => void;
  /** Switch to the Contract tab with this node's staged diffs highlighted. */
  showOnCanvas: (id: string) => void;
  /** Put accepted Intent Nodes back in the Staged list (SPEC §3.2). */
  unacceptIntent: (ids: Array<string>) => void;
  /** Accept or revert staged diffs, e.g. an `enforced_by` test that no longer exists. */
  actDiffs: (action: "accept" | "revert", ids: Array<string>) => void;
  /** An Intent Node to center, from a cross-layer badge (SPEC §4.1). */
  target: { id: string; n: number } | null;
  /** Switch to the Contract tab and reveal this contract's card. */
  showContract: (contractId: string) => void;
  /** Open a new Discussion about these nodes (SPEC §7.3). */
  discuss: (nodes: Array<string>) => void;
  /** Center an Intent Node on this tab. */
  showIntent: (id: string) => void;
}

/** What every card needs to render itself and its nested nodes. */
interface Ctx extends IntentLayerProps {
  diffs: Array<StagedDiff>;
  colors: Map<string, string>;
  /** Nodes nested under each node id (SPEC §3.2: by `parent`). */
  children: Map<string, Array<IntentNode>>;
  /** Whether a node's nested nodes are shown. */
  isOpen: (id: string) => boolean;
  toggle: (id: string) => void;
  /** Nodes on the path from the top level down to the target, the target last. */
  targetPath: Array<string>;
  /** Contract ids linked to each Intent Node (`intent`, `invariants`, staged diffs). */
  linkedContracts: Map<string, Set<string>>;
  /** The node whose diffs the side panel lists, or null. */
  selected: string | null;
  select: (id: string | null) => void;
}

/** An event target that is a DOM element, so it has `closest`. */
const isElement = (t: EventTarget | null): t is Element => t !== null && "closest" in t && typeof t.closest === "function";

const PLURAL: Record<IntentKind, string> = { prd: "PRDs", adr: "ADRs", ticket: "tickets", issue: "issues", invariant: "invariants", request: "requests" };

/** "3 tickets, 1 request", for a collapsed node. */
function countLine(nodes: Array<IntentNode>): string {
  const by = new Map<IntentKind, number>();
  for (const n of nodes) { by.set(n.kind, (by.get(n.kind) ?? 0) + 1); }
  return ORDER.flatMap((k) => {
    const count = by.get(k);
    return count === undefined ? [] : [`${count} ${count === 1 ? PLURAL[k].replace(/s$/, "") : PLURAL[k]}`];
  }).join(", ");
}

/** The heading number of "4.1 Layer tabs" or "11. Deviations", if any. */
const headingNumber = (h: string) => h.match(/^(\d+(?:\.\d+)*)\.?\s/)?.[1];

/** Whether a child's `section` ("4.1", "4.1.", or the full heading) names this heading. */
export function sectionMatches(heading: string, section: string): boolean {
  const s = section.trim().replace(/\.$/, "");
  return heading === section.trim() || headingNumber(heading) === s;
}

const KIND_LABEL: Record<IntentKind, string> = {
  prd: "PRDs",
  adr: "Decisions (ADRs)",
  ticket: "Tickets",
  issue: "Issues",
  invariant: "Invariants",
  request: "Requests",
};

/** Widest intent first: what the product is for, then decisions, then work items and asks. */
const ORDER: Array<IntentKind> = ["prd", "adr", "ticket", "issue", "invariant", "request"];

/**
 * The Intent tab (SPEC §4.1): every Intent Node by kind, for reading. Requests show the
 * staged diffs linked to them; other nodes show the Contract Nodes whose `intent` lists
 * them; a node with a `source` doc shows that doc's outline. Requests are started from
 * the top bar, not here.
 */
export function IntentLayer(props: IntentLayerProps) {
  const { graph } = props;
  const diffs = [...graph.drift.staged, ...graph.drift.broken];
  const parents = nestingParents(graph.intent);
  const children = new Map<string, Array<IntentNode>>();
  for (const n of graph.intent) {
    const p = parents.get(n.id);
    if (p) { children.set(p, [...(children.get(p) ?? []), n]); }
  }
  for (const list of children.values()) { list.sort(byOrder(graph.activeRequest)); }
  // Nested nodes are hidden until their parent is opened, except staged ones, which open their parents.
  const [flipped, setFlipped] = useState<Set<string>>(new Set());
  const openByDefault = (id: string) => descendants(children, id).some((n) => n.staged);
  const targetPath: Array<string> = [];
  for (let id = props.target?.id; id; id = parents.get(id)) { targetPath.unshift(id); }
  // Open every node above the target, then center it and flash it.
  useEffect(() => {
    if (!props.target) { return; }
    setFlipped((f) => {
      const n = new Set(f);
      for (const id of targetPath.slice(0, -1)) { if (openByDefault(id) === n.has(id)) { if (n.has(id)) { n.delete(id); } else { n.add(id); } } }
      return n;
    });
    const id = props.target.id;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = document.querySelector(`[data-intent="${CSS.escape(id)}"]`);
        if (!el) { return; }
        el.scrollIntoView({ block: "center", behavior: "smooth" });
        el.classList.remove("is-target");
        if ("offsetWidth" in el) { void el.offsetWidth; }
        el.classList.add("is-target");
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.target?.n]);
  const [selected, setSelected] = useState<string | null>(null);
  // List or canvas (SPEC §4.1), remembered per browser.
  const [view, setView] = useState<"list" | "canvas">(() => {
    try {
      return localStorage.getItem("patchbay.intentView") === "canvas" ? "canvas" : "list";
    } catch {
      return "list";
    }
  });
  const changeView = (v: "list" | "canvas") => {
    setView(v);
    try {
      localStorage.setItem("patchbay.intentView", v);
    } catch {
      // Storage blocked: the choice lasts until reload.
    }
  };
  const [writingIssue, setWritingIssue] = useState(false);
  const viewSwitch = (
    <div className="intent-view-switch">
      {(["list", "canvas"] as const).map((v) => (
        <Button
          key={v}
          variant="ghost"
          size="xs"
          aria-pressed={view === v}
          className={cn("text-muted-foreground", view === v && "bg-muted text-foreground hover:bg-muted")}
          onClick={() => changeView(v)}
        >
          {v === "list" ? "List" : "Canvas"}
        </Button>
      ))}
    </div>
  );
  useEffect(() => {
    if (!selected) { return; }
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSelected(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected]);
  const selectedNode = selected ? graph.intent.find((n) => n.id === selected) : undefined;
  const ctx: Ctx = {
    selected,
    select: setSelected,
    targetPath,
    linkedContracts: crossLinks(graph.contracts, graph.intent, diffs).toContract,
    ...props,
    diffs,
    colors: requestColors(graph.intent),
    children,
    isOpen: (id) => openByDefault(id) !== flipped.has(id),
    toggle: (id) =>
      setFlipped((f) => {
        const n = new Set(f);
        if (n.has(id)) { n.delete(id); }
        else { n.add(id); }
        return n;
      }),
  };

  const top = graph.intent.filter((n) => !parents.get(n.id));
  const byKind = new Map<IntentKind, Array<IntentNode>>();
  for (const n of top) { byKind.set(n.kind, [...(byKind.get(n.kind) ?? []), n]); }
  for (const list of byKind.values()) { list.sort(byOrder(graph.activeRequest)); }
  const unlinked = diffs.filter((d) => !d.request).length;

  const panel = selectedNode && (
    <IntentDiffs
      graph={graph}
      node={selectedNode}
      colors={ctx.colors}
      actDiffs={props.actDiffs}
      showOnCanvas={props.showOnCanvas}
      showContract={props.showContract}
      showIntent={props.showIntent}
      discuss={props.discuss}
      onClose={() => setSelected(null)}
    />
  );
  if (view === "canvas") {
    return (
      <div className={`intent-layout is-canvas${selectedNode ? " has-panel" : ""}`}>
        <div className="intent-canvas-wrap">
          {viewSwitch}
          <IntentCanvas graph={graph} diffs={diffs} colors={ctx.colors} selected={selected} select={setSelected} />
        </div>
        {panel}
      </div>
    );
  }

  return (
    <div className={`intent-layout${selectedNode ? " has-panel" : ""}`}>
    <div className="intent-layer">
      <div className="intent-top">
        {viewSwitch}
        <Button variant="outline" size="xs" onClick={() => setWritingIssue((w) => !w)} title="Record a problem you noticed, without choosing how to solve it">
          + Issue
        </Button>
      </div>
      {writingIssue && <NewIssue write={props.writeIssue} close={() => setWritingIssue(false)} />}
      {graph.intentErrors.map((e) => (
        <p key={e.file + e.message} className="warn small">
          <code>{e.file}</code>: {e.message}
        </p>
      ))}
      {graph.intent.length === 0 && (
        <p className="muted">
          No Intent Nodes yet. Start a request from the top bar when you ask for a change, or add ADRs, PRDs and tickets as{" "}
          <code>.topology/intent/&lt;id&gt;.&lt;kind&gt;.md</code>. A node with <code>source: SPEC.md</code> stands for an existing doc.
        </p>
      )}
      {ORDER.map((kind) => {
        const nodes = byKind.get(kind) ?? [];
        if (nodes.length === 0) { return null; }
        return (
          <section key={kind} className="intent-section">
            <h2>
              {KIND_LABEL[kind]} <span className="muted">· {nodes.length}</span>
            </h2>
            <div className={nodes.some((n) => n.source) ? "intent-docs" : "intent-grid"}>
              {nodes.map((n) => (
                <Branch key={n.id} node={n} ctx={ctx} />
              ))}
            </div>
          </section>
        );
      })}
      {unlinked > 0 && graph.intent.some((n) => n.kind === "request") && (
        <p className="muted small">{unlinked} staged diffs are not linked to a request: they were first seen while none was active.</p>
      )}
    </div>
    {panel}
    </div>
  );
}

/** Active request first, then staged, then open before done, then newest. */
const byOrder = (active: string | null) => (a: IntentNode, b: IntentNode) => {
  if (a.id === active) { return -1; }
  if (b.id === active) { return 1; }
  if (!!a.staged !== !!b.staged) { return a.staged ? -1 : 1; }
  if (a.status !== b.status) { return a.status === "open" ? -1 : 1; }
  return (b.created ?? "").localeCompare(a.created ?? "") || a.title.localeCompare(b.title);
};

/** One node's card, plus its nested nodes when opened, the way a folder holds its files. */
function Branch({ node, ctx }: { node: IntentNode; ctx: Ctx }) {
  const all = ctx.children.get(node.id) ?? [];
  // A doc's children with a matching `section` are shown under that heading instead.
  const loose = node.source ? all.filter((c) => !c.section || !sectionOf(node, c)) : all;
  const open = ctx.isOpen(node.id);
  const staged = loose.flatMap((c) => [c, ...descendants(ctx.children, c.id)]).filter((n) => n.staged).length;
  const linked = diffsUnder(ctx.graph.intent, ctx.diffs, node.id);
  return (
    <div className={`intent-branch${open && loose.length ? " is-open" : ""}`} data-intent={node.id}>
      <div
        className={`intent-select${ctx.selected === node.id ? " is-selected" : ""}`}
        onClick={(e) => {
          // Buttons and links keep their own clicks; the rest of the card selects it. A nested card stops the click, so its parent is not selected too.
          if (isElement(e.target) && e.target.closest("button, a, input, textarea, summary")) { return; }
          e.stopPropagation();
          ctx.select(ctx.selected === node.id ? null : node.id);
        }}
        title={ctx.selected === node.id ? undefined : "Click to list this node's diffs"}
      >
        <NodeCard node={node} ctx={ctx} />
      </div>
      {(loose.length > 0 || linked.length > 0) && (
        <div className="intent-branch-actions">
          {loose.length > 0 && (
            <Button variant="outline" size="xs" className="intent-toggle" onClick={() => ctx.toggle(node.id)} title={open ? "Hide nested nodes" : "Show nested nodes"}>
              {open ? "▾" : "▸"} {countLine(loose)}
              {staged > 0 && <span className="staged-note"> · {staged} staged</span>}
            </Button>
          )}
          {linked.length > 0 && (
            <Button
              variant="outline"
              size="xs"
              className="intent-toggle"
              onClick={() => ctx.showOnCanvas(node.id)}
              title={
                node.kind === "request"
                  ? "Highlight this request's staged diffs on the Contract tab"
                  : "Highlight the staged diffs of every request nested under this node on the Contract tab"
              }
            >
              {node.kind === "request" && <span className="request-dot is-static" style={{ background: ctx.colors.get(node.id) }} />} Show{" "}
              {linked.length} staged {linked.length === 1 ? "diff" : "diffs"} on Contract →
            </Button>
          )}
        </div>
      )}
      {open && loose.length > 0 && (
        <div className="intent-children">
          {loose.map((c) => (
            <Branch key={c.id} node={c} ctx={ctx} />
          ))}
        </div>
      )}
    </div>
  );
}

/** The heading of `doc` that `child.section` names, if any. */
function sectionOf(doc: IntentNode, child: IntentNode): string | undefined {
  const section = child.section;
  if (!section) { return undefined; }
  return sections(doc.body, doc.title).find((p) => sectionMatches(p.heading, section))?.heading;
}

function NodeCard({ node, ctx }: { node: IntentNode; ctx: Ctx }) {
  const card =
    node.kind === "request" ? (
      <RequestCard {...ctx} node={node} diffs={ctx.diffs.filter((d) => d.request === node.id)} />
    ) : node.source ? (
      <DocCard node={node} ctx={ctx} />
    ) : (
      <IntentCard node={node} ctx={ctx} />
    );
  if (!node.staged) {
    if (node.kind === "request" || (!node.request && !node.accepted)) { return card; }
    const built = (ctx.children.get(node.id) ?? []).filter((c) => !c.staged);
    const linked = ctx.graph.contracts.filter((c) => c.intent?.includes(node.id)).length;
    const blocker = built.length
      ? `Built on by ${built.map((c) => c.title).join(", ")}`
      : linked
        ? `Listed in the intent of ${linked} Contract Nodes`
        : undefined;
    return (
      <div className="intent-accepted">
        {card}
        <div className="intent-accepted-bar">
          <Button
            variant="outline"
            size="xs"
            disabled={!!blocker}
            onClick={() => ctx.unacceptIntent([node.id])}
            title={
              blocker
                ? `${blocker}, so it can no longer be undone. Git history shows what was built from it.`
                : "Nothing is built on this yet: put it back in the Staged list, where Revert deletes it"
            }
          >
            Undo accept
          </Button>
        </div>
      </div>
    );
  }
  const req = node.request && ctx.graph.intent.find((n) => n.id === node.request);
  return (
    <div className="intent-staged">
      <div className="intent-staged-bar">
        <span className="grow">
          Staged{req ? <> · from request <strong>{req.title}</strong></> : ""}
        </span>
        <Button variant="outline" size="xs" onClick={() => ctx.actIntent("accept", [node.id])} title="Keep this Intent Node">
          Accept
        </Button>
        <Button variant="outline" size="xs" onClick={() => ctx.actIntent("revert", [node.id])} title="Delete this Intent Node and staged nodes under it">
          Revert
        </Button>
      </div>
      {card}
    </div>
  );
}

/** A Contract Node's source path; clicking it reveals the card on the Contract tab (SPEC §4.1). */
function FileLink({ id, source, show }: { id: string; source?: string; show: (id: string) => void }) {
  if (!source) { return <code>{id}</code>; }
  return (
    <button type="button" className="file-link" onClick={() => show(id)} title="Show this file on the Contract tab">
      <code>{source}</code>
    </button>
  );
}

function RequestCard({ node, diffs, graph, setActive, setStatus, showContract, commit, builds, buildActions }: { node: IntentNode; diffs: Array<StagedDiff> } & IntentLayerProps) {
  const active = graph.activeRequest === node.id;
  const sources = new Map(graph.contracts.map((c) => [c.id, c.source]));
  const files = [...new Set(diffs.map((d) => d.node))].sort((a, b) => (sources.get(a) ?? a).localeCompare(sources.get(b) ?? b));
  return (
    <article className={`intent-card is-request${active ? " is-active" : ""}${node.status === "done" ? " is-done" : ""}`}>
      <header>
        <strong>{node.title}</strong>
        <span className="intent-chips">
          {active && (
            <Badge variant="outline" className={cn("text-muted-foreground", active && "border-primary text-primary")}>
              active
            </Badge>
          )}
          <Badge variant="outline" className="text-muted-foreground">
            {node.status}
          </Badge>
        </span>
      </header>
      <div className="muted small">
        {node.created?.slice(0, 16).replace("T", " ")} · <code>{node.id}</code>
      </div>
      {node.body && <p className="intent-body">{node.body}</p>}
      <div className="small">
        {diffs.length === 0 ? (
          <span className="muted">No staged diffs linked.</span>
        ) : (
          <>
            {diffs.length} staged diffs in {files.length} files
            <ul className="intent-files">
              {files.slice(0, 8).map((f) => (
                <li key={f}>
                  <FileLink id={f} source={sources.get(f)} show={showContract} />
                </li>
              ))}
              {files.length > 8 && <li className="muted">+{files.length - 8} more</li>}
            </ul>
          </>
        )}
      </div>
      <div className="intent-actions">
        {node.status === "open" &&
          (active ? (
            <Button variant="outline" size="sm" onClick={() => void setActive(null)} title="Stop linking new diffs to this request">
              Stop
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={() => void setActive(node.id)} title="Link diffs first seen from now on to this request">
              Make active
            </Button>
          ))}
        {graph.git && <CommitButton request={node.id} intent={graph.intent} staged={graph.drift.staged} builds={builds} commit={commit} />}
        <Button variant="outline" size="sm" onClick={() => void setStatus(node.id, node.status === "done" ? "open" : "done")}>
          {node.status === "done" ? "Reopen" : "Mark done"}
        </Button>
      </div>
      {graph.git && <BuildStatus request={node.id} intent={graph.intent} staged={graph.drift.staged} builds={builds} actions={buildActions} />}
    </article>
  );
}

interface Section {
  depth: number;
  heading: string;
  text: string;
}

/** Split Markdown into `#` to `####` sections. Text before the first heading goes under the doc's title. */
function sections(md: string, title: string): Array<Section> {
  const out: Array<Section> = [{ depth: 1, heading: title, text: "" }];
  let current = out[0];
  let fence = false;
  for (const line of md.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; }
    const h = !fence && line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      current = { depth: h[1].length, heading: h[2].trim(), text: "" };
      out.push(current);
    }
    else { current.text += line + "\n"; }
  }
  return out.flatMap((s, i) => (i > 0 || s.text.trim() ? [{ ...s, text: s.text.trim() }] : []));
}

const STATUS_LABEL: Record<SectionStatus, string> = { built: "built", partly: "partly built", "not-built": "not built" };

/**
 * An Intent Node that stands for an existing doc: the doc's outline, each section opened in
 * place, with each section's status line (SPEC §3.2) as a badge beside its heading.
 */
function DocCard({ node, ctx }: { node: IntentNode; ctx: Ctx }) {
  const [open, setOpen] = useState<Set<number>>(new Set());
  const parts = sections(node.body, node.title);
  const statuses = parts.map((p) => sectionStatus(p.text));
  const tally = (["built", "partly", "not-built"] as const).flatMap((st) => {
    const n = statuses.filter((x) => x?.status === st).length;
    return n > 0 ? [[st, n] as const] : [];
  });
  const kids = (ctx.children.get(node.id) ?? []).filter((c): c is IntentNode & { section: string } => !!c.section);
  const under = (heading: string) => kids.filter((c) => sectionMatches(heading, c.section));
  const toggle = (i: number) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(i)) { n.delete(i); }
      else { n.add(i); }
      return n;
    });
  const linked = ctx.linkedContracts.get(node.id)?.size ?? 0;
  const targetKid = kids.find((c) => ctx.targetPath.includes(c.id));
  useEffect(() => {
    if (!targetKid) { return; }
    const i = parts.findIndex((p) => sectionMatches(p.heading, targetKid.section));
    if (i >= 0) { setOpen((o) => new Set(o).add(i)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.target?.n]);
  return (
    <article className="intent-card is-doc">
      <header>
        <strong>{node.title}</strong>
        <span className="intent-chips">
          <Badge variant="outline" className="text-muted-foreground">
            {node.kind}
          </Badge>
        </span>
      </header>
      <div className="muted small">
        <code>{node.source}</code> · <code>{node.id}</code> · {parts.length} sections
        {linked > 0 && ` · linked to ${linked} files`}
        {kids.length > 0 && (
          <span className={kids.some((c) => c.staged) ? "staged-note" : undefined}>
            {" "}
            · {countLine(kids)} under its sections{kids.some((c) => c.staged) && `, ${kids.filter((c) => c.staged).length} staged`}
          </span>
        )}
      </div>
      {tally.length > 0 && (
        <div className="small doc-status-tally">
          {tally.map(([st, n]) => (
            <span key={st} className={`section-status is-${st}`}>
              {n} {STATUS_LABEL[st]}
            </span>
          ))}
        </div>
      )}
      {node.purpose && <p className="intent-body">{node.purpose}</p>}
      <ol className="doc-outline">
        {parts.map((p, i) => {
          if (p.depth === 1 && i === 0 && !p.text) { return null; }
          const here = under(p.heading);
          const staged = here.filter((c) => c.staged).length;
          return (
            <li key={i} className={`depth-${p.depth}${open.has(i) ? " is-open" : ""}`}>
              <Button
                variant="ghost"
                size="xs"
                className={cn(
                  "h-auto min-h-6 w-full justify-start py-0.5 pr-1 pl-1 text-left text-[12.5px] whitespace-normal disabled:opacity-60",
                  p.depth < 3 && "font-semibold",
                  p.depth === 3 && "pl-4 font-normal",
                  p.depth === 4 && "pl-7 font-normal",
                  open.has(i) && "text-primary",
                )}
                onClick={() => toggle(i)}
                disabled={!p.text && here.length === 0}
                title={p.text || here.length ? undefined : "Empty section"}
              >
                <Markdown allowedElements={["code", "strong", "em"]} unwrapDisallowed>
                  {/* "11. Deviations" would parse as a numbered list and lose its number. */}
                  {p.heading.replace(/^(\d+)\.(\s)/, String.raw`$1\.$2`)}
                </Markdown>
                {statuses[i] && (
                  <span className={`section-status is-${statuses[i].status}`} title={statuses[i].note || undefined}>
                    {STATUS_LABEL[statuses[i].status]}
                  </span>
                )}
                {here.length > 0 && (
                  <span className={`section-count${staged ? " has-staged" : ""}`}>
                    {countLine(here)}
                    {staged > 0 && ` · ${staged} staged`}
                  </span>
                )}
              </Button>
              {open.has(i) && (
                <>
                  {p.text && (
                    <div className="doc-text markdown">
                      <Markdown remarkPlugins={[remarkGfm]}>{p.text}</Markdown>
                    </div>
                  )}
                  {here.length > 0 && (
                    <div className="intent-children in-section">
                      {here.map((c) => (
                        <Branch key={c.id} node={c} ctx={ctx} />
                      ))}
                    </div>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ol>
    </article>
  );
}

/** "+ Issue": a title and the user's words; writes an open issue that is not staged. */
function NewIssue({ write, close }: { write: (title: string, text: string) => Promise<void>; close: () => void }) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    if (!title.trim() || busy) { return; }
    setBusy(true);
    setError(null);
    write(title.trim(), text)
      .then(close)
      .catch((error_: unknown) => setError(error_ instanceof Error ? error_.message : String(error_)))
      .finally(() => setBusy(false));
  };
  return (
    <form
      className="new-issue"
      onKeyDown={(e) => e.key === "Escape" && close()}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Issue: name the problem" />
      <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} placeholder="What is wrong, where you saw it, what is unclear (Markdown, optional)" />
      {error && <p className="warn small">{error}</p>}
      <div className="new-issue-actions">
        <Button variant="ghost" size="sm" type="button" onClick={close}>
          Cancel
        </Button>
        <Button size="sm" type="submit" disabled={busy || !title.trim()} title="Write an open issue under .topology/intent/">
          Record issue
        </Button>
      </div>
    </form>
  );
}

function IntentCard({ node, ctx }: { node: IntentNode; ctx: Ctx }) {
  const { graph } = ctx;
  const sources = new Map(graph.contracts.map((c) => [c.id, c.source]));
  // Requests list their files under their staged diffs; this card is for other kinds.
  const linked = [...(ctx.linkedContracts.get(node.id) ?? [])]
    .flatMap((id) => {
      const source = sources.get(id);
      return source === undefined ? [] : [{ id, source }];
    })
    .sort((a, b) => a.source.localeCompare(b.source))
    .map((l) => l.id);
  const tests = new Set(graph.tests);
  const missing = (inv: string, test: string) =>
    ctx.diffs.find((d) => d.field === "enforced_by" && d.node === node.id && d.unit === inv && d.value === test);
  return (
    <article className={cn("intent-card", node.kind === "issue" && node.status === "done" && "is-done")}>
      <header>
        <strong>{node.title}</strong>
        <Badge variant="outline" className="text-muted-foreground">
          {node.kind}
        </Badge>
        {node.kind === "issue" && (
          <>
            <span className="muted small">{node.status}</span>
            {!node.staged && (
              <Button
                variant="outline"
                size="xs"
                onClick={() => void ctx.setIssueStatus(node.id, node.status === "done" ? "open" : "done")}
                title={node.status === "done" ? "Reopen this issue" : "Mark this issue done: solved, or no longer a problem"}
              >
                {node.status === "done" ? "Reopen" : "Close"}
              </Button>
            )}
          </>
        )}
      </header>
      <div className="muted small">
        <code>{node.id}</code>
        {node.parent && (
          <>
            {" "}
            · from <code>{node.parent}</code>
          </>
        )}
      </div>
      {node.purpose && <p className="intent-body">{node.purpose}</p>}
      {node.kind === "issue" && node.body && (
        <div className="intent-body markdown small">
          <Markdown remarkPlugins={[remarkGfm]}>{node.body}</Markdown>
        </div>
      )}
      {node.chosen && (
        <p className="small">
          <span className="muted">Chosen:</span> {node.chosen}
        </p>
      )}
      {node.rejected.length > 0 && (
        <ul className="small intent-rejected">
          {node.rejected.map((r) => (
            <li key={r}>
              <span className="muted">Rejected:</span> {r}
            </li>
          ))}
        </ul>
      )}
      {node.invariants.map((inv) => (
        <div key={inv.id} className="small intent-invariant">
          <code>{inv.id}</code> {inv.rule}{" "}
          {inv.enforced_by.length === 0 ? (
            <span className="warn">unenforced</span>
          ) : (
            <span className="muted">
              · {inv.enforced_by.filter((t) => tests.has(t)).length}/{inv.enforced_by.length} tests found
              {graph.testResults && (() => {
                const { counts } = tally(graph.testResults, inv.enforced_by);
                return ` · ${counts.passed} passed${counts.failed ? `, ${counts.failed} failed` : ""}`;
              })()}
            </span>
          )}
          {inv.enforced_by.length > 0 && (
            <ul className="intent-tests">
              {inv.enforced_by.map((t) => {
                const d = missing(inv.id, t);
                return (
                  <li key={t} className={d ? "is-missing" : `test-${outcome(graph.testResults, t).replace(" ", "-")}`}>
                    {!d && (
                      <span className="test-mark" title={`${outcome(graph.testResults, t)}. ${ranLabel(graph.testResults)}`}>
                        {OUTCOME_MARK[outcome(graph.testResults, t)]}
                      </span>
                    )}{" "}
                    <code title={graph.testResults?.results[t]?.message}>{t}</code>
                    {d && (
                      <>
                        {" "}
                        <span className="warn" title={d.candidates?.length ? `Same file, not listed: ${d.candidates.join("; ")}` : undefined}>
                          {graph.drift.broken.includes(d) ? "missing, kept" : "no test has this id"}
                        </span>{" "}
                        <Button variant="outline" size="xs" onClick={() => ctx.actDiffs("accept", [d.id])} title="Remove this test from enforced_by">
                          Remove
                        </Button>
                        {!graph.drift.broken.includes(d) && (
                          <Button variant="outline" size="xs" onClick={() => ctx.actDiffs("revert", [d.id])} title="Keep it listed: the invariant stays broken">
                            Keep
                          </Button>
                        )}
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ))}
      {node.drop_dead && (
        <p className="small">
          <span className="muted">Revisit if:</span> {node.drop_dead}
        </p>
      )}
      <div className="small">
        {linked.length === 0 ? (
          <span className="muted">No Contract Node lists this in its intent or invariants.</span>
        ) : (
          <>
            Linked to {linked.length} files
            <ul className="intent-files">
              {linked.map((f) => (
                <li key={f}>
                  <FileLink id={f} source={sources.get(f)} show={ctx.showContract} />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </article>
  );
}
