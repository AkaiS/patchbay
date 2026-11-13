---
id: req-20261113-finish-step-4
kind: request
title: Finish step 4
status: done
created: 2026-11-13T08:40:19.399Z
parent: prd-patchbay
accepted_diffs:
  - node: ui-src-intentcanvas
    field: exports_declared
    op: add
    value: "IntentCanvas(props: IntentCanvasProps): Element"
    at: 2026-11-13T09:08:51.886Z
  - node: ui-src-intentcanvas
    field: exports_declared
    op: add
    value: interface IntentCanvasProps
    at: 2026-11-13T09:08:51.886Z
---
Let's finish step 4 first. Let's keep intent tab as a canvas in a separate commit so if I want to revert it I can. (Part 1: test results and badges on folder cards.)
