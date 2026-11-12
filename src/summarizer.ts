import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import type { Summarize } from "./summaries.ts";

export const SUMMARY_MODEL = "claude-opus-5-5";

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

/**
 * One Messages API call per target. Low effort: a purpose is short and the input holds
 * every fact it needs. Server-side fallback lets the API retry on another model when
 * `claude-opus-5-5` is overloaded, instead of failing the target.
 */
export function anthropicSummarizer(client = new Anthropic()): Summarize {
  return async (input) => {
    const message = await client.beta.messages.create({
      model: SUMMARY_MODEL,
      max_tokens: 4000,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: input }],
      output_config: { effort: "low" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
    if (message.stop_reason === "refusal") throw new Error("the model declined to summarize this item");
    const text = message.content
      .flatMap((b) => (b.type === "text" ? [b.text] : []))
      .join("")
      .trim();
    if (!text) throw new Error(`empty purpose (stop_reason: ${message.stop_reason})`);
    return text;
  };
}
