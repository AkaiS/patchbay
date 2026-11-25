import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { InMemorySpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace-base";
import fs from "node:fs";
import os from "node:os";
import { describe, expect, it } from "vitest";
import { startTelemetry, telemetryEnabled, traceSpan, traceTurn } from "../src/telemetry.ts";

/** A turn: init, a model response with a tool call, its result, a final response, the result. */
const turnMessages = [
  { type: "system", subtype: "init", session_id: "sess-1", model: "claude-test", tools: ["Read", "Edit"] },
  { type: "assistant", message: { id: "msg-1", content: [{ type: "tool_use", id: "tu-1", name: "mcp__patchbay__read_node", input: { id: "src-store" } }], usage: { input_tokens: 10, output_tokens: 5 } } },
  { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "tu-1", content: "the node", is_error: false }] } },
  { type: "assistant", message: { id: "msg-2", content: [{ type: "text", text: "Done." }], usage: { input_tokens: 20, output_tokens: 3 } } },
  { type: "result", subtype: "success", is_error: false, duration_ms: 900, duration_api_ms: 700, num_turns: 2, total_cost_usd: 0.01, usage: { input_tokens: 30, output_tokens: 8, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
] as unknown as Array<SDKMessage>;

async function* stream(ms: Array<SDKMessage>) {
  for (const m of ms) { yield m; }
}

const drain = async (it: AsyncIterable<SDKMessage>) => {
  const out: Array<SDKMessage> = [];
  for await (const m of it) { out.push(m); }
  return out;
};

// This repo may hold a real `.logfire/` credential: the tests must never find it.
process.env.LOGFIRE_CREDENTIALS_DIR = fs.mkdtempSync(`${os.tmpdir()}/patchbay-no-logfire-`);
delete process.env.LOGFIRE_TOKEN;

describe("Telemetry (SPEC §7.6)", () => {
  it("passes messages through with an empty env while off", async () => {
    expect(telemetryEnabled()).toBe(false);
    expect(startTelemetry("0.0.0")).toBe(false);
    let env: Record<string, string> | undefined;
    const out = await drain(traceTurn({ kind: "build", id: "b1", model: "m" }, (e) => ((env = e), stream(turnMessages))));
    expect(out).toEqual(turnMessages);
    expect(env).toEqual({});
  });

  it("traces a turn with model responses, tools and checks, and hands Claude Code its trace", async () => {
    const exporter = new InMemorySpanExporter();
    expect(startTelemetry("0.0.0", [new SimpleSpanProcessor(exporter)])).toBe(true);
    let env: Record<string, string> = {};
    const out = await drain(traceTurn({ kind: "discussion", id: "d1", model: "m", free: true }, (e) => ((env = e), stream(turnMessages))));
    expect(out).toEqual(turnMessages);
    await traceSpan("discussion checks {id}", { id: "d1" }, async () => "ok");

    const spans = exporter.getFinishedSpans();
    // Logfire also exports a pending placeholder, so a running turn shows in Live.
    const turn = spans.find((s) => s.name === "discussion turn {id}" && s.attributes["logfire.span_type"] === "span")!;
    expect(turn.attributes).toMatchObject({ id: "d1", free: true, session_id: "sess-1", num_turns: 2, total_cost_usd: 0.01, model_responses: 2, last_text: "Done." });
    const children = spans.filter((s) => s.parentSpanContext?.spanId === turn.spanContext().spanId && s.attributes["logfire.span_type"] !== "pending_span");
    expect(children.map((s) => s.attributes["logfire.msg"])).toEqual(["model response 1: tool_use", "tool read_node", "model response 2: text"]);
    expect(children[1].attributes).toMatchObject({ tool: "read_node", output_chars: 8, is_error: false });
    expect(spans.some((s) => s.name === "discussion checks {id}")).toBe(true);

    // Claude Code exports to the same project, under the turn's trace.
    expect(env.CLAUDE_CODE_ENABLE_TELEMETRY).toBe("1");
    expect(env.TRACEPARENT).toBe(`00-${turn.spanContext().traceId}-${turn.spanContext().spanId}-01`);
    expect(env.OTEL_RESOURCE_ATTRIBUTES).toContain("patchbay.kind=discussion,patchbay.id=d1");
    expect(env.OTEL_EXPORTER_OTLP_ENDPOINT).toMatch(/^https:\/\/logfire-/);
  });
});
