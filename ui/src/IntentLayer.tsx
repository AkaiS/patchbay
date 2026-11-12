import { useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { StagedDiff } from "../../src/drift.ts";
import type { GraphPayload, IntentKind, IntentNode } from "../../src/server/api.ts";

export interface IntentLayerProps {
  graph: GraphPayload;
  setActive(id: string | null): Promise<void>;
  setStatus(id: string, status: "open" | "done"): Promise<void>;
}

const KIND_LABEL: Record<IntentKind, string> = {
  prd: "PRDs",
  adr: "Decisions (ADRs)",
  ticket: "Tickets",
  invariant: "Invariants",
  request: "Requests",
};

/** Widest intent first: what the product is for, then decisions, then work items and asks. */
const ORDER: IntentKind[] = ["prd", "adr", "ticket", "invariant", "request"];

/**
 * The Intent tab (SPEC §4.1): every Intent Node by kind, for reading. Requests show the
 * staged diffs linked to them; other nodes show the Contract Nodes whose `intent` lists
 * them; a node with a `source` doc shows that doc's outline. Requests are started from
 * the top bar, not here.
 */
export function IntentLayer(props: IntentLayerProps) {
  const { graph } = props;
  const diffs = [...graph.drift.staged, ...graph.drift.broken];
  const byKind = new Map<IntentKind, IntentNode[]>();
  for (const n of graph.intent) byKind.set(n.kind, [...(byKind.get(n.kind) ?? []), n]);
  const requests = (byKind.get("request") ?? []).sort((a, b) => {
    if (a.id === graph.activeRequest) return -1;
    if (b.id === graph.activeRequest) return 1;
    if (a.status !== b.status) return a.status === "open" ? -1 : 1;
    return (b.created ?? "").localeCompare(a.created ?? "");
  });
  byKind.set("request", requests);
  const unlinked = diffs.filter((d) => !d.request).length;

  return (
    <div className="intent-layer">
      {graph.intentErrors.map((e) => (
        <p key={e.file} className="warn small">
          Could not read <code>{e.file}</code>: {e.message}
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
        if (nodes.length === 0) return null;
        return (
          <section key={kind} className="intent-section">
            <h2>
              {KIND_LABEL[kind]} <span className="muted">· {nodes.length}</span>
            </h2>
            <div className={nodes.some((n) => n.source) ? "intent-docs" : "intent-grid"}>
              {nodes.map((n) =>
                kind === "request" ? (
                  <RequestCard key={n.id} node={n} diffs={diffs.filter((d) => d.request === n.id)} {...props} />
                ) : n.source ? (
                  <DocCard key={n.id} node={n} graph={graph} />
                ) : (
                  <IntentCard key={n.id} node={n} graph={graph} />
                ),
              )}
            </div>
          </section>
        );
      })}
      {unlinked > 0 && graph.intent.some((n) => n.kind === "request") && (
        <p className="muted small">{unlinked} staged diffs are not linked to a request: they were first seen while none was active.</p>
      )}
    </div>
  );
}

function RequestCard({ node, diffs, graph, setActive, setStatus }: { node: IntentNode; diffs: StagedDiff[]; graph: GraphPayload } & IntentLayerProps) {
  const active = graph.activeRequest === node.id;
  const sources = new Map(graph.contracts.map((c) => [c.id, c.source]));
  const files = [...new Set(diffs.map((d) => sources.get(d.node) ?? d.node))].sort();
  return (
    <article className={`intent-card is-request${active ? " is-active" : ""}${node.status === "done" ? " is-done" : ""}`}>
      <header>
        <strong>{node.title}</strong>
        <span className="intent-chips">
          {active && <span className="chip is-active">active</span>}
          <span className="chip">{node.status}</span>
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
                  <code>{f}</code>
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
            <button className="ghost" onClick={() => void setActive(null)} title="Stop linking new diffs to this request">
              Stop
            </button>
          ) : (
            <button className="ghost" onClick={() => void setActive(node.id)} title="Link diffs first seen from now on to this request">
              Make active
            </button>
          ))}
        <button className="ghost" onClick={() => void setStatus(node.id, node.status === "done" ? "open" : "done")}>
          {node.status === "done" ? "Reopen" : "Mark done"}
        </button>
      </div>
    </article>
  );
}

interface Section {
  depth: number;
  heading: string;
  text: string;
}

/** Split Markdown into `#`, `##` and `###` sections. Text before the first heading goes under the doc's title. */
function sections(md: string, title: string): Section[] {
  const out: Section[] = [{ depth: 1, heading: title, text: "" }];
  let fence = false;
  for (const line of md.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const h = !fence && line.match(/^(#{1,3})\s+(.*)$/);
    if (h) out.push({ depth: h[1].length, heading: h[2].trim(), text: "" });
    else out[out.length - 1].text += line + "\n";
  }
  return out.filter((s, i) => i > 0 || s.text.trim()).map((s) => ({ ...s, text: s.text.trim() }));
}

/** An Intent Node that stands for an existing doc: the doc's outline, each section opened in place. */
function DocCard({ node, graph }: { node: IntentNode; graph: GraphPayload }) {
  const [open, setOpen] = useState<Set<number>>(new Set());
  const parts = sections(node.body, node.title);
  const toggle = (i: number) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });
  const linked = graph.contracts.filter((c) => c.intent?.includes(node.id)).length;
  return (
    <article className="intent-card is-doc">
      <header>
        <strong>{node.title}</strong>
        <span className="intent-chips">
          <span className="chip">{node.kind}</span>
        </span>
      </header>
      <div className="muted small">
        <code>{node.source}</code> · <code>{node.id}</code> · {parts.length} sections
        {linked > 0 && ` · intent of ${linked} files`}
      </div>
      {node.purpose && <p className="intent-body">{node.purpose}</p>}
      <ol className="doc-outline">
        {parts.map((p, i) =>
          p.depth === 1 && i === 0 && !p.text ? null : (
            <li key={i} className={`depth-${p.depth}${open.has(i) ? " is-open" : ""}`}>
              <button className="ghost" onClick={() => toggle(i)} disabled={!p.text} title={p.text ? undefined : "Empty section"}>
                <Markdown allowedElements={["code", "strong", "em"]} unwrapDisallowed>
                  {/* "11. Deviations" would parse as a numbered list and lose its number. */}
                  {p.heading.replace(/^(\d+)\.(\s)/, "$1\\.$2")}
                </Markdown>
              </button>
              {open.has(i) && (
                <div className="doc-text markdown">
                  <Markdown remarkPlugins={[remarkGfm]}>{p.text}</Markdown>
                </div>
              )}
            </li>
          ),
        )}
      </ol>
    </article>
  );
}

function IntentCard({ node, graph }: { node: IntentNode; graph: GraphPayload }) {
  const linked = graph.contracts.filter((c) => c.intent?.includes(node.id)).map((c) => c.source);
  const tests = new Set(graph.contracts.flatMap((c) => c.derived.tests));
  return (
    <article className="intent-card">
      <header>
        <strong>{node.title}</strong>
        <span className="chip">{node.kind}</span>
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
            </span>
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
          <span className="muted">No Contract Node lists this in its intent.</span>
        ) : (
          <>
            Intent of {linked.length} files
            <ul className="intent-files">
              {linked.map((f) => (
                <li key={f}>
                  <code>{f}</code>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </article>
  );
}
