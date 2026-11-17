---
id: req-20261117-locked-contracts
kind: request
title: Locked contracts
status: done
created: 2026-11-17T19:02:19.540Z
parent: prd-patchbay
accepted_diffs:
  - node: src-builds
    field: effects_declared
    unit: pathPermission
    op: add
    value: fs_read
    at: 2026-11-17T19:10:53.755Z
    source: extractor
  - node: src-builds
    field: exports_declared
    op: add
    value: "pathPermission(root: string, name: string, input: Record<string,
      unknown>, task?: string, mayEditLocked?: ReadonlySet<string>): Permission"
    at: 2026-11-17T19:10:53.755Z
    source: extractor
  - node: src-builds
    field: exports_declared
    op: add
    value: type Permission
    at: 2026-11-17T19:10:53.755Z
    source: extractor
  - node: src-builds
    field: exports_declared
    op: remove
    value: "pathPermission(root: string, name: string, input: Record<string,
      unknown>, task?: string): { allow: true; edit?: string | undefined; } | {
      allow: false; message: string; }"
    at: 2026-11-17T19:10:53.755Z
    source: extractor
  - node: src-drift
    field: exports_declared
    op: add
    value: 'const AGENT_FIELDS: readonly ["effects_declared", "intent",
      "invariants", "locked"]'
    at: 2026-11-17T19:10:53.755Z
    source: extractor
  - node: src-drift
    field: exports_declared
    op: remove
    value: 'const AGENT_FIELDS: readonly ["effects_declared", "intent", "invariants"]'
    at: 2026-11-17T19:10:53.755Z
    source: extractor
  - node: src-topology-write
    field: effects_declared
    unit: lockedSources
    op: add
    value: fs_read
    at: 2026-11-17T19:10:53.755Z
    source: extractor
  - node: src-topology-write
    field: effects_declared
    unit: setLocked
    op: add
    value: fs_read
    at: 2026-11-17T19:10:53.755Z
    source: extractor
  - node: src-topology-write
    field: effects_declared
    unit: setLocked
    op: add
    value: fs_write
    at: 2026-11-17T19:10:53.755Z
    source: extractor
  - node: src-topology-write
    field: exports_declared
    op: add
    value: "lockedSources(root: string): Map<string, string>"
    at: 2026-11-17T19:10:53.755Z
    source: extractor
  - node: src-topology-write
    field: exports_declared
    op: add
    value: "setLocked(root: string, id: string, locked: boolean): boolean"
    at: 2026-11-17T19:10:53.755Z
    source: extractor
committed_at: 2026-11-17T19:11:06.088Z
---
Yes, locked contracts (SPEC §9 step 6b: locked Contract Nodes that only change contract-first, §3.1, §7.2, §7.3, §7.5)
