---
id: req-20261113-enter-sends-in-every-discussion-box
kind: request
title: Enter sends in every Discussion box
status: done
created: 2026-11-13T22:10:36.617Z
parent: prd-patchbay
accepted_diffs:
  - node: ui-src-keys
    field: exports_declared
    op: add
    value: "onEnterSend(send: () => void): (e: KeyboardEvent<Element>) => void"
    at: 2026-11-16T19:42:53.793Z
  - node: ui-src-keys
    field: exports_declared
    op: add
    value: "sendsOnEnter(e: { key: string; shiftKey: boolean; isComposing: boolean;
      }): boolean"
    at: 2026-11-16T19:42:53.793Z
---
Yes, make Enter send everywhere. Would we count this as an invariant?
