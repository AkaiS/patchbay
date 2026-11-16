---
id: req-20261116-build-from-a-ticket
kind: request
title: Build from a ticket
status: done
created: 2026-11-16T23:00:46.231Z
parent: prd-patchbay
accepted_diffs:
  - node: src-builds
    field: exports_declared
    op: add
    value: "changedNodes(goal: AcceptedDiff[], edited: string[]): string[]"
    at: 2026-11-16T23:14:52.677Z
    source: extractor
  - node: src-builds
    field: exports_declared
    op: add
    value: "runChecks(root: string, nodes: string[]): Promise<BuildCheck[]>"
    at: 2026-11-16T23:14:52.677Z
    source: extractor
  - node: src-builds
    field: exports_declared
    op: remove
    value: "runChecks(root: string, goal: AcceptedDiff[]): Promise<BuildCheck[]>"
    at: 2026-11-16T23:14:52.677Z
    source: extractor
  - node: src-commit
    field: exports_declared
    op: add
    value: "buildTickets(nodes: IntentNode[], request: string): IntentNode[]"
    at: 2026-11-16T23:14:52.677Z
    source: extractor
  - node: src-commit
    field: exports_declared
    op: add
    value: "needsBuild(nodes: IntentNode[], request: string): boolean"
    at: 2026-11-16T23:14:52.677Z
    source: extractor
  - node: ui-src-stagedpanel
    field: exports_declared
    op: add
    value: "CommitButton({ request, intent, staged, builds, commit }: { request:
      string; intent: IntentNode[]; staged: StagedDiff[]; builds: Build[];
      commit(id: string): void; }): Element | null"
    at: 2026-11-16T23:14:52.677Z
    source: extractor
  - node: ui-src-stagedpanel
    field: exports_declared
    op: remove
    value: "CommitButton({ request, intent, staged, commit }: { request: string;
      intent: IntentNode[]; staged: StagedDiff[]; commit(id: string): void; }):
      Element | null"
    at: 2026-11-16T23:14:52.677Z
    source: extractor
committed_at: 2026-11-16T23:14:55.863Z
---
Yes, start it (spec and build Build-from-a-ticket: buildGoal counts committed tickets accepted under the request, the Build prompt carries the ticket's body and Done when; hide Commit contract while a build is done)
