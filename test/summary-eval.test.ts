import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { formatCheck, judge, JUDGE_MODEL } from "../evals/summaries/judge.ts";
import { RefusalError, summaryCall } from "../src/summarizer.ts";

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

describe("summaryCall", () => {
  it("sends fallbacks only to models that accept them, and only when asked", async () => {
    const { client, bodies } = fakeClient(() => text("Adds two numbers."));
    await summaryCall({ model: "claude-opus-5-5", client })("x");
    await summaryCall({ model: "claude-haiku-5-5", client })("x");
    await summaryCall({ model: "claude-opus-5-5", client, fallbacks: false })("x");
    expect(bodies.map((b) => b.fallbacks ?? null)).toEqual(["default", null, null]);
    expect(bodies.every((b) => (b.output_config as { effort: string }).effort === "low")).toBe(true);
  });

  it("returns the served model and usage, and throws RefusalError with them on a refusal", async () => {
    const ok = await summaryCall({ client: fakeClient(() => text(" Adds. ")).client })("x");
    expect(ok).toMatchObject({ text: "Adds.", model: "claude-opus-5-5", usage: { input_tokens: 100 } });
    const refused = summaryCall({ client: fakeClient(() => ({ stop_reason: "refusal", content: [] })).client })("x");
    await expect(refused).rejects.toBeInstanceOf(RefusalError);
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
