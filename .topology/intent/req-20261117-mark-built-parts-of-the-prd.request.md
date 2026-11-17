---
id: req-20261117-mark-built-parts-of-the-prd
kind: request
title: Mark built parts of the PRD
status: done
created: 2026-11-17T02:15:31.510Z
parent: prd-patchbay
accepted_diffs:
  - node: ui-src-intent-tree
    field: exports_declared
    op: add
    value: "sectionStatus(text: string): { status: SectionStatus; note: string; } |
      null"
    at: 2026-11-17T02:22:06.548Z
    source: extractor
  - node: ui-src-intent-tree
    field: exports_declared
    op: add
    value: type SectionStatus
    at: 2026-11-17T02:22:06.548Z
    source: extractor
committed_at: 2026-11-17T02:22:09.674Z
---
For things that can be built in the PRD, I would like us to include marking off those things. Right now, the PRD, yes, it's listed in intent, is basically this big list of stuff, but I don't know which parts have been done and which haven't. Some have tickets and some don't, but many of the parts have been built. That's what I'd like us to do now is for it to be clear when we've completed parts of the PRD.
