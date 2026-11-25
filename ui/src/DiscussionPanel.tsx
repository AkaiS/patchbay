import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Discussion, GraphPayload } from "../../src/server/api.ts";
import { onEnterSend } from "./keys.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

/** `POST /api/discussions/<action>`. */
export type DiscussionAction = "say" | "resolve" | "resolve-issue" | "clear" | "finish" | "free" | "narrow" | "stop" | "revert";

export interface DiscussionPanelProps {
  graph: GraphPayload;
  discussions: Array<Discussion>;
  /** Nodes picked for a new Discussion: source paths or Intent Node ids. */
  draft: Array<string> | null;
  open: string | null;
  setOpen: (id: string | null) => void;
  /** Minimize the window into the composer bubble. */
  onClose: () => void;
  /** Start drafting a Discussion about the whole project. */
  newProject: () => void;
  start: (nodes: Array<string>, text: string) => Promise<void>;
  act: (action: DiscussionAction, id: string, text?: string, free?: boolean, nodes?: Array<string>) => Promise<void>;
  showContract: (contractId: string) => void;
  showIntent: (id: string) => void;
  /** Open a subgraph on the Contract tab: `core` and `extra` are contract ids. */
  showSubgraph: (title: string, core: Array<string>, extra: Array<string>) => void;
}

/** An event target that is a DOM element, so it has `closest`. */
const isElement = (t: EventTarget | null): t is Element => t !== null && "closest" in t && typeof t.closest === "function";

const STATE_LABEL: Record<Discussion["state"], string> = {
  running: "running",
  checking: "checking",
  awaiting_review: "your turn",
  error: "error",
};

type Box = { x: number; y: number; w: number; h: number };
const BOX_KEY = "patchbay.discussionWindow";

/** Keep at least the header on screen. */
function clamp(b: Box): Box {
  const w = Math.min(Math.max(b.w, 320), window.innerWidth - 16);
  const h = Math.min(Math.max(b.h, 260), window.innerHeight - 16);
  return { w, h, x: Math.min(Math.max(b.x, 8), window.innerWidth - w - 8), y: Math.min(Math.max(b.y, 8), window.innerHeight - 48) };
}

function initialBox(): Box {
  try {
    const saved = JSON.parse(localStorage.getItem(BOX_KEY) ?? "null") as Box | null;
    if (saved && [saved.x, saved.y, saved.w, saved.h].every(Number.isFinite)) { return clamp(saved); }
  } catch {
    // No storage (private window): use the default place.
  }
  const w = 440;
  return clamp({ w, h: Math.min(640, window.innerHeight - 140), x: window.innerWidth - w - 16, y: 60 });
}

function saveBox(b: Box) {
  try {
    localStorage.setItem(BOX_KEY, JSON.stringify(b));
  } catch {
    // Not saved; the window opens at the default place next time.
  }
}

/**
 * Discussions (SPEC §7.3) and the Streams dock list (§4.5) in one floating window, moved
 * by its header and resized from its corner: the list of open Discussions with their
 * state, then either the form for a new one (bound to the selected nodes, or to the
 * whole project) or the open one's transcript, with Send, Resolve and Clear.
 */
