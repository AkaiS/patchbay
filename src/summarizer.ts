import { query } from "@anthropic-ai/claude-agent-sdk";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import type { Summarize, SummaryAbout } from "./summaries.ts";
import { traceSpan } from "./telemetry.ts";
import type { CallUsage } from "./usage.ts";

/** Model used by `serve` unless `--summary-model` names another. */
export const SUMMARY_MODEL = "claude-opus-5-5";

/** Models the summarizer can be configured for. */
export const SUMMARY_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"] as const;

/**
 * The fixed instructions for every purpose. Each request's user message is a target's
 * `input` from `summaryTargets`: the code facts, linked intent and the current purpose.
 */
export const SYSTEM_PROMPT = `You write the purpose of one function, file or module in a TypeScript codebase. Patchbay shows the purpose under the item's name on a canvas, so a reader can see what the item does without opening the code.

A purpose says what the item does for its callers: what it takes, what it returns or changes, and any side effect a caller must know about. Write one or two plain sentences, at most 40 words. Name things by their names in the code. Do not describe how it is implemented line by line, and do not praise or judge the code.

Linked intent (PRDs, decisions) explains why the item exists. Use it only to pick the words the project already uses; the purpose must describe what the code does now, even where the intent says otherwise.

If <current_purpose> is present and is still accurate for the code you are given, return it unchanged, character for character. Rewrite it only when it is wrong or missing something a caller needs.

Output only the purpose text: no heading, no quotes, no preamble.`;

export interface SummarizerOptions {
  model?: string;
  /** Stands in for the Agent SDK's `query` in tests. */
  run?: typeof query;
}

/** One summarizer call with the fields an eval needs. */
export interface SummaryCall {
  text: string;
  /** Model that served the response, from the result's `modelUsage`. */
  model: string;
  stop_reason: string | null;
  usage: CallUsage;
  /** The exact request, for eval transcripts. */
  request: { model: string; system: string; input: string };
}

export class RefusalError extends Error {
  constructor(readonly call: Omit<SummaryCall, "text">) {
    super("the model declined to summarize this item");
  }
}

type UsageKey = "inputTokens" | "outputTokens" | "cacheReadInputTokens" | "cacheCreationInputTokens";
const sum = (models: Record<string, Partial<Record<UsageKey, number>>>, key: UsageKey) =>
  Object.values(models).reduce((n, m) => n + (m[key] ?? 0), 0);

/** Whether an error message from Claude Code means it has no working login. */
export function isLoginError(message: string): boolean {
  return /not logged in|run \/login|invalid api key|authentication|oauth token/i.test(message);
}

/**
 * One Agent SDK `query()` per target. It runs Claude Code with the user's own login
 * (a claude.ai subscription, or whatever Claude Code is set up with), with
 * `SYSTEM_PROMPT` in place of Claude Code's system prompt, no tools, no settings,
 * hooks, MCP servers or CLAUDE.md files, one turn, and low effort: a purpose is short
 * and the input holds every fact it needs.
 * Each call is a span, `purpose call {id}`, with the target, the model, the outcome and the
 * token usage (SPEC §7.6).
 */
export function summaryCall(opts: SummarizerOptions = {}): (input: string, about?: SummaryAbout) => Promise<SummaryCall> {
  const model = opts.model ?? SUMMARY_MODEL;
  const run = opts.run ?? query;
  const options: Options = {
    model,
    systemPrompt: SYSTEM_PROMPT,
    tools: [],
    maxTurns: 1,
    effort: "low",
    settingSources: [],
    mcpServers: {},
    strictMcpConfig: true,
    persistSession: false,
    env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: "patchbay" },
  };
  return (input, about) =>
    traceSpan(
      "purpose call {id}",
      {
        id: about?.id ?? "",
        ...(about ? { target_kind: about.kind, [about.kind === "module" ? "module" : "contract"]: about.owner } : {}),
        model,
      },
      async (span) => {
        try {
          const r = await once(input);
          span?.setAttributes({ outcome: "ok", ...spanUsage(r), text_chars: r.text.length });
          return r;
        } catch (error) {
          const call = error instanceof RefusalError ? error.call : undefined;
          span?.setAttributes({ outcome: call ? "refusal" : "error", error: error instanceof Error ? error.message : String(error), ...(call ? spanUsage(call) : {}) });
          throw error;
        }
      },
    );

  async function once(input: string): Promise<SummaryCall> {
    let result;
    for await (const message of run({ prompt: input, options })) {
      if (message.type === "result") { result = message; }
    }
    if (!result) { throw new Error("Claude Code exited without a result"); }
    const call = {
      model: Object.keys(result.modelUsage)[0] ?? model,
      stop_reason: result.stop_reason,
      // modelUsage covers every model call in the query, including any Claude Code makes on its own.
      usage: {
        model: Object.keys(result.modelUsage).join(", ") || model,
        input_tokens: sum(result.modelUsage, "inputTokens"),
        output_tokens: sum(result.modelUsage, "outputTokens"),
        cache_read_input_tokens: sum(result.modelUsage, "cacheReadInputTokens"),
        cache_creation_input_tokens: sum(result.modelUsage, "cacheCreationInputTokens"),
        cost_usd: result.total_cost_usd,
        duration_ms: result.duration_ms,
      },
      request: { model, system: SYSTEM_PROMPT, input },
    };
    if (result.subtype !== "success") { throw new Error(result.errors.join("; ") || result.subtype); }
    if (result.is_error) { throw new Error(result.result || "Claude Code returned an error"); }
    if (result.stop_reason === "refusal") { throw new RefusalError(call); }
    const text = result.result.trim();
    if (!text) { throw new Error(`empty purpose (stop_reason: ${result.stop_reason})`); }
    return { ...call, text };
  }
}

/** A call's served model, stop reason and token usage, as span attributes. */
const spanUsage = (c: Omit<SummaryCall, "text">) => ({
  served_model: c.model,
  stop_reason: c.stop_reason ?? "",
  input_tokens: c.usage.input_tokens,
  output_tokens: c.usage.output_tokens,
  cache_read_input_tokens: c.usage.cache_read_input_tokens,
  cache_creation_input_tokens: c.usage.cache_creation_input_tokens,
  total_cost_usd: c.usage.cost_usd,
  duration_ms: c.usage.duration_ms,
});

/** The `Summarize` function `SummaryWorker` calls: the text and the call's usage. */
export function claudeSummarizer(opts: SummarizerOptions = {}): Summarize {
  const call = summaryCall(opts);
  return async (input, about) => {
    const r = await call(input, about);
    return { text: r.text, usage: r.usage };
  };
}
