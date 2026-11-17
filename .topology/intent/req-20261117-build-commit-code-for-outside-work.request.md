---
id: req-20261117-build-commit-code-for-outside-work
kind: request
title: Build Commit code for outside work
status: open
created: 2026-11-17T23:14:49.844Z
parent: prd-patchbay
accepted_diffs:
  - node: src-cli
    field: effects_declared
    unit: (file)
    op: add
    value: net_out
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: effects_declared
    unit: finishRequest
    op: add
    value: fs_read
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: effects_declared
    unit: finishRequest
    op: add
    value: fs_write
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: effects_declared
    unit: finishRequest
    op: add
    value: process_spawn
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: effects_declared
    unit: finishRequest
    op: add
    value: clock
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: effects_declared
    unit: finishRequest
    op: add
    value: random
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: effects_declared
    unit: outsideEdited
    op: add
    value: fs_read
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: effects_declared
    unit: outsideEdited
    op: add
    value: process_spawn
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: effects_declared
    unit: readEdits
    op: add
    value: fs_read
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: effects_declared
    unit: recordEdit
    op: add
    value: fs_read
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: effects_declared
    unit: recordEdit
    op: add
    value: fs_write
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: effects_declared
    unit: recordEdit
    op: add
    value: process_spawn
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: effects_declared
    unit: runningServerPort
    op: add
    value: fs_read
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: effects_declared
    unit: writeServerFile
    op: add
    value: fs_write
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: exports_declared
    op: add
    value: "editsFile(root: string): string"
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: exports_declared
    op: add
    value: "finishRequest(root: string, id: string, builds: Builds):
      Promise<DoneResult>"
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: exports_declared
    op: add
    value: "outsideEdited(root: string, id: string): string[]"
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: exports_declared
    op: add
    value: "readEdits(root: string): Record<string, string[]>"
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: exports_declared
    op: add
    value: "recordEdit(root: string, rel: string): boolean"
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: exports_declared
    op: add
    value: "runningServerPort(root: string): number | undefined"
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: exports_declared
    op: add
    value: "serverFile(root: string): string"
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: exports_declared
    op: add
    value: type DoneResult
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-outside
    field: exports_declared
    op: add
    value: "writeServerFile(root: string, port: number): void"
    at: 2026-11-17T23:21:39.378Z
    source: extractor
  - node: src-watcher
    field: exports_declared
    op: add
    value: "const SKIP_SEGMENTS: Set<string>"
    at: 2026-11-17T23:21:39.378Z
    source: extractor
committed_at: 2026-11-17T23:21:43.158Z
---
Yes, build it
