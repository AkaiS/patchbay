import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import type { McpSdkServerConfigWithInstance } from "@anthropic-ai/claude-agent-sdk";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { patchbayTools } from "./tools.ts";
import type { PatchbayTool, ToolOptions } from "./tools.ts";

export const MCP_NAME = "patchbay";

const INSTRUCTIONS = `Patchbay shows this repo as Contract Nodes (one per source file: exports, functions, side effects, tests) and Intent Nodes (PRD, ADRs, tickets, invariants, requests). Before changing code for the user, call start_request with their words; call finish_request when done. Read nodes with read_node, search_nodes and list_neighbors before reading source. Changes to authored contract fields and new Intent Nodes are only proposed (stage_diff, add_intent): the user accepts or reverts them in Patchbay.`;

const textResult = async (t: PatchbayTool, args: Record<string, unknown>) => {
  try {
    return { content: [{ type: "text" as const, text: await t.handler(args) }] };
  } catch (error) {
    return { content: [{ type: "text" as const, text: error instanceof Error ? error.message : String(error) }], isError: true };
  }
};

/** Tool names as an Agent SDK session sees them, for `allowedTools`. */
export const sdkToolName = (name: string) => `mcp__${MCP_NAME}__${name}`;

/**
 * The tools as an in-process Agent SDK MCP server, for Discussions (SPEC §7.3).
 * `include` filters them, e.g. read-only tools until Resolve.
 */
export function sdkMcpServer(root: string, include: (t: PatchbayTool) => boolean = () => true, opts: ToolOptions = {}): McpSdkServerConfigWithInstance {
  const tools = patchbayTools(root, opts).filter(include);
  return createSdkMcpServer({
    name: MCP_NAME,
    version: "0.0.1",
    instructions: INSTRUCTIONS,
    tools: tools.map((t) => tool(t.name, t.description, t.shape, (args) => textResult(t, args as Record<string, unknown>), { annotations: { readOnlyHint: t.readOnly } })),
  });
}

/** `patchbay mcp [dir]`: the tools over stdio, for Claude Code or any MCP client. */
export async function serveStdio(root: string): Promise<void> {
  const server = new McpServer({ name: MCP_NAME, version: "0.0.1" }, { instructions: INSTRUCTIONS });
  for (const t of patchbayTools(root)) {
    server.registerTool(
      t.name,
      { description: t.description, inputSchema: t.shape, annotations: { readOnlyHint: t.readOnly } },
      (args: Record<string, unknown>) => textResult(t, args),
    );
  }
  await server.connect(new StdioServerTransport());
}
