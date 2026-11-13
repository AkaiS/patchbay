import { useEffect, useRef, useState } from "react";
import type { RawPayload, SummaryAction } from "../../src/server/api.ts";
import type { FunctionContract, ParamInfo, TypeField } from "../../src/types.ts";
import { EffectChips } from "./effects.tsx";
import { workerCanWrite, type Purpose, type PurposeIndex } from "./purpose.ts";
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
  purposes: PurposeIndex;
  /** `POST /api/summaries`; resolves once the graph has reloaded. */
  summarize(action: SummaryAction): Promise<void>;
}

const CHIP: Record<NonNullable<Purpose["status"]>, { label: string; title: string }> = {
  unreviewed: { label: "unreviewed", title: "Written by a model. Confirm it if it is right, or edit it." },
  confirmed: { label: "confirmed", title: "Written by a model and confirmed by you. A code change queues an update; if the text comes back the same, it stays confirmed." },
  overridden: { label: "yours", title: "Written by you. The model never rewrites it." },
};

/**
 * A purpose is a summarized field: a model writes it from the code and linked intent,
 * and a code change queues an update. Confirm keeps the text; Edit replaces it with
 * yours, which the model then leaves alone; Regenerate drops it so the model writes it again.
 */
function PurposeSection({ p, props }: { p: Purpose; props: DrawerProps }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setEditing(false);
    setError(null);
  }, [p.target]);
  const { worker } = props.purposes;
  const run = (action: SummaryAction["action"], text?: string) => {
    setBusy(true);
    setError(null);
    props
      .summarize({ target: p.target, action, text })
      .then(() => setEditing(false))
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  };
  const waiting =
    worker === "no-login"
      ? "Claude Code is not logged in: run `claude`, then /login, then restart patchbay."
      : worker === "paused"
        ? "Purpose generation is off for this repo. Turn it on with the Purposes switch in the top bar."
        : worker === "off"
        ? "Summaries are off (patchbay was started with --no-summaries)."
        : worker === "error"
          ? `The summary worker stopped: ${props.purposes.error ?? "every call failed"}. It retries on the next change.`
          : null;
  return (
    <section className="purpose-section">
      <h3>
        Purpose
        {p.status && !p.stale && (
          <span className={`chip purpose-chip is-${p.status}`} title={CHIP[p.status].title}>
            {CHIP[p.status].label}
          </span>
        )}
        {p.stale && (
          <span className="chip purpose-chip is-stale" title="You wrote this purpose, and the code has changed since. Check it still holds, then Confirm or Edit.">
            yours · code changed
          </span>
        )}
        {p.queued && (
          <span className="chip purpose-chip is-queued" title="The inputs changed since this purpose was written; the model will check it.">
            {p.text ? "update queued" : "queued"}
          </span>
        )}
      </h3>
      {editing ? (
        <div className="purpose-edit">
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} autoFocus maxLength={600} />
          <div className="purpose-actions">
            <button onClick={() => run("override", draft)} disabled={busy || !draft.trim()} title="Save your text. The model will not rewrite it.">
              Save
            </button>
            <button className="ghost" onClick={() => setEditing(false)} disabled={busy}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <>
          {p.text ? <p className="purpose-text">{p.text}</p> : <p className="muted">No purpose yet.</p>}
          <div className="purpose-actions">
            {p.text && (p.status === "unreviewed" || p.stale) && (
              <button onClick={() => run("confirm")} disabled={busy} title={p.stale ? "Your text still holds for the changed code" : "This purpose is right"}>
                Confirm
              </button>
            )}
            <button
              className="ghost"
              onClick={() => {
                setDraft(p.text ?? "");
                setEditing(true);
              }}
              disabled={busy}
            >
              Edit
            </button>
            {p.text && (
              <button
                className="ghost"
                onClick={() => run("regenerate")}
                disabled={busy || !workerCanWrite(worker)}
                title={workerCanWrite(worker) ? "Drop this purpose; the model writes a new one" : (waiting ?? "")}
              >
                Regenerate
              </button>
            )}
          </div>
        </>
      )}
      {(p.queued || !p.text) && waiting && <p className="muted small">{waiting}</p>}
      {error && <p className="warn small">{error}</p>}
    </section>
  );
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

      <PurposeSection p={props.purposes.fn(fnRef.id)} props={props} />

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
      <PurposeSection p={props.purposes.module(path)} props={props} />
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
  // A block body: scrollIntoView returns a Promise in newer Chrome, and React would call it as the cleanup.
  useEffect(() => {
    lineRef.current?.scrollIntoView({ block: "center" });
  }, [raw]);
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
        {target.kind === "file" && (
          <div className="contract file-purpose">
            <h2>{target.source}</h2>
            <PurposeSection p={props.purposes.file(target.source)} props={props} />
          </div>
        )}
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
