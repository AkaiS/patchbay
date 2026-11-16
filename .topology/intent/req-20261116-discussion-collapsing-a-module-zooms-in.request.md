---
id: req-20261116-discussion-collapsing-a-module-zooms-in
kind: request
title: "Discussion: Collapsing a module zooms in on that module. I do not wan…"
status: done
created: 2026-11-16T19:52:06.438Z
---
Collapsing a module zooms in on that module. I do not want that to occur.

Bound nodes: none (the whole project)

Resolved:

I've proposed one ticket. I didn't stage any diffs to authored fields: the decision is a code change, and the `effects_declared`, `intent` and `invariants` of `ui-src-app` stay the same.

- **add_intent** `ticket-collapsing-a-folder-does-not-move-the-ca` (nested under `prd-patchbay`): remove the `setFocus` call from the collapse branch of `changeExpanded` in `ui/src/App.tsx`. Collapsing then leaves the camera where it is, including when the layout falls back to `fullLayout`. Expanding still moves the camera to the new cards.
