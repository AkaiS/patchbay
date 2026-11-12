import { query, type Options } from "@anthropic-ai/claude-agent-sdk";
import type { Summarize } from "./summaries.ts";

/** Model used by `serve` unless `--summary-model` names another. */
export const SUMMARY_MODEL = "claude-opus-5-5";

/** Models the summarizer is configured for. `evals/summaries/` compares them. */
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
  usage: { input_tokens: number; output_tokens: number };
  /** The exact request, for eval transcripts. */
  request: { model: string; system: string; input: string };
}

export class RefusalError extends Error {
  constructor(readonly call: Omit<SummaryCall, "text">) {
    super("the model declined to summarize this item");
  }
}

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
 */
export function summaryCall(opts: SummarizerOptions = {}): (input: string) => Promise<SummaryCall> {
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
  return async (input) => {
    let result;
    for await (const message of run({ prompt: input, options })) {
      if (message.type === "result") result = message;
    }
    if (!result) throw new Error("Claude Code exited without a result");
    const call = {
      model: Object.keys(result.modelUsage)[0] ?? model,
      stop_reason: result.stop_reason,
      usage: { input_tokens: result.usage.input_tokens, output_tokens: result.usage.output_tokens },
      request: { model, system: SYSTEM_PROMPT, input },
    };
    if (result.subtype !== "success") throw new Error(result.errors.join("; ") || result.subtype);
    if (result.is_error) throw new Error(result.result || "Claude Code returned an error");
    if (result.stop_reason === "refusal") throw new RefusalError(call);
    const text = result.result.trim();
    if (!text) throw new Error(`empty purpose (stop_reason: ${result.stop_reason})`);
    return { ...call, text };
  };
}

/** The `Summarize` function `SummaryWorker` calls. */
export function claudeSummarizer(opts: SummarizerOptions = {}): Summarize {
  const call = summaryCall(opts);
  return async (input) => (await call(input)).text;
}
