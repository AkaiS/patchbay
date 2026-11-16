---
id: ticket-collapsing-a-folder-does-not-move-the-ca
kind: ticket
title: Collapsing a folder does not move the camera
parent: prd-patchbay
purpose: Collapsing a module should leave the camera's pan and zoom where they
  are, instead of zooming in on the collapsed folder card.
request: req-20261116-discussion-collapsing-a-module-zooms-in
accepted: 2026-11-16T19:52:51.179Z
---
The developer said: "Collapsing a module zooms in on that module. I do not want that to occur." and "I'm okay with expand moving the camera. I only want to stop collapse from doing so."

Cause: `changeExpanded` in `ui/src/App.tsx` sets `focusKeys = [dirKey(path)]` in its collapse branch and calls `setFocus`. The focus effect then calls `flow.fitBounds` on that single folder card, which zooms in until the card fills the viewport.

Change:
- Collapse branch of `changeExpanded`: don't call `setFocus`. This also applies when `collapseInPlace` falls back to `fullLayout`, so collapsing never moves the camera.
- Expand stays as it is: `setFocus(step.added)` still fits the newly shown cards.
- `reveal`, `revealFocus`, `leaveSub` and `openSubgraph` don't change.

Done when: collapsing a folder frame leaves the viewport's pan and zoom unchanged, and expanding still frames the new cards.
