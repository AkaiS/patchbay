---
id: req-20261117-touched-nodes-and-narrow-to-these
kind: request
title: Touched nodes and Narrow to these
status: done
created: 2026-11-17T21:52:45.450Z
parent: prd-patchbay
accepted_diffs:
  - node: src-builds
    field: exports_declared
    op: add
    value: "inside(root: string, p: string): string | undefined"
    at: 2026-11-17T23:06:18.857Z
    source: extractor
  - node: src-discussions
    field: effects_declared
    unit: Discussions.narrow
    op: add
    value: fs_read
    at: 2026-11-17T23:06:18.857Z
    source: extractor
  - node: src-discussions
    field: effects_declared
    unit: Discussions.narrow
    op: add
    value: fs_write
    at: 2026-11-17T23:06:18.857Z
    source: extractor
  - node: src-discussions
    field: effects_declared
    unit: Discussions.narrow
    op: add
    value: process_spawn
    at: 2026-11-17T23:06:18.857Z
    source: extractor
  - node: src-discussions
    field: exports_declared
    op: add
    value: "const MAX_BOUND: 20"
    at: 2026-11-17T23:06:18.857Z
    source: extractor
  - node: src-discussions
    field: exports_declared
    op: add
    value: "readTarget(root: string, name: string, input: Record<string, unknown>,
      bySource: Map<string, string>): string | undefined"
    at: 2026-11-17T23:06:18.857Z
    source: extractor
  - node: ui-src-graph
    field: exports_declared
    op: add
    value: "subgraph(edges: AggregatedEdge[], core: string[], neighbors: boolean,
      extra?: string[]): { members: Set<string>; edges: AggregatedEdge[]; }"
    at: 2026-11-17T23:06:18.857Z
    source: extractor
  - node: ui-src-graph
    field: exports_declared
    op: remove
    value: "subgraph(edges: AggregatedEdge[], core: string[], neighbors: boolean): {
      members: Set<string>; edges: AggregatedEdge[]; }"
    at: 2026-11-17T23:06:18.857Z
    source: extractor
committed_at: 2026-11-17T23:06:23.601Z
---
Yes, touched nodes (SPEC §9 step 6b: touched nodes and "Narrow to these", §7.3)
