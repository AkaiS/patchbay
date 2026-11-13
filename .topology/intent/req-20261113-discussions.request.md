---
id: req-20261113-discussions
kind: request
title: Discussions
status: done
created: 2026-11-13T09:22:56.769Z
parent: prd-patchbay
accepted_diffs:
  - node: src-cli
    field: effects_declared
    unit: (file)
    op: add
    value: random
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: effects_declared
    unit: Discussions.clear
    op: add
    value: fs_read
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: effects_declared
    unit: Discussions.clear
    op: add
    value: fs_write
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: effects_declared
    unit: Discussions.get
    op: add
    value: fs_read
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: effects_declared
    unit: Discussions.list
    op: add
    value: fs_read
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: effects_declared
    unit: Discussions.resolve
    op: add
    value: fs_read
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: effects_declared
    unit: Discussions.resolve
    op: add
    value: fs_write
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: effects_declared
    unit: Discussions.resolve
    op: add
    value: env_read
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: effects_declared
    unit: Discussions.resolve
    op: add
    value: process_spawn
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: effects_declared
    unit: Discussions.resolve
    op: add
    value: clock
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: effects_declared
    unit: Discussions.say
    op: add
    value: fs_read
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: effects_declared
    unit: Discussions.say
    op: add
    value: fs_write
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: effects_declared
    unit: Discussions.say
    op: add
    value: env_read
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: effects_declared
    unit: Discussions.say
    op: add
    value: process_spawn
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: effects_declared
    unit: Discussions.say
    op: add
    value: clock
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: effects_declared
    unit: Discussions.start
    op: add
    value: fs_read
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: effects_declared
    unit: Discussions.start
    op: add
    value: fs_write
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: effects_declared
    unit: Discussions.start
    op: add
    value: env_read
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: effects_declared
    unit: Discussions.start
    op: add
    value: process_spawn
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: effects_declared
    unit: Discussions.start
    op: add
    value: clock
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: effects_declared
    unit: Discussions.start
    op: add
    value: random
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: exports_declared
    op: add
    value: class Discussions
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: exports_declared
    op: add
    value: 'const DISCUSSION_MODEL: "claude-opus-5-5"'
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: exports_declared
    op: add
    value: 'const DISCUSSION_PROMPT: "You discuss one part of a TypeScript codebase
      with its developer inside Patchbay. Patchbay shows the repo as Contract
      Nodes (one per source file: exports, functions, declared and actual side
      effects…'
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: exports_declared
    op: add
    value: 'const RESOLVE_PROMPT: "The developer pressed Resolve. Turn what this
      discussion decided into proposals:\n- stage_diff for each change to an
      authored field of a bound node (effects_declared, intent, invariants),
      with a rat…'
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: exports_declared
    op: add
    value: "discussionsDir(root: string): string"
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: exports_declared
    op: add
    value: interface Discussion
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: exports_declared
    op: add
    value: interface DiscussionMessage
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: exports_declared
    op: add
    value: interface DiscussionsOptions
    at: 2026-11-13T09:35:34.483Z
  - node: src-discussions
    field: exports_declared
    op: add
    value: type DiscussionState
    at: 2026-11-13T09:35:34.483Z
  - node: src-server-api
    field: exports_declared
    op: add
    value: interface Discussion
    at: 2026-11-13T09:35:34.483Z
  - node: src-server-api
    field: exports_declared
    op: add
    value: interface DiscussionMessage
    at: 2026-11-13T09:35:34.483Z
  - node: src-server-api
    field: exports_declared
    op: add
    value: interface DiscussionsPayload
    at: 2026-11-13T09:35:34.483Z
  - node: src-server-api
    field: exports_declared
    op: add
    value: type DiscussionState
    at: 2026-11-13T09:35:34.483Z
  - node: src-server-server
    field: effects_declared
    unit: createServer
    op: add
    value: env_read
    at: 2026-11-13T09:35:34.483Z
  - node: src-server-server
    field: effects_declared
    unit: createServer
    op: add
    value: process_spawn
    at: 2026-11-13T09:35:34.483Z
  - node: src-server-server
    field: effects_declared
    unit: createServer
    op: add
    value: random
    at: 2026-11-13T09:35:34.483Z
  - node: ui-src-discussionpanel
    field: exports_declared
    op: add
    value: "DiscussionPanel(props: DiscussionPanelProps): Element"
    at: 2026-11-13T09:35:34.483Z
  - node: ui-src-discussionpanel
    field: exports_declared
    op: add
    value: interface DiscussionPanelProps
    at: 2026-11-13T09:35:34.483Z
  - node: ui-src-purpose
    field: exports_declared
    op: add
    value: 'workerCanWrite(worker: "running" | "error" | "idle" | "no-login" |
      "paused" | "off"): worker is "running" | "error" | "idle"'
    at: 2026-11-13T09:35:34.483Z
  - node: ui-src-purpose
    field: exports_declared
    op: remove
    value: 'workerCanWrite(worker: "error" | "idle" | "running" | "no-login" |
      "paused" | "off"): worker is "error" | "idle" | "running"'
    at: 2026-11-13T09:35:34.483Z
---
Go for it (step 5: Discussions and the Patchbay MCP server)
