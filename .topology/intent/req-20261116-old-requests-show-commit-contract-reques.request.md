---
id: req-20261116-old-requests-show-commit-contract-reques
kind: request
title: Old requests show Commit contract; request head layout
status: done
created: 2026-11-16T23:16:54.391Z
parent: prd-patchbay
accepted_diffs:
  - node: src-git
    field: effects_declared
    unit: withGitState
    op: add
    value: process_spawn
    at: 2026-11-16T23:34:49.228Z
    source: extractor
  - node: src-git
    field: exports_declared
    op: add
    value: "withGitState(root: string, nodes: IntentNode[]): IntentNode[]"
    at: 2026-11-16T23:34:49.228Z
    source: extractor
committed_at: 2026-11-16T23:34:56.787Z
---
Why do I have a bunch of old contracts to commit? And also, the styling is very inconsistent for how those are presented to me. The commit contract isn't off to the right, it comes right after the request and its title, and done zero. And then once I've committed a contract, I don't see a build button. Is that somewhere else?
