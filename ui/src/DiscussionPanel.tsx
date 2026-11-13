import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Discussion, GraphPayload } from "../../src/server/api.ts";

export interface DiscussionPanelProps {
  graph: GraphPayload;
  discussions: Discussion[];
  /** Nodes picked for a new Discussion: source paths or Intent Node ids. */
  draft: string[] | null;
  open: string | null;
  setOpen(id: string | null): void;
  onClose(): void;
  start(nodes: string[], text: string): Promise<void>;
  act(action: "say" | "resolve" | "clear", id: string, text?: string): Promise<void>;
  showContract(contractId: string): void;
  showIntent(id: string): void;
}

const STATE_LABEL: Record<Discussion["state"], string> = {
  running: "running",
  awaiting_review: "your turn",
  error: "error",
};

/**
 * Discussions (SPEC §7.3) and the Streams dock list (§4.5) in one right-hand panel: the
 * list of open Discussions with their state, then either the form for a new one (bound to
 * the selected nodes) or the open one's transcript, with Send, Resolve and Clear.
 */
export function DiscussionPanel(props: DiscussionPanelProps) {
  const { graph, discussions } = props;
  const current = props.open ? discussions.find((d) => d.id === props.open) : undefined;
  const contractBySource = new Map(graph.contracts.map((c) => [c.source, c.id]));
  const intentTitle = new Map(graph.intent.map((n) => [n.id, n.title]));

  const NodeChip = ({ id }: { id: string }) => {
    const contract = contractBySource.get(id) ?? (graph.contracts.some((c) => c.id === id) ? id : undefined);
    if (contract) {
      return (
        <button className="chip discussion-chip" onClick={() => props.showContract(contract)} title="Show on the Contract tab">
          {graph.contracts.find((c) => c.id === contract)!.source}
        </button>
      );
    }
    if (intentTitle.has(id)) {
      return (
        <button className="chip discussion-chip" onClick={() => props.showIntent(id)} title={`Show ${id} on the Intent tab`}>
          {intentTitle.get(id)}
        </button>
      );
    }
    return <code className="chip">{id}</code>;
  };

  return (
    <aside className="discussion-panel" role="dialog" aria-label="Discussions">
      <div className="drawer-head">
        <strong>
          Discussions <span className="muted">· {discussions.length}</span>
        </strong>
        <button className="ghost" onClick={props.onClose} title="Close">
          ✕
        </button>
      </div>
      {discussions.length > 0 && (
        <ul className="discussion-list">
          {discussions.map((d) => (
            <li key={d.id}>
              <button className={`discussion-item${d.id === props.open ? " is-open" : ""}`} onClick={() => props.setOpen(d.id)}>
                <span className={`discussion-state is-${d.state}`}>{STATE_LABEL[d.state]}</span>
                <span className="grow">{d.title}</span>
                <span className="muted small">{d.nodes.length} nodes</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {props.draft && !current ? (
        <NewDiscussion nodes={props.draft} NodeChip={NodeChip} start={props.start} />
      ) : current ? (
        <Transcript d={current} NodeChip={NodeChip} act={props.act} />
      ) : (
        <p className="muted small discussion-empty">
          Select cards on the Contract tab, or an Intent Node, and press Discuss to ask the agent about them. The agent reads the
          repo through Patchbay's tools and cannot change files. Resolve turns the outcome into staged diffs for you to accept; Clear
          deletes the discussion.
        </p>
      )}
    </aside>
  );
}

type Chip = (p: { id: string }) => React.JSX.Element;

function NewDiscussion({ nodes, NodeChip, start }: { nodes: string[]; NodeChip: Chip; start: DiscussionPanelProps["start"] }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    start(nodes, text)
      .then(() => setText(""))
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  };
  return (
    <div className="discussion-body">
      <div className="discussion-nodes">
        <span className="muted small">About</span>
        {nodes.map((n) => (
          <NodeChip key={n} id={n} />
        ))}
      </div>
      <textarea
        autoFocus
        rows={4}
        placeholder="Ask about these nodes… (⌘↩ to send)"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && submit()}
      />
      {error && <p className="warn small">{error}</p>}
      <div className="discussion-actions">
        <span className="muted small grow">Each message runs an agent turn with your Claude Code login.</span>
        <button className="primary" disabled={!text.trim() || busy} onClick={submit}>
          Start discussion
        </button>
      </div>
    </div>
  );
}

function Transcript({ d, NodeChip, act }: { d: Discussion; NodeChip: Chip; act: DiscussionPanelProps["act"] }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [d.messages.length]);
  useEffect(() => {
    setError(null);
  }, [d.id]);
  const running = d.state === "running";
  const run = (action: "say" | "resolve" | "clear", t?: string) => {
    setError(null);
    return act(action, d.id, t).catch((e: Error) => setError(e.message));
  };
  const send = () => {
    if (!text.trim() || running) return;
    void run("say", text).then(() => setText(""));
  };
  return (
    <div className="discussion-body">
      <div className="discussion-nodes">
        <span className="muted small">About</span>
        {d.nodes.map((n) => (
          <NodeChip key={n} id={n} />
        ))}
      </div>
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
        {running && <div className="discussion-msg is-tool muted">thinking…</div>}
        {d.state === "error" && <div className="discussion-msg is-error">Turn failed: {d.error}</div>}
        <div ref={end} />
      </div>
      <textarea
        rows={3}
        placeholder={running ? "The agent is answering…" : "Reply… (⌘↩ to send)"}
        value={text}
        disabled={running}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && send()}
      />
      {error && <p className="warn small">{error}</p>}
      <div className="discussion-actions">
        <button
          className="ghost"
          onClick={() => void run("clear")}
          title="Delete this discussion and its transcript. Nothing is staged."
        >
          Clear
        </button>
        <span className="grow" />
        <button
          className="ghost"
          disabled={running}
          onClick={() => void run("resolve")}
          title="One last agent turn that stages diffs (and maybe an ADR or ticket) from what this discussion settled, then deletes the transcript"
        >
          Resolve
        </button>
        <button className="primary" disabled={running || !text.trim()} onClick={send}>
          Send
        </button>
      </div>
    </div>
  );
}
