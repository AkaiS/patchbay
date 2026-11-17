---
id: req-20261117-show-new-edges-created-by-a-diff
kind: request
title: Show new edges created by a diff
status: done
created: 2026-11-17T23:23:55.029Z
parent: prd-patchbay
accepted_diffs:
  - node: src-new-calls
    field: effects_declared
    unit: committedContracts
    op: add
    value: process_spawn
    at: 2026-11-17T23:33:58.995Z
    source: extractor
  - node: src-new-calls
    field: effects_declared
    unit: readNewCalls
    op: add
    value: process_spawn
    at: 2026-11-17T23:33:58.995Z
    source: extractor
  - node: src-modules
    field: exports_declared
    op: add
    value: "callEdges(tree: Tree, newCalls?: Set<string>): GraphEdge[]"
    at: 2026-11-17T23:40:26.654Z
    source: extractor
  - node: src-modules
    field: exports_declared
    op: remove
    value: "callEdges(tree: Tree): GraphEdge[]"
    at: 2026-11-17T23:40:26.654Z
    source: extractor
  - node: src-new-calls
    field: exports_declared
    op: add
    value: "callPairs(c: CallSource): NewCall[]"
    at: 2026-11-17T23:40:26.654Z
    source: extractor
  - node: src-new-calls
    field: exports_declared
    op: add
    value: "committedContracts(root: string): Map<string, CallSource | null>"
    at: 2026-11-17T23:40:26.654Z
    source: extractor
  - node: src-new-calls
    field: exports_declared
    op: add
    value: interface CallSource
    at: 2026-11-17T23:40:26.654Z
    source: extractor
  - node: src-new-calls
    field: exports_declared
    op: add
    value: "newCalls(current: (CallSource & { contract_file: string; })[],
      committed: Map<string, CallSource | null>): NewCall[]"
    at: 2026-11-17T23:40:26.654Z
    source: extractor
  - node: src-new-calls
    field: exports_declared
    op: add
    value: "readNewCalls(root: string, contracts: ContractDoc[]): NewCall[]"
    at: 2026-11-17T23:40:26.654Z
    source: extractor
  - node: src-server-api
    field: exports_declared
    op: add
    value: interface NewCall
    at: 2026-11-17T23:40:26.654Z
    source: extractor
built_at: 2026-11-17T23:34:33.197Z
committed_at: 2026-11-17T23:40:43.665Z
---
I want to be able to see the new edges that are created on a diff.
