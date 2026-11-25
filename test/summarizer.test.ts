import { describe, expect, it } from "vitest";
import type { Options, query } from "@anthropic-ai/claude-agent-sdk";
import { isLoginError, RefusalError, summaryCall, SYSTEM_PROMPT } from "../src/summarizer.ts";

/** A stand-in for the Agent SDK's `query` that records its options and yields one result message. */
function fakeQuery(result: Record<string, unknown>) {
  const calls: Array<{ prompt: string; options: Options }> = [];
  const run = (async function* ({ prompt, options }: { prompt: string; options: Options }) {
    calls.push({ prompt, options });
    yield { type: "system", subtype: "init" };
    yield {
      type: "result",
      subtype: "success",
      is_error: false,
      result: "",
      stop_reason: "end_turn",
      usage: { input_tokens: 100, output_tokens: 20 },
      total_cost_usd: 0.01,
      duration_ms: 900,
      modelUsage: { [options.model!]: { inputTokens: 100, outputTokens: 20, cacheReadInputTokens: 3000, cacheCreationInputTokens: 0 } },
      ...result,
    };
  }) as unknown as typeof query;
  return { run, calls };
}

describe("summaryCall", () => {
  it("runs one turn on the chosen model with the summarizer prompt, no tools and no settings", async () => {
    const { run, calls } = fakeQuery({ result: " Adds two numbers. " });
    const ok = await summaryCall({ model: "claude-haiku-5-5", run })("<contract>…</contract>");
    expect(ok).toMatchObject({ text: "Adds two numbers.", model: "claude-haiku-5-5" });
    expect(ok.usage).toEqual({
      model: "claude-haiku-5-5",
      input_tokens: 100,
      output_tokens: 20,
      cache_read_input_tokens: 3000,
      cache_creation_input_tokens: 0,
      cost_usd: 0.01,
      duration_ms: 900,
    });
    expect(calls[0].prompt).toBe("<contract>…</contract>");
    expect(calls[0].options).toMatchObject({
      model: "claude-haiku-5-5",
      systemPrompt: SYSTEM_PROMPT,
      tools: [],
      maxTurns: 1,
      effort: "low",
      settingSources: [],
      mcpServers: {},
      strictMcpConfig: true,
      persistSession: false,
    });
  });

  it("throws RefusalError on a refusal, and the error text on a failed turn", async () => {
    await expect(summaryCall({ run: fakeQuery({ stop_reason: "refusal" }).run })("x")).rejects.toBeInstanceOf(RefusalError);
    const loggedOut = summaryCall({ run: fakeQuery({ is_error: true, result: "Not logged in · Please run /login" }).run })("x");
    await expect(loggedOut).rejects.toThrow("Not logged in");
    expect(isLoginError("Not logged in · Please run /login")).toBe(true);
    expect(isLoginError("529 overloaded")).toBe(false);
    const maxTurns = summaryCall({ run: fakeQuery({ subtype: "error_max_turns", errors: [] }).run })("x");
    await expect(maxTurns).rejects.toThrow("error_max_turns");
  });
});
