import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import type { Summarize } from "./summaries.ts";

/** Model used by `serve` unless `--summary-model` names another. */
export const SUMMARY_MODEL = "claude-opus-5-5";

/** Models the summarizer is configured for. `evals/summaries/` compares them. */
export const SUMMARY_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"] as const;

/**
 * Models that accept `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`).
 * On a refusal, the API re-runs the request on another model inside the same call.
 * Claude Haiku 5.5 rejects the parameter with a 400.
 */
const ACCEPTS_FALLBACKS = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);

/**
 * The fixed instructions for every purpose. Each request's user message is a target's
 * `input` from `summaryTargets`: the code facts, linked intent and the current purpose.
 */
export const SYSTEM_PROMPT = `You write the purpose of one function, file or module in a TypeScript codebase. Patchbay shows the purpose under the item's name on a canvas, so a reader can see what the item does without opening the code.

A purpose says what the item does for its callers: what it takes, what it returns or changes, and any side effect a caller must know about. Write one or two plain sentences, at most 40 words. Name things by their names in the code. Do not describe how it is implemented line by line, and do not praise or judge the code.

Linked intent (PRDs, decisions) explains why the item exists. Use it only to pick the words the project already uses; the purpose must describe what the code does now, even where the intent says otherwise.

If <current_purpose> is present and is still accurate for the code you are given, return it unchanged, character for character. Rewrite it only when it is wrong or missing something a caller needs.

Output only the purpose text: no heading, no quotes, no preamble.`;

/** Whether the SDK can find credentials: an API key or token in the environment, or an `ant auth login` profile. */
export function hasCredentials(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_PROFILE) return true;
  if (env.ANTHROPIC_FEDERATION_RULE_ID && env.ANTHROPIC_ORGANIZATION_ID) return true;
  const configDir =
    env.ANTHROPIC_CONFIG_DIR ?? path.join(env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config"), "anthropic");
  try {
    return fs.readdirSync(path.join(configDir, "configs")).some((f) => f.endsWith(".json"));
  } catch {
    return false;
  }
}

export interface SummarizerOptions {
  model?: string;
  client?: Anthropic;
  /** Send `fallbacks: "default"` where the model accepts it. The eval turns it off to measure one model. */
  fallbacks?: boolean;
}

/** One summarizer call with the fields an eval needs. */
export interface SummaryCall {
  text: string;
  /** Model that served the response, from the response. */
  model: string;
  stop_reason: string | null;
  usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };
  /** The exact request body, for eval transcripts. */
  request: { model: string; system: string; input: string };
}

export class RefusalError extends Error {
  constructor(readonly call: Omit<SummaryCall, "text">) {
    super("the model declined to summarize this item");
  }
}

/**
 * One Messages API call per target, at low effort: a purpose is short and the input
 * holds every fact it needs.
 */
export function summaryCall(opts: SummarizerOptions = {}): (input: string) => Promise<SummaryCall> {
  const model = opts.model ?? SUMMARY_MODEL;
  const client = opts.client ?? new Anthropic();
  const fallbacks = (opts.fallbacks ?? true) && ACCEPTS_FALLBACKS.has(model);
  return async (input) => {
    const body = {
      model,
      max_tokens: 4000,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user" as const, content: input }],
      output_config: { effort: "low" as const },
    };
    const message = fallbacks
      ? await client.beta.messages.create({ ...body, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" })
      : await client.beta.messages.create(body);
    const call = {
      model: message.model,
      stop_reason: message.stop_reason,
      usage: message.usage,
      request: { model, system: SYSTEM_PROMPT, input },
    };
    if (message.stop_reason === "refusal") throw new RefusalError(call);
    const text = message.content
      .flatMap((b) => (b.type === "text" ? [b.text] : []))
      .join("")
      .trim();
    if (!text) throw new Error(`empty purpose (stop_reason: ${message.stop_reason})`);
    return { ...call, text };
  };
}

/** The `Summarize` function `SummaryWorker` calls. */
export function anthropicSummarizer(opts: SummarizerOptions = {}): Summarize {
  const call = summaryCall(opts);
  return async (input) => (await call(input)).text;
}
