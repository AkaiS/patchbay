import type { Options, query } from "@anthropic-ai/claude-agent-sdk";
import { InMemorySpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace-base";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extract } from "../src/extract/index.ts";
import { readGraph } from "../src/server/server.ts";
import { SummaryWorker } from "../src/summaries.ts";
import { claudeSummarizer } from "../src/summarizer.ts";
import { startTelemetry } from "../src/telemetry.ts";
import { writeTopology } from "../src/topology/write.ts";

// This repo may hold a real `.logfire/` credential: the tests must never find it.
process.env.LOGFIRE_CREDENTIALS_DIR = fs.mkdtempSync(`${os.tmpdir()}/patchbay-no-logfire-`);
delete process.env.LOGFIRE_TOKEN;

/**
 * Stands in for the Agent SDK's `query`: no model is called. The first call for `ping` is
 * refused; every other prompt gets a purpose made from its first line.
 */
let refused = false;
const fakeQuery = (async function* ({ prompt, options }: { prompt: string; options: Options }) {
  const refuse = !refused && prompt.startsWith("Write the purpose of the function `ping`");
  if (refuse) { refused = true; }
  yield {
    type: "result",
    subtype: "success",
    is_error: false,
    result: refuse ? "" : `P: ${prompt.split("\n")[0]}`,
    stop_reason: refuse ? "refusal" : "end_turn",
    total_cost_usd: 0.01,
    duration_ms: 900,
    modelUsage: { [options.model!]: { inputTokens: 100, outputTokens: 20, cacheReadInputTokens: 3000, cacheCreationInputTokens: 0 } },
  };
}) as unknown as typeof query;

describe("Purpose traces (SPEC §7.6)", () => {
  it("makes a span per summary call, with the target, model, outcome and usage, under a span per batch", async () => {
    const exporter = new InMemorySpanExporter();
    expect(startTelemetry("0.0.0", [new SimpleSpanProcessor(exporter)])).toBe(true);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-purpose-trace-"));
    fs.cpSync(path.join(import.meta.dirname, "fixtures/basic"), root, { recursive: true });
    writeTopology(extract(root), { seed: true });

    const errors: Array<string> = [];
    const worker = new SummaryWorker(root, () => readGraph(root).contracts, claudeSummarizer({ model: "claude-haiku-5-5", run: fakeQuery }), {
      onProgress: () => {},
      onError: (m) => errors.push(m),
    });
    await worker.kick();
    expect(errors).toEqual(["fn:src/net.ts#ping: the model declined to summarize this item"]);
    // The refusal held back `src/net.ts` and `src`; the next run writes them.
    await worker.kick();
    expect(readGraph(root).summaries.pending).toEqual([]);

    const spans = exporter.getFinishedSpans().filter((s) => s.attributes["logfire.span_type"] !== "pending_span");
    const batches = spans.filter((s) => s.name === "purpose batch");
    const calls = spans.filter((s) => s.name === "purpose call {id}");
    expect(batches.length).toBeGreaterThan(0);
    // Every call is in a batch, and every batch lists its calls' targets.
    for (const c of calls) {
      const batch = batches.find((b) => b.spanContext().spanId === c.parentSpanContext?.spanId)!;
      expect(batch, String(c.attributes.id)).toBeDefined();
      expect(String(batch.attributes.targets).split(",")).toContain(c.attributes.id);
    }
    expect(batches.reduce((n, b) => n + Number(b.attributes.size), 0)).toBe(calls.length);

    const byId = (id: string, outcome = "ok") => calls.find((s) => s.attributes.id === id && s.attributes.outcome === outcome)!.attributes;
    const contractOf = (source: string) => readGraph(root).contracts.find((c) => c.source === source)!.id;
    expect(byId("file:src/pure.ts")).toMatchObject({
      target_kind: "file",
      contract: contractOf("src/pure.ts"),
      model: "claude-haiku-5-5",
      served_model: "claude-haiku-5-5",
      outcome: "ok",
      stop_reason: "end_turn",
      input_tokens: 100,
      output_tokens: 20,
      cache_read_input_tokens: 3000,
      total_cost_usd: 0.01,
      duration_ms: 900,
    });
    expect(byId("fn:src/net.ts#ping", "refusal")).toMatchObject({
      target_kind: "function",
      contract: contractOf("src/net.ts"),
      outcome: "refusal",
      error: "the model declined to summarize this item",
      stop_reason: "refusal",
      input_tokens: 100,
    });
    expect(byId("mod:src")).toMatchObject({ target_kind: "module", module: "src", outcome: "ok" });
  });
});