export function DiscussionPanel(props: DiscussionPanelProps) {
  const [box, setBox] = useState<Box>(initialBox);
  const ref = useRef<HTMLElement>(null);
  // The browser resizes the window (CSS resize); keep its size in `box`.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) { return; }
    const ro = new ResizeObserver(() => {
      setBox((b) => {
        const next = { ...b, w: el.offsetWidth, h: el.offsetHeight };
        if (next.w === b.w && next.h === b.h) { return b; }
        saveBox(next);
        return next;
      });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const drag = (e: React.PointerEvent) => {
    if (isElement(e.target) && e.target.closest("button")) { return; }
    e.preventDefault();
    const start = { px: e.clientX, py: e.clientY, ...box };
    let last = box;
    const move = (ev: PointerEvent) => {
      last = clamp({ ...start, x: start.x + ev.clientX - start.px, y: start.y + ev.clientY - start.py });
      setBox(last);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      saveBox(last);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const { graph, discussions } = props;
  const current = props.open ? discussions.find((d) => d.id === props.open) : undefined;
  const contractBySource = new Map(graph.contracts.map((c) => [c.source, c.id]));
  const intentTitle = new Map(graph.intent.map((n) => [n.id, n.title]));

  const NodeChip = ({ id }: { id: string }) => {
    const contractId = contractBySource.get(id) ?? (graph.contracts.some((c) => c.id === id) ? id : undefined);
    const contract = contractId ? graph.contracts.find((c) => c.id === contractId) : undefined;
    if (contract) {
      return (
        <Badge asChild variant="outline" className="cursor-pointer font-mono text-muted-foreground hover:border-primary hover:text-primary">
          <button type="button" onClick={() => props.showContract(contract.id)} title="Show on the Contract tab">
            {contract.source}
          </button>
        </Badge>
      );
    }
    if (intentTitle.has(id)) {
      return (
        <Badge asChild variant="outline" className="cursor-pointer font-mono text-muted-foreground hover:border-primary hover:text-primary">
          <button type="button" onClick={() => props.showIntent(id)} title={`Show ${id} on the Intent tab`}>
            {intentTitle.get(id)}
          </button>
        </Badge>
      );
    }
    return (
      <Badge asChild variant="outline" className="font-mono text-muted-foreground">
        <code>{id}</code>
      </Badge>
    );
  };

  return (
    <aside
      ref={ref}
      className="discussion-panel"
      role="dialog"
      aria-label="Discussions"
      style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
    >
      <div className="drawer-head discussion-head" onPointerDown={drag} title="Drag to move">
        <strong className="grow">
          Discussions <span className="muted">· {discussions.length}</span>
        </strong>
        <Button variant="outline" size="sm" onClick={props.newProject} title="Start a discussion about the whole project">
          + New
        </Button>
        <Button variant="outline" size="icon-sm" onClick={props.onClose} title="Minimize to the chat bubble">
          —
        </Button>
      </div>
      {discussions.length > 0 && (
        <ul className="discussion-list">
          {discussions.map((d) => (
            <li key={d.id}>
              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  "discussion-item h-auto w-full justify-start gap-2 px-2 py-1.5 text-left text-[length:inherit] font-normal",
                  d.id === props.open && "is-open bg-muted hover:bg-muted",
                )}
                onClick={() => props.setOpen(d.id)}
              >
                <span className={`discussion-state is-${d.state}`}>{STATE_LABEL[d.state]}</span>
                <span className="grow">{d.title}</span>
                <span className="muted small">{d.nodes.length} nodes</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
      {props.draft && !current ? (
        <NewDiscussion nodes={props.draft} NodeChip={NodeChip} start={props.start} />
      ) : current ? (
        <Transcript d={current} NodeChip={NodeChip} act={props.act} graph={graph} showSubgraph={props.showSubgraph} />
      ) : (
        <p className="muted small discussion-empty">
          Press + New to ask about the whole project, or select cards on the Contract tab, or an Intent Node, and press Discuss to
          ask about them. About the whole project, the agent changes code as you ask (free mode); press Contract first to have it only
          read and propose. About selected nodes, it reads the repo through Patchbay&apos;s tools and cannot change files. Finish checks
          the agent&apos;s edits so you can commit them; Resolve turns the outcome into staged diffs for you to accept; Clear deletes the
          discussion.
        </p>
      )}
    </aside>
  );
}

type Chip = (p: { id: string }) => React.JSX.Element;

function About({ nodes, NodeChip }: { nodes: Array<string>; NodeChip: Chip }) {
  return (
    <div className="discussion-nodes">
      <span className="muted small">About</span>
      {nodes.length === 0 ? (
        <Badge variant="outline" className="text-muted-foreground">
          the whole project
        </Badge>
      ) : nodes.map((n) => <NodeChip key={n} id={n} />)}
    </div>
  );
}

/**
 * The chat bubble at the bottom of the window while the Discussions window is minimized
 * (SPEC §7.3). Enter sends: a reply to `target`, or the first message of a new Discussion
 * about the whole project. The turn runs in the background; the bubble shows its state.
 */
export function DiscussionComposer(props: {
  target: Discussion | undefined;
  running: number;
  start(nodes: Array<string>, text: string): Promise<void>;
  say(id: string, text: string): Promise<void>;
  /** Stop the running turn of `target` (SPEC §7.3). */
  stop(id: string): Promise<void>;
  /** Stop replying to `target`: the next message starts a new Discussion. */
  detach(): void;
  expand(): void;
}) {
  const { target } = props;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = target?.state === "running" || target?.state === "checking";
  const send = () => {
    if (!text.trim() || busy || running) { return; }
    setBusy(true);
    setError(null);
    (target ? props.say(target.id, text) : props.start([], text))
      .then(() => setText(""))
      .catch((error_: unknown) => setError(error_ instanceof Error ? error_.message : String(error_)))
      .finally(() => setBusy(false));
  };
  return (
    <div className="discussion-composer" role="region" aria-label="Chat with the agent">
      {error && <div className="discussion-composer-error warn small">{error}</div>}
      <div className="discussion-composer-row">
        {target ? (
          <span className="discussion-composer-target">
            <Button
              variant="outline"
              size="xs"
              className="discussion-composer-title min-w-0 gap-1.5 rounded-full pr-2 pl-0.5 font-normal text-foreground"
              onClick={() => props.expand()}
              title={`Open “${target.title}”`}
            >
              <span className={`discussion-state is-${target.state}`}>{STATE_LABEL[target.state]}</span>
              <span className="grow">{target.title}</span>
            </Button>
            <Button variant="ghost" size="icon-xs" className="text-muted-foreground" onClick={() => props.detach()} title="Start a new discussion instead">
              ✕
            </Button>
          </span>
        ) : (
          <span className="muted small discussion-composer-new">New · whole project</span>
        )}
        <Textarea
          rows={1}
          className="max-h-[120px] min-h-0 min-w-0 flex-1 resize-none border-0 bg-transparent px-1 py-1.5 text-[13px] shadow-none focus-visible:ring-0 md:text-[13px] dark:bg-transparent"
          value={text}
          disabled={running}
          placeholder={running ? "The agent is answering…" : target ? "Reply… (Enter to send)" : "Ask about this project… (Enter to send)"}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onEnterSend(send)}
        />
        {running && target ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void props.stop(target.id).catch((error_: unknown) => setError(error_ instanceof Error ? error_.message : String(error_)))}
            title="Stop the agent. The transcript stays; your next message continues it."
          >
            Stop
          </Button>
        ) : (
          <Button size="icon-sm" disabled={!text.trim() || busy || running} onClick={send} title="Send (Enter)">
            ↑
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={() => props.expand()} title="Open the Discussions window">
          ⤢{props.running > 0 && <span className="count"> {props.running} running</span>}
        </Button>
      </div>
    </div>
  );
}

function NewDiscussion({ nodes, NodeChip, start }: { nodes: Array<string>; NodeChip: Chip; start: DiscussionPanelProps["start"] }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    if (!text.trim() || busy) { return; }
    setBusy(true);
    setError(null);
    start(nodes, text)
      .then(() => setText(""))
      .catch((error_: unknown) => setError(error_ instanceof Error ? error_.message : String(error_)))
      .finally(() => setBusy(false));
  };
  return (
    <div className="discussion-body">
      <About nodes={nodes} NodeChip={NodeChip} />
      <Textarea
        autoFocus
        rows={4}
        className="min-h-0 resize-y text-[12.5px] md:text-[12.5px]"
        placeholder={nodes.length === 0 ? "Ask about this project… (Enter to send, Shift+Enter for a new line)" : "Ask about these nodes… (Enter to send, Shift+Enter for a new line)"}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onEnterSend(submit)}
      />
      {error && <p className="warn small">{error}</p>}
      <div className="discussion-actions">
        <span className="muted small grow">Each message runs an agent turn with your Claude Code login.</span>
        <Button size="sm" disabled={!text.trim() || busy} onClick={submit}>
          Start discussion
        </Button>
      </div>
    </div>
  );
}

/** At most this many files bound by "Narrow to these" (`MAX_BOUND` on the server). */
const MAX_BOUND = 20;

/**
 * Touched nodes (SPEC §7.3): the files the agent read or edited. "Show on canvas" opens a
 * subgraph with the edited files as its core (the read ones beside them, faded); "Narrow to
 * these" binds the Discussion to the checked files.
 */
function Touched({ d, graph, running, NodeChip, narrow, showSubgraph }: {
  d: Discussion;
  graph: GraphPayload;
  running: boolean;
  NodeChip: Chip;
  narrow: (nodes: Array<string>) => void;
  showSubgraph: DiscussionPanelProps["showSubgraph"];
}) {
  const bySource = new Map(graph.contracts.map((c) => [c.source, c.id]));
  const ids = new Set(graph.contracts.map((c) => c.id));
  const edited = [...new Set((d.edited ?? []).map((f) => bySource.get(f)).filter((x): x is string => x !== undefined))];
  const read = (d.read ?? []).filter((n) => ids.has(n) && !edited.includes(n));
  const all = [...edited, ...read];
  // Unchecked files; every touched file starts checked.
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  if (all.length === 0) { return null; }
  const chosen = all.filter((n) => !unchecked.has(n));
  const toggle = (n: string) =>
    setUnchecked((u) => {
      const next = new Set(u);
      if (!next.delete(n)) { next.add(n); }
      return next;
    });
  const title = `Discussion: ${d.title}`;
  return (
    <div className="discussion-touched">
      <div className="discussion-touched-head">
        <span className="muted small grow">
          Touches {all.length} file{all.length === 1 ? "" : "s"} · {edited.length} edited
        </span>
        <Button
          variant="outline"
          size="xs"
          onClick={() => (edited.length > 0 ? showSubgraph(title, edited, read) : showSubgraph(title, read, []))}
          title={edited.length > 0 ? "Open a subgraph of these files: the edited ones as its core" : "Open a subgraph of these files"}
        >
          Show on canvas
        </Button>
        <Button
          variant="outline"
          size="xs"
          disabled={running || chosen.length === 0 || chosen.length > MAX_BOUND}
          onClick={() => narrow(chosen)}
          title={
            chosen.length > MAX_BOUND
              ? `Choose at most ${MAX_BOUND} files`
              : "Bind this discussion to the checked files: the next message carries what they contain"
          }
        >
          Narrow to these
        </Button>
      </div>
      <div className="discussion-nodes">
        {all.map((n) => (
          <label key={n} className="discussion-touched-file">
            <input type="checkbox" className="accent-primary" checked={!unchecked.has(n)} onChange={() => toggle(n)} />
            <NodeChip id={n} />
            {edited.includes(n) && <span className="muted small">edited</span>}
          </label>
        ))}
      </div>
    </div>
  );
}

function Transcript({ d, NodeChip, act, graph, showSubgraph }: {
  d: Discussion;
  NodeChip: Chip;
  act: DiscussionPanelProps["act"];
  graph: GraphPayload;
  showSubgraph: DiscussionPanelProps["showSubgraph"];
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [d.messages.length]);
  useEffect(() => {
    setError(null);
  }, [d.id]);
  const running = d.state === "running" || d.state === "checking";
  const edited = d.edited ?? [];
  const run = (action: DiscussionAction, t?: string, free?: boolean, nodes?: Array<string>) => {
    setError(null);
    return act(action, d.id, t, free, nodes).catch((error_: unknown) => setError(error_ instanceof Error ? error_.message : String(error_)));
  };
  const send = () => {
    if (!text.trim() || running) { return; }
    void run("say", text).then(() => setText(""));
  };
  return (
    <div className="discussion-body">
      <About nodes={d.nodes} NodeChip={NodeChip} />
      {d.narrowed && <div className="muted small">Narrowed: your next message carries these files.</div>}
      {(d.nodes.length === 0 || d.free) && (
        <div className="discussion-mode">
          {d.free ? (
            <>
              <Badge variant="outline" className="border-primary text-primary">
                Free mode
              </Badge>
              <span className="muted small grow">The agent changes code as you ask.</span>
              <Button
                variant="outline"
                size="xs"
                disabled={running || edited.length > 0}
                onClick={() => void run("free", undefined, false)}
                title={
                  edited.length > 0
                    ? "This discussion has changed code: Finish or Clear it first"
                    : "Turn free mode off: the agent only reads, and proposes contract changes on Resolve"
                }
              >
                Contract first
              </Button>
            </>
          ) : (
            <>
              <Badge variant="outline" className="text-muted-foreground">
                Contract first
              </Badge>
              <span className="muted small grow">The agent reads and proposes; it cannot change files.</span>
              <Button variant="outline" size="xs" disabled={running} onClick={() => void run("free", undefined, true)} title="Let the agent change code as you ask">
                Free mode
              </Button>
            </>
          )}
        </div>
      )}
      <Touched key={d.id} d={d} graph={graph} running={running} NodeChip={NodeChip} narrow={(nodes) => void run("narrow", undefined, undefined, nodes)} showSubgraph={showSubgraph} />
      <div className="discussion-messages">
        {d.messages.map((m, i) => (
          <div key={i} className={`discussion-msg is-${m.role}${m.role === "assistant" ? " markdown" : ""}`}>
            {m.role === "tool" ? (
              <code>{m.text}</code>
            ) : m.role === "assistant" ? (
              // The agent answers in Markdown; links open outside Patchbay.
              <Markdown remarkPlugins={[remarkGfm]} components={{ a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a> }}>
                {m.text}
              </Markdown>
            ) : (
              m.text
            )}
          </div>
        ))}
        {d.state === "running" && <div className="discussion-msg is-tool muted">thinking…</div>}
        {d.state === "checking" && <div className="discussion-msg is-tool muted">checking: typecheck, linked tests, side effects…</div>}
        {d.state !== "checking" && d.checks?.some((c) => !c.ok) && (
          <div className="discussion-msg is-error">
            {d.checks
              .filter((c) => !c.ok)
              .map((c) => (
                <pre key={c.name} className="whitespace-pre-wrap">
                  {c.name}: {c.output}
                </pre>
              ))}
          </div>
        )}
        {d.state === "error" && <div className="discussion-msg is-error">Turn failed: {d.error}</div>}
        {!running && d.waitingContract && (
          <div className="discussion-msg is-waiting" title="SPEC §7.3: a locked file changes only after a contract change on it is committed.">
            Waiting for contract: {d.waitingContract.join(", ")} {d.waitingContract.length === 1 ? "is" : "are"} locked. Accept the
            agent&apos;s diff in Staged and press Commit contract, then reply to continue.
          </div>
        )}
        <div ref={end} />
      </div>
      <Textarea
        rows={3}
        className="min-h-0 resize-y text-[12.5px] md:text-[12.5px]"
        placeholder={running ? "The agent is answering…" : "Reply… (Enter to send, Shift+Enter for a new line)"}
        value={text}
        disabled={running}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onEnterSend(send)}
      />
      {error && <p className="warn small">{error}</p>}
      <div className="discussion-actions">
        <Button
          variant="outline"
          size="sm"
          onClick={() => void run("clear")}
          title={
            edited.length > 0
              ? "Stop the agent and delete the transcript. Its edits stay in the working tree and its request stays, with its drift."
              : "Delete this discussion and its transcript. Nothing is staged."
          }
        >
          Clear
        </Button>
        <span className="grow" />
        <Button
          variant="outline"
          size="sm"
          disabled={running}
          onClick={() => void run("resolve")}
          title="One last agent turn that stages diffs (and maybe an ADR or ticket) from what this discussion settled, then deletes the transcript"
        >
          Resolve
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={running}
          onClick={() => void run("resolve-issue")}
          title="One last agent turn that writes up the problem this discussion found as one staged issue, choosing no fix, then deletes the transcript"
        >
          Resolve as issue
        </Button>
        {d.free && edited.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            disabled={running}
            onClick={() => {
              if (window.confirm(`Put back ${edited.join(", ")} as they were before this discussion edited them? The agent's changes to them are lost.`)) { void run("revert"); }
            }}
            title={`Put back the ${edited.length === 1 ? "file" : `${edited.length} files`} this discussion edited as they were before its first edit, and delete the files it created`}
          >
            Revert
          </Button>
        )}
        {d.free && edited.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            disabled={running}
            onClick={() => void run("finish")}
            title="Run typecheck, the linked tests and the side-effect check on the edited files. Failures go back to the agent; when they pass, the request shows Commit code."
          >
            Finish
          </Button>
        )}
        {running ? (
          <Button size="sm" variant="outline" onClick={() => void run("stop")} title="Stop the agent. The transcript stays; your next message continues it.">
            Stop
          </Button>
        ) : (
          <Button size="sm" disabled={!text.trim()} onClick={send}>
            Send
          </Button>
        )}
      </div>
    </div>
  );
}
