---
id: req-20261113-ticket-diffs
kind: request
title: Ticket diffs
status: done
created: 2026-11-13T01:01:23.839Z
accepted_diffs:
  - node: src-intent
    field: effects_declared
    unit: recordAccepted
    op: add
    value: fs_read
    at: 2026-11-13T01:07:59.335Z
  - node: src-intent
    field: effects_declared
    unit: recordAccepted
    op: add
    value: fs_write
    at: 2026-11-13T01:07:59.335Z
  - node: src-intent
    field: effects_declared
    unit: recordAccepted
    op: add
    value: clock
    at: 2026-11-13T01:07:59.335Z
  - node: src-intent
    field: exports_declared
    op: add
    value: "recordAccepted(root: string, diffs: StagedDiff[], now?: Date): void"
    at: 2026-11-13T01:07:59.335Z
  - node: src-server-api
    field: exports_declared
    op: add
    value: interface AcceptedDiff
    at: 2026-11-13T01:07:59.335Z
  - node: src-server-server
    field: effects_declared
    unit: actOnDiffs
    op: add
    value: clock
    at: 2026-11-13T01:07:59.335Z
  - node: ui-src-intentdiffs
    field: exports_declared
    op: add
    value: "IntentDiffs(props: IntentDiffsProps): Element"
    at: 2026-11-13T01:07:59.335Z
  - node: ui-src-intentdiffs
    field: exports_declared
    op: add
    value: interface IntentDiffsProps
    at: 2026-11-13T01:07:59.335Z
---
When something like the PRD spec has subcomponents, such as the tickets, I should be able to select those tickets and see all the diffs relative to that ticket.
