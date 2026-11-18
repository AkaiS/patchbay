---
id: req-20261118-issues-in-intent-and-resolve-as-issue
kind: request
title: Issues in Intent, and Resolve as issue
status: open
created: 2026-11-18T02:29:46.246Z
parent: prd-patchbay
accepted_diffs:
  - node: src-intent
    field: effects_declared
    unit: addIntent
    op: add
    value: clock
    at: 2026-11-18T02:35:05.103Z
    source: extractor
  - node: src-intent
    field: effects_declared
    unit: setIssueStatus
    op: add
    value: fs_read
    at: 2026-11-18T02:35:05.103Z
    source: extractor
  - node: src-intent
    field: effects_declared
    unit: setIssueStatus
    op: add
    value: fs_write
    at: 2026-11-18T02:35:05.103Z
    source: extractor
  - node: src-intent
    field: effects_declared
    unit: writeIssue
    op: add
    value: fs_read
    at: 2026-11-18T02:35:05.103Z
    source: extractor
  - node: src-intent
    field: effects_declared
    unit: writeIssue
    op: add
    value: fs_write
    at: 2026-11-18T02:35:05.103Z
    source: extractor
  - node: src-intent
    field: effects_declared
    unit: writeIssue
    op: add
    value: clock
    at: 2026-11-18T02:35:05.103Z
    source: extractor
  - node: src-intent
    field: exports_declared
    op: add
    value: 'setIssueStatus(root: string, id: string, status: "open" | "done"):
      boolean'
    at: 2026-11-18T02:35:05.103Z
    source: extractor
  - node: src-intent
    field: exports_declared
    op: add
    value: "writeIssue(root: string, title: string, text?: string, now?: Date,
      parent?: string | undefined): string"
    at: 2026-11-18T02:35:05.103Z
    source: extractor
  - node: src-discussions
    field: exports_declared
    op: add
    value: 'const ISSUE_PROMPT: "The developer pressed \"Resolve as issue\". They
      want the problem this discussion found recorded, without deciding how to
      solve it yet. Call add_intent once, with kind \"issue\":\n- title: names
      the…'
    at: 2026-11-18T02:35:15.467Z
    source: extractor
committed_at: 2026-11-18T02:35:19.657Z
---
I want space in intent to produce issues. Sometimes I come across problems that I want to record without necessarily coming to a conclusion on how I want that issue solved. Allow me to resolve conversation into an issue as well.
