import { buildGoal, buildTickets } from "../../src/commit.ts";
import type { StagedDiff } from "../../src/drift.ts";
import type { Build, IntentNode } from "../../src/server/api.ts";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export interface BuildActions {
  /** Start a Build for a request (SPEC §7.5, step 2). */
  build(request: string): void;
  stop(id: string): void;
  /** Commit code (step 3): the build's files (or the chosen ones), their contracts and the request. */
  commitCode(request: string, files?: Array<string>): void;
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const STATE_TEXT: Record<Build["state"], string> = {
  running: "Building…",
  checking: "Checking…",
  done: "Built",
  proposed: "Stopped: the agent proposed a contract change",
  error: "Build failed",
};

/**
 * A request's Build (SPEC §7.5): Build while it has committed agent diffs or tickets nobody built,
 * the latest build's state with Stop while it runs, and Commit code once it is done. Shows
 * nothing for a request with no build and nothing to build.
 */
export function BuildStatus({
  request,
  intent,
  staged,
  builds,
  actions,
}: {
  request: string;
  intent: Array<IntentNode>;
  staged: Array<StagedDiff>;
  builds: Array<Build>;
  actions: BuildActions;
}) {
  const goal = buildGoal(intent, request);
  const tickets = buildTickets(intent, request);
  const todo = goal.length + tickets.length;
  const what = [goal.length > 0 && count(goal.length, "committed agent diff"), tickets.length > 0 && count(tickets.length, "committed ticket")].filter(Boolean).join(" and ");
  const b = builds.find((x) => x.request === request);
  const busy = b && (b.state === "running" || b.state === "checking");
  const anyBusy = builds.some((x) => x.state === "running" || x.state === "checking");
  // Outside work (SPEC §3.2.1): files the user unchecked stay out of Commit code.
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  if (!b && todo === 0) { return null; }
  const waiting = staged.filter((d) => d.request === request).length;
  const choose = b?.source === "outside" && b.state === "done";
  const chosen = b ? b.edited.filter((f) => !left.has(f)) : [];
  return (
    <div className={`build-status${b ? ` is-${b.state}` : ""}`}>
      <div className="build-row">
        {b && (
          <span className="grow">
            <strong>{STATE_TEXT[b.state]}</strong>
            {b.source === "discussion" && <span className="muted"> in a discussion</span>}
            {b.source === "outside" && <span className="muted"> outside Patchbay</span>}
            {b.edited.length > 0 && <span className="muted"> · {count(b.edited.length, "file")} changed</span>}
            {b.attempts > 0 && b.state !== "done" && <span className="muted"> · check run {b.attempts} of 4</span>}
          </span>
        )}
        {!b && <span className="grow muted">{what} {todo === 1 ? "needs" : "need"} code.</span>}
        {busy && (
          <Button variant="outline" size="xs" onClick={() => actions.stop(b.id)} title="Stop the agent. Its edits stay in the working tree.">
            Stop
          </Button>
        )}
        {!busy && todo > 0 && (
          <Button
            variant="outline"
            size="xs"
            className="disabled:pointer-events-auto disabled:cursor-not-allowed"
            disabled={anyBusy}
            onClick={() => actions.build(request)}
            title={anyBusy ? "Another build is running." : `Start an agent that changes the code for ${what}. Uses your Claude usage.`}
          >
            {b ? "Build again" : "Build"}
          </Button>
        )}
        {b?.state === "done" && (
          <Button
            size="xs"
            className="disabled:pointer-events-auto disabled:cursor-not-allowed"
            disabled={waiting > 0 || chosen.length === 0}
            onClick={() => actions.commitCode(request, choose && left.size > 0 ? chosen : undefined)}
            title={
              waiting > 0
                ? `Accept or revert this request's ${waiting} staged diffs first.`
                : chosen.length === 0
                  ? "Check at least one file."
                  : `git commit ${chosen.join(", ")}, their contracts and the request file, and mark the request done.`
            }
          >
            Commit code
          </Button>
        )}
      </div>
      {choose && (
        <div className="build-files">
          {b.edited.map((f) => (
            <label key={f} className="build-file" title={left.has(f) ? "Left out: stays in the working tree." : "Committed by Commit code."}>
              <input
                type="checkbox"
                checked={!left.has(f)}
                onChange={(e) =>
                  setLeft((prev) => {
                    const next = new Set(prev);
                    if (e.target.checked) { next.delete(f); }
                    else { next.add(f); }
                    return next;
                  })
                }
              />
              <code>{f}</code>
            </label>
          ))}
        </div>
      )}
      {b?.error && <div className="build-error">{b.error}</div>}
      {b && (
        <details className="build-log">
          <summary>Log</summary>
          {b.checks && (
            <ul className="build-checks">
              {b.checks.map((c) => (
                <li key={c.name} className={c.ok ? "is-ok" : "is-failed"}>
                  {c.ok ? "✓" : "✗"} {c.name}
                  {!c.ok && <pre>{c.output}</pre>}
                </li>
              ))}
            </ul>
          )}
          <ol className="build-messages">
            {b.messages.map((m, i) => (
              <li key={i} className={`is-${m.role}`}>
                {m.text}
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
