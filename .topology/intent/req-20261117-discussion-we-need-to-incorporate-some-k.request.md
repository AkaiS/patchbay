---
id: req-20261117-discussion-we-need-to-incorporate-some-k
kind: request
title: "Discussion: We need to incorporate some kind of monitoring to underst…"
status: open
created: 2026-11-17T02:53:43.394Z
accepted_diffs:
  - node: src-usage
    field: exports_declared
    op: add
    value: 'allInput(c: Pick<UsageCount, "input_tokens" | "cache_read_input_tokens"
      | "cache_creation_input_tokens">): number'
    at: 2026-11-17T18:45:03.678Z
    source: extractor
  - node: src-usage
    field: exports_declared
    op: add
    value: "const USAGE_PROCESSES: readonly UsageProcess[]"
    at: 2026-11-17T18:45:03.678Z
    source: extractor
  - node: src-usage
    field: exports_declared
    op: add
    value: interface ResultUsage
    at: 2026-11-17T18:45:03.678Z
    source: extractor
  - node: src-usage
    field: exports_declared
    op: add
    value: interface UsageTotals
    at: 2026-11-17T18:45:03.678Z
    source: extractor
  - node: src-usage
    field: exports_declared
    op: add
    value: "resultUsage(result: ResultUsage, model: string): CallUsage"
    at: 2026-11-17T18:45:03.678Z
    source: extractor
  - node: src-usage
    field: exports_declared
    op: add
    value: unknown UsageProcess
    at: 2026-11-17T18:45:03.678Z
    source: extractor
  - node: src-usage
    field: exports_declared
    op: add
    value: "usagePath(root: string): string"
    at: 2026-11-17T18:45:03.678Z
    source: extractor
  - node: src-usage
    field: exports_declared
    op: add
    value: "usageReport(u: UsageTotals, requestTitle?: (id: string) => string):
      string"
    at: 2026-11-17T18:45:03.678Z
    source: extractor
committed_at: 2026-11-17T18:45:06.864Z
---
We need to incorporate some kind of monitoring to understand how many tokens are consumed by the various processes that we rely on agents for in this project. I'd like you to build that monitoring system.

Bound nodes: none (the whole project)
