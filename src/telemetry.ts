import fs from "node:fs";
import path from "node:path";
import { context, trace } from "@opentelemetry/api";
import type { Span } from "@opentelemetry/api";
import { configure, forceFlush, logfireConfig, reportError, resolveBaseUrl, span as logfireSpan, startPendingSpan } from "@pydantic/logfire-node";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { SpanProcessor } from "@opentelemetry/sdk-trace-base";

/**
 * Traces of Patchbay's agent turns, sent to Logfire (SPEC §7.6). Off unless `LOGFIRE_TOKEN` is
 * set in the environment that starts Patchbay, or the Logfire CLI wrote a project credential
 * (`logfire init`) where the SDK looks for it. Patchbay never stores the token.
 */

let enabled = false;

/** True once `startTelemetry` configured Logfire. */
export const telemetryEnabled = () => enabled;

/**
 * Configure Logfire for the server process. Returns false, and does nothing, without
 * `LOGFIRE_TOKEN` or a credential file. Tests pass `local` span processors instead: nothing is sent.
 */
export function startTelemetry(version: string, local?: Array<SpanProcessor>): boolean {
  if (enabled) { return true; }
  if (!process.env.LOGFIRE_TOKEN && !hasCredentialFile() && !local) { return false; }
  configure({
    ...(local ? { additionalSpanProcessors: local, sendToLogfire: false, console: false } : {}),
    serviceName: process.env.LOGFIRE_SERVICE_NAME ?? "patchbay",
    serviceVersion: version,
    environment: process.env.LOGFIRE_ENVIRONMENT ?? "local",
    ...(local ? {} : { sendToLogfire: "if-token-present" as const }),
    metrics: false,
    // The Claude Code session id joins a turn to Claude Code's own telemetry: keep it.
    scrubbing: { safeKeys: ["session_id"] },
    // Only the spans below: the server's own HTTP and file reads would bury them.
    nodeAutoInstrumentations: {
      "@opentelemetry/instrumentation-fs": { enabled: false },
      "@opentelemetry/instrumentation-http": { enabled: false },
      "@opentelemetry/instrumentation-net": { enabled: false },
      "@opentelemetry/instrumentation-dns": { enabled: false },
    },
  });
  enabled = true;
  return true;
}

/** The project credential `logfire init` writes, read by the SDK itself: `LOGFIRE_CREDENTIALS_DIR`, else `.logfire/` in the working directory. */
const hasCredentialFile = () => fs.existsSync(path.join(process.env.LOGFIRE_CREDENTIALS_DIR ?? path.join(process.cwd(), ".logfire"), "logfire_credentials.json"));

/** The write token the SDK resolved, from `LOGFIRE_TOKEN` or the credential file. */
const writeToken = () => {
  const t = logfireConfig.token;
  return typeof t === "string" && t ? t : (process.env.LOGFIRE_TOKEN ?? "");
};

/** Send what is queued, e.g. before the process exits. */
export async function flushTelemetry(): Promise<void> {
  if (enabled) { await forceFlush().catch(() => {}); }
}

/** Text cut to `max` characters, for span attributes. */
const cut = (s: string, max = 2000) => (s.length > max ? `${s.slice(0, max)}…` : s);

/** Short name of an MCP tool: `mcp__patchbay__read_node` → `read_node`. */
const shortTool = (name: string) => name.replace(/^mcp__[^_]+__/, "");

/** What a turn is for: the attributes of its span. */
export interface TurnInfo {
  /** `discussion` or `build`. */
  kind: "discussion" | "build";
  /** The Discussion or Build id. */
  id: string;
  model: string;
  /** e.g. free mode, resolve, a check retry. */
  [attr: string]: string | number | boolean;
}

/**
 * Environment for the Claude Code process of one turn, so Claude Code exports its own events,
 * metrics and (beta) spans to the same Logfire project, under the turn's trace (`TRACEPARENT`).
 * The token is the one the SDK resolved, handed to the child process only.
 * A variable already set in Patchbay's environment wins, e.g. `OTEL_LOG_USER_PROMPTS=1`.
 */
export function claudeCodeEnv(turn: Span, info: TurnInfo): Record<string, string> {
  const { traceId, spanId } = turn.spanContext();
  const token = writeToken();
  const env: Record<string, string> = {
    CLAUDE_CODE_ENABLE_TELEMETRY: "1",
    CLAUDE_CODE_ENHANCED_TELEMETRY_BETA: "1",
    OTEL_TRACES_EXPORTER: "otlp",
    OTEL_LOGS_EXPORTER: "otlp",
    OTEL_METRICS_EXPORTER: "otlp",
    OTEL_EXPORTER_OTLP_PROTOCOL: "http/protobuf",
    // The token's region decides the URL, as it does for Patchbay's own spans.
    OTEL_EXPORTER_OTLP_ENDPOINT: logfireConfig.baseUrl || resolveBaseUrl(process.env, undefined, token),
    OTEL_EXPORTER_OTLP_HEADERS: `Authorization=${token}`,
    OTEL_LOG_TOOL_DETAILS: "1",
    OTEL_LOGS_EXPORT_INTERVAL: "2000",
    OTEL_TRACES_EXPORT_INTERVAL: "2000",
    OTEL_METRICS_INCLUDE_ENTRYPOINT: "1",
  };
  for (const k of Object.keys(env)) {
    const value = process.env[k];
    if (value !== undefined) { env[k] = value; }
  }
  env.OTEL_RESOURCE_ATTRIBUTES = [process.env.OTEL_RESOURCE_ATTRIBUTES, `patchbay.kind=${info.kind}`, `patchbay.id=${info.id}`].filter(Boolean).join(",");
  env.TRACEPARENT = `00-${traceId}-${spanId}-01`;
  return env;
}

