---
id: req-20261116-build-commit-contract
kind: request
title: Build Commit contract
status: done
created: 2026-11-16T20:21:59.373Z
parent: prd-patchbay
accepted_diffs:
  - node: src-commit
    field: exports_declared
    op: add
    value: "commitReady(nodes: IntentNode[], staged: { request?: string | null |
      undefined; }[], request: string): boolean"
    at: 2026-11-16T21:16:46.205Z
    source: extractor
  - node: src-commit
    field: exports_declared
    op: add
    value: "uncommitted(nodes: IntentNode[], request: string): { diffs:
      AcceptedDiff[]; nodes: IntentNode[]; }"
    at: 2026-11-16T21:16:46.205Z
    source: extractor
  - node: src-git
    field: effects_declared
    unit: commitContract
    op: add
    value: fs_read
    at: 2026-11-16T21:16:46.205Z
    source: extractor
  - node: src-git
    field: effects_declared
    unit: commitContract
    op: add
    value: fs_write
    at: 2026-11-16T21:16:46.205Z
    source: extractor
  - node: src-git
    field: effects_declared
    unit: commitContract
    op: add
    value: process_spawn
    at: 2026-11-16T21:16:46.205Z
    source: extractor
  - node: src-git
    field: effects_declared
    unit: commitContract
    op: add
    value: clock
    at: 2026-11-16T21:16:46.205Z
    source: extractor
  - node: src-git
    field: effects_declared
    unit: isGitRepo
    op: add
    value: process_spawn
    at: 2026-11-16T21:16:46.205Z
    source: extractor
  - node: src-git
    field: exports_declared
    op: add
    value: class CommitRefused
    at: 2026-11-16T21:16:46.205Z
    source: extractor
  - node: src-git
    field: exports_declared
    op: add
    value: "commitContract(root: string, id: string, now?: Date): { hash: string;
      files: string[]; }"
    at: 2026-11-16T21:16:46.205Z
    source: extractor
  - node: src-git
    field: exports_declared
    op: add
    value: "isGitRepo(root: string): boolean"
    at: 2026-11-16T21:16:46.205Z
    source: extractor
  - node: src-server-server
    field: effects_declared
    unit: actOnDiffs
    op: add
    value: process_spawn
    at: 2026-11-16T21:16:46.205Z
    source: extractor
  - node: src-server-server
    field: effects_declared
    unit: readGraph
    op: add
    value: process_spawn
    at: 2026-11-16T21:16:46.205Z
    source: extractor
  - node: ui-src-stagedpanel
    field: exports_declared
    op: add
    value: "CommitButton({ request, intent, staged, commit }: { request: string;
      intent: IntentNode[]; staged: StagedDiff[]; commit(id: string): void; }):
      Element | null"
    at: 2026-11-16T21:16:46.205Z
    source: extractor
committed_at: 2026-11-16T21:17:23.257Z
---
Update the stale line and then build it
