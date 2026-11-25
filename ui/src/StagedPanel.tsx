import { commitReady, needsBuild, uncommitted } from "../../src/commit.ts";
import type { Drift, StagedDiff } from "../../src/drift.ts";
import type { Build, ContractDoc, IntentNode, NewCall } from "../../src/server/api.ts";
import { BuildStatus } from "./BuildStatus.tsx";
import type { BuildActions } from "./BuildStatus.tsx";
import { useCanvas } from "./canvas-context.ts";
import { diffLabel, diffTitle, RequestDot } from "./cards.tsx";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";

export interface StagedPanelProps {
  drift: Drift;
  /** Calls the code has that the committed contract files do not (SPEC §4.4). */
  newCalls: Array<NewCall>;
  contracts: Map<string, ContractDoc>;
  accept: (ids: Array<string>) => void;
  revert: (ids: Array<string>) => void;
  /** Link staged diffs to another request, or to none (`null`). */
  link: (ids: Array<string>, request: string | null) => void;
  /** Expand the folders down to a contract's card, select it and frame it. */
  reveal: (contractId: string) => void;
  /** Switch to the Intent tab and center an Intent Node, for diffs on one (`enforced_by`). */
  showIntent: (id: string) => void;
  /** Requests by id, to group diffs by the request that caused them. */
  requests: Map<string, IntentNode>;
  activeRequest: string | null;
  /** Every Intent Node; the staged ones are listed under the request that wrote them. */
  intent: Array<IntentNode>;
  actIntent: (action: "accept" | "revert", ids: Array<string>) => void;
  /** Whether the repo is a git work tree; without it there is no Commit contract. */
  git: boolean;
  /** Commit contract for a request (SPEC §7.5). */
  commit: (id: string) => void;
  builds: Array<Build>;
  buildActions: BuildActions;
  onClose: () => void;
}

/**
 * Commit contract (SPEC §7.5, step 1). Shown while a request has accepted diffs or Intent
 * Nodes that are not committed: "Commit contract" once nothing linked to it is staged,
 * "Commit now" before that.
 */
// oxlint-disable-next-line typescript/unbound-method -- `commit(id): void` is part of the exported signature; changing it changes exports_declared.
export function CommitButton({ request, intent, staged, builds, commit }: { request: string; intent: Array<IntentNode>; staged: Array<StagedDiff>; builds: Array<Build>; commit(id: string): void }) {
  // A finished Build's Commit code commits these files too (SPEC §7.5, step 3).
  if (builds.some((b) => b.request === request && b.state === "done")) { return null; }
  const u = uncommitted(intent, request);
  const n = u.diffs.length + u.nodes.length;
  if (n === 0) { return null; }
  const ready = commitReady(intent, staged, request);
  const what = [u.diffs.length > 0 && `${u.diffs.length} accepted diffs`, u.nodes.length > 0 && `${u.nodes.length} Intent Nodes`].filter(Boolean).join(" and ");
  return (
    <Button
      variant={ready ? "default" : "outline"}
      size="sm"
      onClick={() => commit(request)}
      title={`git commit the contract files of ${what}, and the request file. Code and other changes are left out.${ready ? "" : " Diffs still staged for this request are not included."}`}
    >
      {ready ? "Commit contract" : "Commit now"}
    </Button>
  );
}

const nameOf = (id: string) => id.slice(id.lastIndexOf("#") + 1);

