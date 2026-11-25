import type { StagedDiff } from "../../src/drift.ts";
import type { AcceptedDiff, GraphPayload, IntentNode } from "../../src/server/api.ts";
import { diffLabel, diffTitle } from "./cards.tsx";
import { requestsUnder } from "./intent-tree.ts";
import { Button } from "@/components/ui/button";

export interface IntentDiffsProps {
  graph: GraphPayload;
  /** The selected Intent Node: a request, or a ticket or PRD with requests nested under it. */
  node: IntentNode;
  colors: Map<string, string>;
  actDiffs: (action: "accept" | "revert", ids: Array<string>) => void;
  showOnCanvas: (id: string) => void;
  showContract: (contractId: string) => void;
  showIntent: (id: string) => void;
  discuss: (nodes: Array<string>) => void;
  onClose: () => void;
}

type Line = { key: string; node: string; d: StagedDiff | AcceptedDiff; staged?: StagedDiff; broken?: boolean };

/** `diffLabel` for an accepted diff, which records the same fields. */
function acceptedLabel(d: AcceptedDiff): string {
  if (d.source === "agent") { return d.field === "effects_declared" ? `agent · effect · ${d.unit ?? "(file)"}` : `agent · ${d.field}`; }
  if (d.field === "exports_declared") { return "export"; }
  if (d.field === "enforced_by") { return `test · ${d.unit}`; }
  return d.unit === undefined || d.unit === "(file)" ? "effect · file" : `effect · ${d.unit}`;
}

/**
 * Every diff of the selected Intent Node, through the requests nested under it (SPEC §3.2):
 * staged and reverted diffs with Accept and Revert, then accepted ones from each request's
 * `accepted_diffs`. Grouped by request, then by file.
 */
export function IntentDiffs(props: IntentDiffsProps) {
  const { graph, node } = props;
  const reqIds = requestsUnder(graph.intent, node.id);
  const requests = graph.intent.filter((n) => reqIds.has(n.id)).sort((a, b) => (b.created ?? "").localeCompare(a.created ?? ""));
  const staged = graph.drift.staged.filter((d) => d.request && reqIds.has(d.request));
  const broken = graph.drift.broken.filter((d) => d.request && reqIds.has(d.request));
  const accepted = requests.reduce((n, r) => n + (r.acceptedDiffs?.length ?? 0), 0);
  const sources = new Map(graph.contracts.map((c) => [c.id, c.source]));
  const intentTitle = new Map(graph.intent.map((n) => [n.id, n.title]));
  const fileName = (id: string) => sources.get(id) ?? intentTitle.get(id) ?? id;

  return (
    <aside className="intent-diffs">
      <header>
        <div className="grow">
          <div className="muted small">
            {node.kind} · {requests.length} {requests.length === 1 ? "request" : "requests"}
          </div>
          <strong>{node.title}</strong>
        </div>
        <Button variant="outline" size="sm" className="text-muted-foreground" onClick={() => props.discuss([node.id])} title="Ask the agent about this node">
          Discuss
        </Button>
        <Button variant="outline" size="icon-sm" className="text-muted-foreground" onClick={props.onClose} title="Close (Esc)">
          ✕
        </Button>
      </header>
      <div className="intent-diffs-summary small">
        <span>
          {staged.length} staged · {broken.length} reverted · {accepted} accepted
        </span>
        {staged.length + broken.length > 0 && (
          <span className="intent-diffs-actions">
            <Button variant="outline" size="xs" className="text-[11px] text-muted-foreground" onClick={() => props.showOnCanvas(node.id)} title="Highlight these staged diffs on the Contract tab">
              Show on Contract →
            </Button>
            {staged.length > 0 && (
              <Button variant="outline" size="xs" className="text-[11px] text-muted-foreground" onClick={() => props.actDiffs("accept", staged.map((d) => d.id))}>
                Accept all {staged.length}
              </Button>
            )}
          </span>
        )}
      </div>
      {requests.length === 0 && <p className="muted small">No request is nested under this node, so no diffs are linked to it.</p>}
      {requests.map((r) => {
        const lines: Array<Line> = [
          ...staged.filter((d) => d.request === r.id).map((d) => ({ key: d.id, node: d.node, d, staged: d })),
          ...broken.filter((d) => d.request === r.id).map((d) => ({ key: d.id, node: d.node, d, staged: d, broken: true })),
          ...(r.acceptedDiffs ?? []).map((d, i) => ({ key: `a${i}`, node: d.node, d })),
        ];
        const byFile = new Map<string, Array<Line>>();
        for (const l of lines) { byFile.set(l.node, [...(byFile.get(l.node) ?? []), l]); }
        const files = [...byFile.entries()].sort(([a], [b]) => fileName(a).localeCompare(fileName(b)));
        return (
          <section key={r.id} className="intent-diffs-request">
            <h3>
              <span className="request-dot" style={{ background: props.colors.get(r.id) }} />
              {r.id === node.id ? (
                r.title
              ) : (
                <Button variant="link" className="h-auto p-0 [font:inherit] text-inherit hover:no-underline [&:hover_code]:text-primary [&:hover_code]:underline" onClick={() => props.showIntent(r.id)} title="Center this request">
                  {r.title}
                </Button>
              )}
              <span className="muted"> · {r.status}</span>
            </h3>
            {lines.length === 0 && <p className="muted small">No diffs.</p>}
            {files.map(([f, fileLines]) => (
              <div key={f} className="intent-diffs-file">
                {sources.has(f) ? (
                  <Button variant="link" className="h-auto p-0 [font:inherit] text-inherit hover:no-underline [&:hover_code]:text-primary [&:hover_code]:underline" onClick={() => props.showContract(f)} title="Show this file on the Contract tab">
                    <code>{fileName(f)}</code>
                  </Button>
                ) : (
                  <code>{fileName(f)}</code>
                )}
                <div className="diffs">
                  {fileLines.map((l) => {
                    const staged = l.staged;
                    return (
                      <div
                        key={l.key}
                        className={`diff-line ${l.broken ? "is-broken" : `is-${l.d.op}`}${staged ? "" : " is-accepted"}`}
                        title={"at" in l.d ? `Accepted ${l.d.at.slice(0, 16).replace("T", " ")}` : diffTitle(l.d, !!l.broken)}
                      >
                        <span className="diff-sign">{l.d.op === "add" ? "+" : "−"}</span>
                        <span className="diff-field">{"at" in l.d ? acceptedLabel(l.d) : diffLabel(l.d)}</span>
                        <span className="diff-value">{l.d.value}</span>
                        {staged ? (
                          <>
                            <Button variant="outline" size="icon-xs" className="h-[18px] w-5 flex-none text-[11px] text-muted-foreground" onClick={() => props.actDiffs("accept", [staged.id])} title="Accept: write this change into the contract">
                              ✓
                            </Button>
                            {!l.broken && (
                              <Button variant="outline" size="icon-xs" className="h-[18px] w-5 flex-none text-[11px] text-muted-foreground" onClick={() => props.actDiffs("revert", [staged.id])} title="Revert: keep the contract as it is">
                                ↺
                              </Button>
                            )}
                          </>
                        ) : (
                          <span className="muted diff-state">accepted</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </section>
        );
      })}
    </aside>
  );
}
