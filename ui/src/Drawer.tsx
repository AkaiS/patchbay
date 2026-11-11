import { useEffect, useState } from "react";
import type { RawPayload } from "../../src/server/api.ts";

export interface DrawerTarget {
  id: string;
  source: string;
}

type Kind = "contract" | "source";

/** Slide-over showing a Contract Node's `.contract.toml` and its source file. Read-only. */
export function Drawer({ target, onClose }: { target: DrawerTarget; onClose: () => void }) {
  const [kind, setKind] = useState<Kind>("contract");
  const [raw, setRaw] = useState<RawPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setRaw(null);
    setError(null);
    fetch(`/api/raw?id=${encodeURIComponent(target.id)}&kind=${kind}`)
      .then((r) => (r.ok ? r.json() : r.json().then((b) => Promise.reject(new Error(b.error)))))
      .then(setRaw)
      .catch((e: Error) => setError(e.message));
  }, [target.id, kind]);

  const lines = raw?.text.replace(/\n$/, "").split("\n") ?? [];

  return (
    <aside className="drawer" role="dialog" aria-label={`Raw files for ${target.source}`}>
      <div className="drawer-head">
        <div className="drawer-tabs">
          <button className={kind === "contract" ? "tab is-active" : "tab"} onClick={() => setKind("contract")}>
            Contract (.toml)
          </button>
          <button className={kind === "source" ? "tab is-active" : "tab"} onClick={() => setKind("source")}>
            Source
          </button>
        </div>
        <button className="ghost" onClick={onClose} title="Close (Esc)">
          ✕
        </button>
      </div>
      <div className="drawer-path">{raw?.path ?? target.source}</div>
      <div className="drawer-body">
        {error && <div className="warn">{error}</div>}
        {!raw && !error && <div className="muted">Loading…</div>}
        {raw && (
          <pre className="code">
            {lines.map((line, i) => (
              <div key={i} className="code-line">
                <span className="ln">{i + 1}</span>
                <span>{line || " "}</span>
              </div>
            ))}
          </pre>
        )}
      </div>
    </aside>
  );
}
