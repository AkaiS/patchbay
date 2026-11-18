---
id: req-20261118-stop-and-revert-for-discussions
kind: request
title: Stop and Revert for Discussions
status: done
created: 2026-11-18T02:11:21.030Z
parent: prd-patchbay
accepted_diffs:
  - node: src-discussions
    field: effects_declared
    unit: Discussions.revert
    op: add
    value: fs_read
    at: 2026-11-18T02:24:14.740Z
    source: extractor
  - node: src-discussions
    field: effects_declared
    unit: Discussions.revert
    op: add
    value: fs_write
    at: 2026-11-18T02:24:14.740Z
    source: extractor
  - node: src-discussions
    field: effects_declared
    unit: Discussions.revert
    op: add
    value: clock
    at: 2026-11-18T02:24:14.740Z
    source: extractor
  - node: src-discussions
    field: effects_declared
    unit: Discussions.stop
    op: add
    value: fs_read
    at: 2026-11-18T02:24:14.740Z
    source: extractor
  - node: src-discussions
    field: effects_declared
    unit: Discussions.stop
    op: add
    value: fs_write
    at: 2026-11-18T02:24:14.740Z
    source: extractor
  - node: src-discussions
    field: effects_declared
    unit: Discussions.stop
    op: add
    value: clock
    at: 2026-11-18T02:24:14.740Z
    source: extractor
  - node: src-intent
    field: exports_declared
    op: add
    value: 'actOnIntent(root: string, action: "revert" | "accept", ids: string[]):
      string[]'
    at: 2026-11-18T02:24:14.740Z
    source: extractor
  - node: src-intent
    field: exports_declared
    op: remove
    value: 'actOnIntent(root: string, action: "accept" | "revert", ids: string[]):
      string[]'
    at: 2026-11-18T02:24:14.740Z
    source: extractor
  - node: src-server-server
    field: exports_declared
    op: add
    value: 'actOnDiffs(root: string, action: "revert" | "accept", ids: string[]):
      string[]'
    at: 2026-11-18T02:24:14.740Z
    source: extractor
  - node: src-server-server
    field: exports_declared
    op: remove
    value: 'actOnDiffs(root: string, action: "accept" | "revert", ids: string[]):
      string[]'
    at: 2026-11-18T02:24:14.740Z
    source: extractor
  - node: ui-src-discussionpanel
    field: exports_declared
    op: add
    value: "DiscussionComposer(props: { target: Discussion | undefined; running:
      number; start(nodes: string[], text: string): Promise<void>; say(id:
      string, text: string): Promise<void>; stop(id: string): Promise<...>;
      detach():…"
    at: 2026-11-18T02:24:14.740Z
    source: extractor
  - node: ui-src-discussionpanel
    field: exports_declared
    op: remove
    value: "DiscussionComposer(props: { target: Discussion | undefined; running:
      number; start(nodes: string[], text: string): Promise<void>; say(id:
      string, text: string): Promise<void>; detach(): void; expand(): void; }):
      Eleme…"
    at: 2026-11-18T02:24:14.740Z
    source: extractor
committed_at: 2026-11-18T02:35:26.893Z
built_at: 2026-11-18T02:28:51.343Z
---
There is no pause button or revert button for the discussions.
