---
id: req-20261116-build-the-code-change-agent
kind: request
title: Build the code-change agent
status: done
created: 2026-11-16T20:43:06.682Z
parent: prd-patchbay
accepted_diffs:
  - node: src-builds
    field: effects_declared
    unit: Builds.canUseTool
    op: add
    value: fs_read
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: Builds.canUseTool
    op: add
    value: fs_write
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: Builds.constructor
    op: add
    value: fs_read
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: Builds.constructor
    op: add
    value: fs_write
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: Builds.constructor
    op: add
    value: process_spawn
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: Builds.constructor
    op: add
    value: clock
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: Builds.get
    op: add
    value: fs_read
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: Builds.list
    op: add
    value: fs_read
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: Builds.remove
    op: add
    value: fs_read
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: Builds.remove
    op: add
    value: fs_write
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: Builds.start
    op: add
    value: fs_read
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: Builds.start
    op: add
    value: fs_write
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: Builds.start
    op: add
    value: env_read
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: Builds.start
    op: add
    value: process_spawn
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: Builds.start
    op: add
    value: clock
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: Builds.start
    op: add
    value: random
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: Builds.stop
    op: add
    value: fs_read
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: Builds.stop
    op: add
    value: fs_write
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: runChecks
    op: add
    value: fs_read
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: runChecks
    op: add
    value: fs_write
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: runChecks
    op: add
    value: process_spawn
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: runChecks
    op: add
    value: clock
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: exports_declared
    op: add
    value: "buildsDir(root: string): string"
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: exports_declared
    op: add
    value: class Builds
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: exports_declared
    op: add
    value: 'const BUILD_MODEL: "claude-opus-5-5"'
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: exports_declared
    op: add
    value: 'const BUILD_PROMPT: "You change the code of a TypeScript repository so
      it matches contracts its developer accepted in Patchbay. Patchbay shows
      the repo as Contract Nodes (one per source file: exports, functions,
      declare…'
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: exports_declared
    op: add
    value: "const MAX_ATTEMPTS: 4"
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: exports_declared
    op: add
    value: interface Build
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: exports_declared
    op: add
    value: interface BuildCheck
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: exports_declared
    op: add
    value: interface BuildsOptions
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: exports_declared
    op: add
    value: "runChecks(root: string, goal: AcceptedDiff[]): Promise<BuildCheck[]>"
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: exports_declared
    op: add
    value: type BuildState
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-builds
    field: exports_declared
    op: add
    value: type Checker
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-commit
    field: exports_declared
    op: add
    value: "buildGoal(nodes: IntentNode[], request: string): AcceptedDiff[]"
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-git
    field: effects_declared
    unit: commitCode
    op: add
    value: fs_read
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-git
    field: effects_declared
    unit: commitCode
    op: add
    value: fs_write
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-git
    field: effects_declared
    unit: commitCode
    op: add
    value: process_spawn
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-git
    field: effects_declared
    unit: commitCode
    op: add
    value: clock
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-git
    field: exports_declared
    op: add
    value: "commitCode(root: string, id: string, edited: string[], now?: Date): {
      hash: string; files: string[]; }"
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-intent
    field: effects_declared
    unit: setRequestMeta
    op: add
    value: fs_read
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-intent
    field: effects_declared
    unit: setRequestMeta
    op: add
    value: fs_write
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-intent
    field: exports_declared
    op: add
    value: "setRequestMeta(root: string, id: string, fields: Record<string,
      unknown>): boolean"
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-server-api
    field: exports_declared
    op: add
    value: interface Build
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-server-api
    field: exports_declared
    op: add
    value: interface BuildCheck
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-server-api
    field: exports_declared
    op: add
    value: interface BuildsPayload
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: src-server-api
    field: exports_declared
    op: add
    value: type BuildState
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: ui-src-buildstatus
    field: exports_declared
    op: add
    value: "BuildStatus({ request, intent, staged, builds, actions, }: { request:
      string; intent: IntentNode[]; staged: StagedDiff[]; builds: Build[];
      actions: BuildActions; }): Element | null"
    at: 2026-11-16T21:16:43.583Z
    source: extractor
  - node: ui-src-buildstatus
    field: exports_declared
    op: add
    value: interface BuildActions
    at: 2026-11-16T21:16:43.583Z
    source: extractor
committed_at: 2026-11-16T21:17:23.257Z
---
What do we need for the code change agent? ... go ahead. I also give you permission to use my usage to test a real build.