/** "New calls" (SPEC §4.4): one row per file pair, its new function pairs under it, and Show. */
function NewCalls({ calls, props }: { calls: Array<NewCall>; props: StagedPanelProps }) {
  if (calls.length === 0) { return null; }
  const idBySource = new Map([...props.contracts.values()].map((c) => [c.source, c.id]));
  const pairs = new Map<string, Array<NewCall>>();
  for (const c of calls) {
    const key = `${fileOf(c.from)} → ${fileOf(c.to)}`;
    pairs.set(key, [...(pairs.get(key) ?? []), c]);
  }
  return (
    <section className="request-group new-calls" aria-label="New calls">
      <div className="request-group-head">
        <span className="grow">
          <strong>New calls</strong> <span className="muted">· {calls.length}</span>
        </span>
      </div>
      <p className="muted small">Calls between files that the committed contract files do not have, with the effects each callee has. A call can bring an effect its caller already declares, which stages no diff. The canvas draws their edges green and dashed until the contracts are committed.</p>
      {[...pairs].sort(([a], [b]) => a.localeCompare(b)).map(([key, list]) => {
        const caller = idBySource.get(fileOf(list[0].from));
        return (
          <div key={key} className="staged-group">
            <div className="staged-group-head">
              <code className="grow">{key}</code>
              {caller && (
                <Button variant="outline" size="sm" onClick={() => props.reveal(caller)} title="Open the folders down to the calling file's card, select it and frame it">
                  Show
                </Button>
              )}
            </div>
            <div className="diffs">
              {list.map((c) => (
                <div key={`${c.from}->${c.to}`} className="diff-line is-add" title={`${c.from} → ${c.to}`}>
                  <span className="diff-sign is-add">+</span> <code>{nameOf(c.from)}</code> calls <code>{nameOf(c.to)}</code>
                  {c.effects.length > 0 && (
                    <>
                      {" · "}
                      {c.effects.map((e) => (
                        <code key={e} className="new-call-effect">{e}</code>
                      ))}
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}

/** Proposed Intent Nodes from one request: accept keeps the file, revert deletes it. */
function IntentLines({ nodes, props }: { nodes: Array<IntentNode>; props: StagedPanelProps }) {
  if (nodes.length === 0) { return null; }
  const titles = new Map(props.intent.map((n) => [n.id, n.title]));
  return (
    <section className="staged-group">
      <div className="staged-group-head">
        <span className="grow">
          New Intent Nodes <span className="muted">· {nodes.length}</span>
        </span>
        {nodes.length > 1 && (
          <Button variant="outline" size="sm" onClick={() => props.actIntent("accept", nodes.map((n) => n.id))}>
            Accept all
          </Button>
        )}
      </div>
      <div className="diffs">
      {nodes.map((n) => (
        <div key={n.id} className="diff-line is-add" title={n.purpose ?? n.body}>
          <span className="diff-sign">+</span>
          <span className="diff-field">
            {n.kind}
            {n.parent && ` · under ${titles.get(n.parent) ?? n.parent}${n.section ? ` §${n.section}` : ""}`}
          </span>
          <span className="diff-value">{n.title}</span>
          <Button variant="outline" size="icon-xs" className="flex-none" onClick={() => props.actIntent("accept", [n.id])} title="Accept: keep this Intent Node">
            ✓
          </Button>
          <Button variant="outline" size="icon-xs" className="flex-none" onClick={() => props.actIntent("revert", [n.id])} title="Revert: delete this Intent Node and staged nodes under it">
            ↺
          </Button>
        </div>
      ))}
      </div>
    </section>
  );
}


/** `a/b.ts#fn` -> `fn`; call sites (`Date.now() at a/b.ts:13`) stay as they are. */
const shortName = (step: string) => (step.includes("#") ? step.slice(step.lastIndexOf("#") + 1) : step);
const fileOf = (step: string) => step.slice(0, step.lastIndexOf("#"));

/** The cause path, with the new call (`cause.edge`) in bold. */
function CausePath({ cause }: { cause: NonNullable<StagedDiff["cause"]> }) {
  const at = cause.edge ? cause.path.indexOf(cause.edge.to) : -1;
  return (
    <div className="diff-cause">
      via{" "}
      {cause.path.map((step, i) => (
        <span key={i}>
          {i > 0 && (i === at ? <strong> → </strong> : " → ")}
          {i === at - 1 || i === at ? <strong>{shortName(step)}</strong> : shortName(step)}
        </span>
      ))}
    </div>
  );
}

function Line({ d, broken, props }: { d: StagedDiff; broken: boolean; props: StagedPanelProps }) {
  return (
    <>
      <div className={`diff-line is-${d.op}${broken ? " is-broken" : ""}`} title={diffTitle(d, broken) + (d.cause ? `\nCaused by: ${d.cause.path.join(" → ")}` : "")}>
        <RequestDot request={d.request} />
        <span className="diff-sign">{broken ? "✕" : d.op === "add" ? "+" : "−"}</span>
        <span className="diff-field">{diffLabel(d)}</span>
        <span className="diff-value">{d.value}</span>
        <Button variant="outline" size="icon-xs" className="flex-none" onClick={() => props.accept([d.id])} title="Accept: write this change into the contract">
          ✓
        </Button>
        {!broken && (
          <Button variant="outline" size="icon-xs" className="flex-none" onClick={() => props.revert([d.id])} title="Revert: keep the contract as it is">
            ↺
          </Button>
        )}
      </div>
      {d.cause && <CausePath cause={d.cause} />}
      {d.rationale && <div className="diff-cause">why: {d.rationale}</div>}
    </>
  );
}

type Cause = NonNullable<StagedDiff["cause"]>;
type Group = { key: string; effect: string; diffs: Array<StagedDiff> } & ({ op: "add"; cause: Cause } | { op: "remove"; cause?: Cause });

/**
 * Effect diffs that come from one change in the code: added effects that share a new call
 * (`cause.edge`), or, when the whole path is new, a call site; and removals of the same
 * effect. Only groups of two or more are shown.
 */
function causeGroups(staged: Array<StagedDiff>): Array<Group> {
  const groups = new Map<string, Group>();
  for (const d of staged) {
    if (d.field !== "effects_declared") { continue; }
    const cause = d.cause;
    let key: string;
    let fresh: Group;
    if (d.op === "add") {
      if (!cause) { continue; }
      const edge = cause.edge;
      key = `+|${d.value}|${edge ? `${edge.from}>${edge.to}` : cause.site}`;
      fresh = { key, op: "add", effect: d.value, cause, diffs: [] };
    } else {
      key = `-|${d.value}`;
      fresh = { key, op: "remove", effect: d.value, cause, diffs: [] };
    }
    let group = groups.get(key);
    if (!group) {
      group = fresh;
      groups.set(key, group);
    }
    group.diffs.push(d);
  }
  return [...groups.values()].filter((g) => g.diffs.length > 1).sort((a, b) => b.diffs.length - a.diffs.length);
}

/**
 * Move a request group's staged diffs to another request: "Link to…" for diffs first
 * seen while no request was active, "Move to…" otherwise. Open requests are listed first.
 */
function LinkSelect({ from, requests, onPick }: { from: string; requests: Map<string, IntentNode>; onPick: (request: string | null) => void }) {
  const options = [...requests.values()]
    .filter((r) => r.id !== from)
    .sort((a, b) => (a.status === b.status ? (b.created ?? "").localeCompare(a.created ?? "") : a.status === "done" ? 1 : -1));
  return (
    <NativeSelect
      size="sm"
      className="max-w-[120px] text-muted-foreground [&_select]:text-[11px]"
      value=""
      onChange={(e) => onPick(e.target.value === "\u0000" ? null : e.target.value)}
      title={from ? "Move these diffs to another request" : "Link these diffs to a request"}
    >
      <NativeSelectOption value="">{from ? "Move to…" : "Link to…"}</NativeSelectOption>
      {options.map((r) => (
        <NativeSelectOption key={r.id} value={r.id}>
          {r.title}
          {r.status === "done" ? " (done)" : ""}
        </NativeSelectOption>
      ))}
      {from && <NativeSelectOption value={"\u0000"}>No request</NativeSelectOption>}
    </NativeSelect>
  );
}

/** Cause groups, then one section per Contract Node, for one request's diffs. */
function DiffSections({ staged, broken, props }: { staged: Array<StagedDiff>; broken: Array<StagedDiff>; props: StagedPanelProps }) {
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
                <span className="diff-sign is-add">+</span> <strong>{g.effect}</strong> in {g.diffs.length} places,{" "}
                {g.cause.edge ? (
                  <>
                    because <code title={g.cause.edge.from}>{shortName(g.cause.edge.from)}</code> now calls{" "}
                    <code title={g.cause.edge.to}>{shortName(g.cause.edge.to)}</code>
                    {fileOf(g.cause.edge.to) !== fileOf(g.cause.edge.from) && <span className="muted"> ({fileOf(g.cause.edge.to)})</span>}, which
                    already has it
                  </>
                ) : (
                  <>
                    caused by <code title={g.cause.site}>{g.cause.site}</code>
                  </>
                )}
              </span>
            ) : (
              <span className="grow">
                <span className="diff-sign is-remove">−</span> <strong>{g.effect}</strong>: {g.diffs.length} functions no longer
                reach it
              </span>
            )}
            <Button variant="outline" size="sm" onClick={() => props.accept(g.diffs.map((d) => d.id))} title="Accept every diff in this group">
              Accept all {g.diffs.length}
            </Button>
            <Button variant="outline" size="sm" onClick={() => props.revert(g.diffs.map((d) => d.id))} title="Revert every diff: the contracts stay as they are">
              Revert all
            </Button>
          </div>
        </section>
      ))}
      {nodes.map((node) => {
        const s = staged.filter((d) => d.node === node);
        const b = broken.filter((d) => d.node === node);
        const contract = props.contracts.get(node);
        const source = contract?.source ?? node;
        return (
          <section key={node} className="staged-group">
            <div className="staged-group-head">
              <code className="grow" title={source}>
                {source}
              </code>
              {contract?.locked && s.some((d) => d.source !== "agent") && (
                <span className="staged-locked" title="This node is locked (SPEC §3.1): edits to other files moved its contract. Review the change before accepting it.">
                  🔒 locked
                </span>
              )}
              {contract ? (
                <Button variant="outline" size="sm" onClick={() => props.reveal(node)} title="Open the folders down to this card">
                  Show
                </Button>
              ) : (
                <Button variant="outline" size="sm" onClick={() => props.showIntent(node)} title="Show this Intent Node on the Intent tab">
                  Show on Intent
                </Button>
              )}
              {s.length > 1 && (
                <Button variant="outline" size="sm" onClick={() => props.accept(s.map((d) => d.id))}>
                  Accept all
                </Button>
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

const keyOf = (d: StagedDiff) => d.request ?? "";

/**
 * Every staged diff in the repo, including ones inside collapsed folders, grouped by the
 * request that was active when each was first seen (SPEC §3.2.1), then by Contract Node.
 */
export function StagedPanel(props: StagedPanelProps) {
  const canvas = useCanvas();
  const all = [...props.drift.staged, ...props.drift.broken];
  const proposed = props.intent.filter((n) => n.staged);
  // Requests with accepted, uncommitted work stay listed so they can be committed (SPEC §7.5).
  const toCommit = props.git ? [...props.requests.keys()].filter((id) => commitReady(props.intent, props.drift.staged, id)) : [];
  // And requests with something to build, or a build to follow or commit.
  const toBuild = props.git ? [...props.requests.keys()].filter((id) => needsBuild(props.intent, id) || props.builds.some((b) => b.request === id)) : [];
  const keys = [...new Set([...all.map(keyOf), ...proposed.map((n) => n.request ?? ""), ...toCommit, ...toBuild])].sort((a, b) => {
    if (a === b) { return 0; }
    if (a === "") { return 1; }
    if (b === "") { return -1; }
    if (a === props.activeRequest) { return -1; }
    if (b === props.activeRequest) { return 1; }
    return (props.requests.get(b)?.created ?? "").localeCompare(props.requests.get(a)?.created ?? "");
  });
  return (
    <aside className="drawer" role="dialog" aria-label="Staged diffs">
      <div className="drawer-head">
        <strong>
          Staged <span className="muted">· {props.drift.staged.length + proposed.length}</span>
          {props.drift.broken.length > 0 && <span className="diff-broken-label"> · {props.drift.broken.length} breaks contract</span>}
        </strong>
        <Button variant="outline" size="icon-sm" onClick={props.onClose} title="Close (Esc)">
          ✕
        </Button>
      </div>
      <div className="drawer-body contract staged-list">
        <p className="muted small">
          The extractor stages a diff when the code no longer matches a contract&apos;s <code>effects_declared</code> (the
          effects each exported function may have) or <code>exports_declared</code>. Accept writes the change into the contract. Revert keeps the contract; if the code
          then breaks it, the line stays as ✕ until the code changes back or you accept it. New Intent Nodes are staged too: Accept keeps the file, Revert deletes it.
        </p>
        <NewCalls calls={props.newCalls} props={props} />
        {all.length === 0 && proposed.length === 0 && <p className="muted">No drift: every contract matches its code.</p>}
        {keys.map((key) => {
          const staged = props.drift.staged.filter((d) => keyOf(d) === key);
          const broken = props.drift.broken.filter((d) => keyOf(d) === key);
          const nodes = proposed.filter((n) => (n.request ?? "") === key);
          const req = key ? props.requests.get(key) : undefined;
          const only = keys.length === 1 && key === "" && props.requests.size === 0;
          return (
            <section key={key || "none"} className="request-group">
              {!only && (
                <div className="request-group-head">
                  <span className="grow">
                    {key === "" ? (
                      <span className="muted">Not linked to a request</span>
                    ) : (
                      <>
                        <RequestDot request={key} /> <span className="request-kind">request</span>{" "}
                        <strong title={req?.body || undefined}>{req?.title ?? key}</strong>
                        {key === props.activeRequest && <span className="request-active"> · active</span>}
                        {req?.status === "done" && <span className="muted"> · done</span>}
                      </>
                    )}{" "}
                    <span className="muted">· {staged.length + broken.length + nodes.length}</span>
                  </span>
                  {key !== "" && props.git && <CommitButton request={key} intent={props.intent} staged={props.drift.staged} builds={props.builds} commit={props.commit} />}
                  {staged.length + broken.length > 0 && (
                    <LinkSelect
                      from={key}
                      requests={props.requests}
                      onPick={(r) => props.link([...staged, ...broken].map((d) => d.id), r)}
                    />
                  )}
                  {key !== "" && staged.length + broken.length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-pressed={canvas.intentFocus?.id === key}
                      className={cn(canvas.intentFocus?.id === key && "border-primary text-primary")}
                      onClick={() => canvas.focusIntent(canvas.intentFocus?.id === key ? null : key)}
                      title="Highlight this request's staged diffs on the canvas"
                    >
                      {canvas.intentFocus?.id === key ? "Highlighted" : "Highlight"}
                    </Button>
                  )}
                  {staged.length + nodes.length > 1 && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        if (staged.length) { props.accept(staged.map((d) => d.id)); }
                        if (nodes.length) { props.actIntent("accept", nodes.map((n) => n.id)); }
                      }}
                      title="Accept every staged diff and Intent Node from this request"
                    >
                      Accept all {staged.length + nodes.length}
                    </Button>
                  )}
                </div>
              )}
              {key !== "" && props.git && (
                <BuildStatus request={key} intent={props.intent} staged={props.drift.staged} builds={props.builds} actions={props.buildActions} />
              )}
              <IntentLines nodes={nodes} props={props} />
              <DiffSections staged={staged} broken={broken} props={props} />
            </section>
          );
        })}
      </div>
    </aside>
  );
}
