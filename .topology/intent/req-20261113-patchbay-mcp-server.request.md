---
id: req-20261113-patchbay-mcp-server
kind: request
title: Patchbay MCP server
status: done
created: 2026-11-13T09:21:00.134Z
parent: prd-patchbay
accepted_diffs:
  - node: src-agent-diffs
    field: effects_declared
    unit: stageAgentDiff
    op: add
    value: fs_read
    at: 2026-11-13T18:10:22.552Z
  - node: src-mcp-server
    field: effects_declared
    unit: sdkMcpServer
    op: add
    value: fs_read
    at: 2026-11-13T18:10:22.552Z
  - node: src-mcp-server
    field: effects_declared
    unit: serveStdio
    op: add
    value: fs_read
    at: 2026-11-13T18:10:22.552Z
  - node: src-mcp-tools
    field: effects_declared
    unit: patchbayTools
    op: add
    value: fs_read
    at: 2026-11-13T18:10:22.552Z
  - node: src-agent-diffs
    field: effects_declared
    unit: dropAgentDiffs
    op: add
    value: fs_write
    at: 2026-11-13T18:10:34.902Z
  - node: src-agent-diffs
    field: effects_declared
    unit: stageAgentDiff
    op: add
    value: fs_write
    at: 2026-11-13T18:10:34.902Z
  - node: src-agent-diffs
    field: effects_declared
    unit: dropAgentDiffs
    op: add
    value: fs_read
    at: 2026-11-13T18:44:38.489Z
  - node: src-agent-diffs
    field: effects_declared
    unit: readAgentDiffs
    op: add
    value: fs_read
    at: 2026-11-13T18:44:38.489Z
  - node: src-agent-diffs
    field: exports_declared
    op: add
    value: "dropAgentDiffs(root: string, ids: Set<string>): void"
    at: 2026-11-13T18:44:38.489Z
  - node: src-agent-diffs
    field: exports_declared
    op: add
    value: interface StageDiffInput
    at: 2026-11-13T18:44:38.489Z
  - node: src-agent-diffs
    field: exports_declared
    op: add
    value: "readAgentDiffs(root: string): StagedDiff[]"
    at: 2026-11-13T18:44:38.489Z
  - node: src-drift
    field: exports_declared
    op: add
    value: "applyDiffs(current: string[], field: DiffField, diffs: StagedDiff[]):
      string[]"
    at: 2026-11-13T18:44:38.489Z
  - node: src-drift
    field: exports_declared
    op: add
    value: 'const AGENT_FIELDS: readonly ["effects_declared", "intent", "invariants"]'
    at: 2026-11-13T18:44:38.489Z
  - node: src-drift
    field: exports_declared
    op: add
    value: 'diffId(node: string, field: DiffField, op: "add" | "remove", value:
      string, unit?: string | undefined): string'
    at: 2026-11-13T18:44:38.489Z
  - node: src-drift
    field: exports_declared
    op: add
    value: type AgentField
    at: 2026-11-13T18:44:38.489Z
  - node: src-drift
    field: exports_declared
    op: add
    value: type DiffField
    at: 2026-11-13T18:44:38.489Z
  - node: src-drift
    field: exports_declared
    op: remove
    value: 'applyDiffs(current: string[], field: "effects_declared" |
      "exports_declared" | "enforced_by", diffs: StagedDiff[]): string[]'
    at: 2026-11-13T18:44:38.489Z
  - node: src-drift
    field: exports_declared
    op: remove
    value: 'diffId(node: string, field: "effects_declared" | "exports_declared" |
      "enforced_by", op: "add" | "remove", value: string, unit?: string |
      undefined): string'
    at: 2026-11-13T18:44:38.489Z
  - node: src-mcp-server
    field: effects_declared
    unit: sdkMcpServer
    op: add
    value: fs_write
    at: 2026-11-13T18:44:38.489Z
  - node: src-mcp-server
    field: effects_declared
    unit: sdkMcpServer
    op: add
    value: process_spawn
    at: 2026-11-13T18:44:38.489Z
  - node: src-mcp-server
    field: effects_declared
    unit: sdkMcpServer
    op: add
    value: clock
    at: 2026-11-13T18:44:38.489Z
  - node: src-mcp-server
    field: effects_declared
    unit: serveStdio
    op: add
    value: fs_write
    at: 2026-11-13T18:44:38.489Z
  - node: src-mcp-server
    field: effects_declared
    unit: serveStdio
    op: add
    value: process_spawn
    at: 2026-11-13T18:44:38.489Z
  - node: src-mcp-server
    field: effects_declared
    unit: serveStdio
    op: add
    value: clock
    at: 2026-11-13T18:44:38.489Z
  - node: src-mcp-server
    field: exports_declared
    op: add
    value: 'const MCP_NAME: "patchbay"'
    at: 2026-11-13T18:44:38.489Z
  - node: src-mcp-server
    field: exports_declared
    op: add
    value: "sdkToolName(name: string): string"
    at: 2026-11-13T18:44:38.489Z
  - node: src-mcp-server
    field: exports_declared
    op: add
    value: "serveStdio(root: string): Promise<void>"
    at: 2026-11-13T18:44:38.489Z
  - node: src-mcp-tools
    field: effects_declared
    unit: patchbayTools
    op: add
    value: fs_write
    at: 2026-11-13T18:44:38.489Z
  - node: src-mcp-tools
    field: effects_declared
    unit: patchbayTools
    op: add
    value: process_spawn
    at: 2026-11-13T18:44:38.489Z
  - node: src-mcp-tools
    field: effects_declared
    unit: patchbayTools
    op: add
    value: clock
    at: 2026-11-13T18:44:38.489Z
  - node: src-mcp-tools
    field: exports_declared
    op: add
    value: interface PatchbayTool
    at: 2026-11-13T18:44:38.489Z
  - node: ui-src-cards
    field: exports_declared
    op: add
    value: "diffTitle(d: StagedDiff, broken: boolean): string"
    at: 2026-11-13T18:44:38.489Z
---
Go for it (step 5: Discussions and the Patchbay MCP server)