/**
 * Wrap one agent turn's SDK messages in a span, `<kind> turn {id}`, with children:
 * - `model response`: from the moment the model had everything it needed (the prompt, or the
 *   last tool result) to its next message, with that message's token usage;
 * - `tool {tool}`: from a `tool_use` block to its `tool_result`, with input and output sizes.
 * The turn span gets the SDK session id and the result's duration, cost, turns and usage, so
 * it can be compared with Claude Code's own telemetry for the same session.
 * `start` gets the Claude Code environment of `claudeCodeEnv`, empty without telemetry, and
 * its messages pass through untouched.
 */
export async function* traceTurn(info: TurnInfo, start: (env: Record<string, string>) => AsyncIterable<SDKMessage>): AsyncGenerator<SDKMessage> {
  if (!enabled) {
    yield* start({});
    return;
  }
  const turn = startPendingSpan(`${info.kind} turn {id}`, { ...info });
  const messages = start(claudeCodeEnv(turn, info));
  const parent = trace.setSpan(context.active(), turn);
  const tracer = trace.getTracer("patchbay");
  const tools = new Map<string, Span>();
  const seen = new Set<string>();
  let waiting = new Date();
  let responses = 0;
  try {
    for await (const m of messages) {
      if (m.type === "system" && m.subtype === "init") {
        turn.setAttributes({ session_id: m.session_id, sdk_model: m.model, tool_count: m.tools.length });
      } else if (m.type === "assistant") {
        // One API response can arrive as several messages with the same id, one per content block.
        const msgId = m.message.id ?? `${responses}`;
        if (!seen.has(msgId)) {
          seen.add(msgId);
          responses++;
          const u = m.message.usage;
          const blocks = m.message.content.map((b) => b.type).join(",");
          const span = tracer.startSpan(
            "model response",
            {
              startTime: waiting,
              attributes: {
                "logfire.msg": `model response ${responses}: ${blocks}`,
                n: responses,
                blocks,
                input_tokens: u?.input_tokens ?? 0,
                output_tokens: u?.output_tokens ?? 0,
                cache_read_input_tokens: u?.cache_read_input_tokens ?? 0,
                cache_creation_input_tokens: u?.cache_creation_input_tokens ?? 0,
              },
            },
            parent,
          );
          span.end();
        }
        for (const block of m.message.content) {
          if (block.type === "tool_use") {
            const input = JSON.stringify(block.input ?? {});
            const tool = shortTool(block.name);
            tools.set(
              block.id,
              tracer.startSpan("tool", { attributes: { "logfire.msg": `tool ${tool}`, tool, input: cut(input), input_chars: input.length } }, parent),
            );
          } else if (block.type === "text") {
            turn.setAttribute("last_text", cut(block.text, 500));
          }
        }
        waiting = new Date();
      } else if (m.type === "user" && Array.isArray(m.message.content)) {
        for (const block of m.message.content) {
          if (typeof block !== "object" || block.type !== "tool_result") { continue; }
          const span = tools.get(block.tool_use_id);
          if (!span) { continue; }
          const out = typeof block.content === "string" ? block.content : JSON.stringify(block.content ?? "");
          span.setAttributes({ output_chars: out.length, is_error: block.is_error === true, ...(block.is_error ? { error: cut(out, 500) } : {}) });
          span.end();
          tools.delete(block.tool_use_id);
        }
        waiting = new Date();
      } else if (m.type === "result") {
        turn.setAttributes({
          result: m.subtype,
          is_error: m.is_error,
          duration_ms: m.duration_ms,
          duration_api_ms: m.duration_api_ms,
          num_turns: m.num_turns,
          total_cost_usd: m.total_cost_usd,
          input_tokens: m.usage.input_tokens,
          output_tokens: m.usage.output_tokens,
          cache_read_input_tokens: m.usage.cache_read_input_tokens,
          cache_creation_input_tokens: m.usage.cache_creation_input_tokens,
          model_responses: responses,
        });
      }
      yield m;
    }
  } catch (error) {
    reportError(`${info.kind} turn failed`, error, { id: info.id }, { parentSpan: turn });
    throw error;
  } finally {
    // A tool still open when the turn ended was cut off (abort, error, max turns).
    for (const span of tools.values()) {
      span.setAttribute("unfinished", true);
      span.end();
    }
    turn.end();
  }
}

/**
 * A span around `fn`, e.g. Finish's checks. `fn` gets the span, to add attributes it learns
 * while it runs. Without telemetry, just `fn`, with no span.
 */
export function traceSpan<R>(msg: string, attrs: Record<string, string | number | boolean>, fn: (span?: Span) => Promise<R>): Promise<R> {
  if (!enabled) { return fn(); }
  return logfireSpan(msg, { attributes: attrs, callback: fn });
}
