import type { Drift, StagedDiff } from "../../src/drift.ts";
import type { ContractDoc, IntentNode } from "../../src/server/api.ts";
import { diffLabel } from "./cards.tsx";

export interface StagedPanelProps {
  drift: Drift;
  contracts: Map<string, ContractDoc>;
  accept(ids: string[]): void;
  revert(ids: string[]): void;
  /** Expand the folders down to a contract's card, select it and frame it. */
  reveal(contractId: string): void;
  /** Requests by id, to group diffs by the request that caused them. */
  requests: Map<string, IntentNode>;
  activeRequest: string | null;
  onClose(): void;
}


/** `a/b.ts#fn` -> `fn`; call sites (`Date.now() at a/b.ts:13`) stay as they are. */
const shortName = (step: string) => (step.includes("#") ? step.slice(step.lastIndexOf("#") + 1) : step);

function Line({ d, broken, props }: { d: StagedDiff; broken: boolean; props: StagedPanelProps }) {
  return (
    <>
      <div className={`diff-line is-${d.op}${broken ? " is-broken" : ""}`} title={d.cause ? d.cause.path.join(" → ") : undefined}>
        <span className="diff-sign">{broken ? "✕" : d.op === "add" ? "+" : "−"}</span>
        <span className="diff-field">{diffLabel(d)}</span>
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
    if (d.field !== "effects_declared") continue;
    if (d.op === "add" && !d.cause) continue;
    const key = d.op === "add" ? `+|${d.value}|${d.cause!.site}` : `-|${d.value}`;
    if (!groups.has(key)) groups.set(key, { key, op: d.op, effect: d.value, site: d.cause?.site, diffs: [] });
    groups.get(key)!.diffs.push(d);
  }
  return [...groups.values()].filter((g) => g.diffs.length > 1).sort((a, b) => b.diffs.length - a.diffs.length);
}

/** Cause groups, then one section per Contract Node, for one request's diffs. */
function DiffSections({ staged, broken, props }: { staged: StagedDiff[]; broken: StagedDiff[]; props: StagedPanelProps }) {
  const nodes = [...new Set([...staged, ...broken].map((d) => d.node))].sort((a, b) =>
    (props.contracts.get(a)?.source ?? a).localeCompare(props.contracts.get(b)?.source ?? b),
  );
  return (
    <>
      {causeGroups(staged).map((g) => (
        <section key={g.key} className={`staged-group cause-group is-${g.op}`}>
          <div className="staged-group-head">
            {g.op === "add" ? (
              <span className="grow">
                <span className="diff-sign is-add">+</span> <strong>{g.effect}</strong> in {g.diffs.length} places, caused by{" "}
                <code title={g.site}>{g.site}</code>
              </span>
            ) : (
              <span className="grow">
                <span className="diff-sign is-remove">−</span> <strong>{g.effect}</strong>: {g.diffs.length} functions no longer
                reach it
              </span>
            )}
            <button className="ghost" onClick={() => props.accept(g.diffs.map((d) => d.id))} title="Accept every diff in this group">
              Accept all {g.diffs.length}
            </button>
            <button className="ghost" onClick={() => props.revert(g.diffs.map((d) => d.id))} title="Revert every diff: the contracts stay as they are">
              Revert all
            </button>
          </div>
        </section>
      ))}
      {nodes.map((node) => {
        const s = staged.filter((d) => d.node === node);
        const b = broken.filter((d) => d.node === node);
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
              {s.length > 1 && (
                <button className="ghost" onClick={() => props.accept(s.map((d) => d.id))}>
                  Accept all
                </button>
              )}
            </div>
            <div className="diffs">
              {s.map((d) => (
                <Line key={d.id} d={d} broken={false} props={props} />
              ))}
              {b.map((d) => (
                <Line key={d.id} d={d} broken props={props} />
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}

/**
 * Every staged diff in the repo, including ones inside collapsed folders, grouped by the
 * request that was active when each was first seen (SPEC §3.2.1), then by Contract Node.
 */
export function StagedPanel(props: StagedPanelProps) {
  const all = [...props.drift.staged, ...props.drift.broken];
  const keyOf = (d: StagedDiff) => d.request ?? "";
  const keys = [...new Set(all.map(keyOf))].sort((a, b) => {
    if (a === b) return 0;
    if (a === "") return 1;
    if (b === "") return -1;
    if (a === props.activeRequest) return -1;
    if (b === props.activeRequest) return 1;
    return (props.requests.get(b)?.created ?? "").localeCompare(props.requests.get(a)?.created ?? "");
  });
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
          The extractor stages a diff when the code no longer matches a contract's <code>effects_declared</code> (the
          effects each exported function may have) or <code>exports_declared</code>. Accept writes the change into the contract. Revert keeps the contract; if the code
          then breaks it, the line stays as ✕ until the code changes back or you accept it.
        </p>
        {all.length === 0 && <p className="muted">No drift: every contract matches its code.</p>}
        {keys.map((key) => {
          const staged = props.drift.staged.filter((d) => keyOf(d) === key);
          const broken = props.drift.broken.filter((d) => keyOf(d) === key);
          const req = key ? props.requests.get(key) : undefined;
          const only = keys.length === 1 && key === "";
          return (
            <section key={key || "none"} className="request-group">
              {!only && (
                <div className="request-group-head">
                  <span className="grow">
                    {key === "" ? (
                      <span className="muted">Not linked to a request</span>
                    ) : (
                      <>
                        <span className="request-kind">request</span> <strong title={req?.body || undefined}>{req?.title ?? key}</strong>
                        {key === props.activeRequest && <span className="request-active"> · active</span>}
                        {req?.status === "done" && <span className="muted"> · done</span>}
                      </>
                    )}{" "}
                    <span className="muted">· {staged.length + broken.length}</span>
                  </span>
                  {staged.length > 1 && (
                    <button className="ghost" onClick={() => props.accept(staged.map((d) => d.id))} title="Accept every staged diff from this request">
                      Accept all {staged.length}
                    </button>
                  )}
                </div>
              )}
              <DiffSections staged={staged} broken={broken} props={props} />
            </section>
          );
        })}
      </div>
    </aside>
  );
}
