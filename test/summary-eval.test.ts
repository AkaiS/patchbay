import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { formatCheck, judge, JUDGE_MODEL } from "../evals/summaries/judge.ts";
import type { Options, query } from "@anthropic-ai/claude-agent-sdk";
import { isLoginError, RefusalError, summaryCall, SYSTEM_PROMPT } from "../src/summarizer.ts";

/** A client whose `beta.messages.create` records the request and returns `reply`. */
function fakeClient(reply: (body: Record<string, unknown>) => Record<string, unknown>) {
  const bodies: Record<string, unknown>[] = [];
  const client = {
    beta: {
      messages: {
        create: async (body: Record<string, unknown>) => {
          bodies.push(body);
          return { model: body.model, usage: { input_tokens: 100, output_tokens: 20 }, stop_reason: "end_turn", ...reply(body) };
        },
      },
    },
  } as unknown as Anthropic;
  return { client, bodies };
}

const text = (t: string) => ({ content: [{ type: "text", text: t }] });

/** A stand-in for the Agent SDK's `query` that records its options and yields one result message. */
function fakeQuery(result: Record<string, unknown>) {
  const calls: { prompt: string; options: Options }[] = [];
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

describe("purpose judge", () => {
  const verdict = (claims: [string, string][], main = true, missing: string[] = []) =>
    text(
      JSON.stringify({
        claims: claims.map(([claim, v]) => ({ claim, verdict: v, evidence: "e" })),
        main_behavior_stated: main,
        missing_caller_facts: missing,
        explanation: "x",
      }),
    );

  it("asks the judge model for structured output and scores the verdict", async () => {
    const { client, bodies } = fakeClient(() => verdict([["returns a + b", "supported"]]));
    const g = await judge(client, "<source>...</source>", "Returns the sum of a and b.");
    expect(bodies[0].model).toBe(JUDGE_MODEL);
    expect((bodies[0].output_config as { format: { type: string } }).format.type).toBe("json_schema");
    expect(g.grade).toEqual({ faithful: 1, complete: 1, format: 1, unsupported: 0 });
  });

  it("fails faithful on any unsupported or contradicted claim, and complete on a missing caller fact", async () => {
    const { client } = fakeClient(() =>
      verdict([["returns a + b", "supported"], ["validates input", "unsupported"], ["is pure", "contradicted"]], true, ["writes a file"]),
    );
    const g = await judge(client, "item", "Returns a + b after validating input; pure.");
    expect(g.grade).toMatchObject({ faithful: 0, complete: 0, unsupported: 2 });
    expect(g.explanation.faithful).toContain('unsupported: "validates input"');
  });

  it("never passes an empty purpose, even if the judge finds no claims to reject", async () => {
    const { client } = fakeClient(() => verdict([], false));
    const g = await judge(client, "item", "");
    expect(g.grade).toMatchObject({ faithful: 0, complete: 0, format: 0 });
  });

  it("attaches the judge's billed usage to a grading failure", async () => {
    const { client } = fakeClient(() => text("not json"));
    await expect(judge(client, "item", "Adds.")).rejects.toMatchObject({ failure_class: "grader", judge_usage: { input_tokens: 100 } });
  });
});

describe("formatCheck", () => {
  it("applies the summarizer prompt's checkable rules", () => {
    expect(formatCheck("Returns the sum of `a` and `b`. Pure.").ok).toBe(true);
    expect(formatCheck("Purpose: adds.").problems).toEqual(["heading or label"]);
    expect(formatCheck('"Adds two numbers."').problems).toEqual(["wrapped in quotes"]);
    expect(formatCheck("One. Two. Three.").problems).toEqual(["3 sentences (limit 2)"]);
    expect(formatCheck(Array(41).fill("w").join(" ")).problems).toEqual(["41 words (limit 40)"]);
  });
});
