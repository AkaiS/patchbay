---
id: req-20261117-logfire-traces-for-purposes
kind: request
title: Logfire traces for purposes
status: done
created: 2026-11-17T23:42:51.878Z
parent: prd-patchbay
built_at: 2026-11-17T23:45:21.708Z
accepted_diffs:
  - node: src-modules
    field: exports_declared
    op: add
    value: "callEdges(tree: Tree, newCalls?: Map<string, NewCall>): GraphEdge[]"
    at: 2026-11-18T02:24:24.887Z
    source: extractor
  - node: src-modules
    field: exports_declared
    op: remove
    value: "callEdges(tree: Tree, newCalls?: Set<string>): GraphEdge[]"
    at: 2026-11-18T02:24:24.887Z
    source: extractor
  - node: src-new-calls
    field: exports_declared
    op: add
    value: "callPairs(c: CallSource): CallPair[]"
    at: 2026-11-18T02:24:24.887Z
    source: extractor
  - node: src-new-calls
    field: exports_declared
    op: remove
    value: "callPairs(c: CallSource): NewCall[]"
    at: 2026-11-18T02:24:24.887Z
    source: extractor
  - node: src-summaries
    field: exports_declared
    op: add
    value: type SummaryAbout
    at: 2026-11-18T02:24:24.887Z
    source: extractor
  - node: src-summarizer
    field: exports_declared
    op: add
    value: "summaryCall(opts?: SummarizerOptions): (input: string, about?:
      SummaryAbout | undefined) => Promise<SummaryCall>"
    at: 2026-11-18T02:24:24.887Z
    source: extractor
  - node: src-summarizer
    field: exports_declared
    op: remove
    value: "summaryCall(opts?: SummarizerOptions): (input: string) =>
      Promise<SummaryCall>"
    at: 2026-11-18T02:24:24.887Z
    source: extractor
  - node: src-telemetry
    field: exports_declared
    op: add
    value: "traceSpan<R>(msg: string, attrs: Record<string, string | number |
      boolean>, fn: (span?: Span | undefined) => Promise<R>): Promise<R>"
    at: 2026-11-18T02:24:24.887Z
    source: extractor
  - node: src-telemetry
    field: exports_declared
    op: remove
    value: "traceSpan<R>(msg: string, attrs: Record<string, string | number |
      boolean>, fn: () => Promise<R>): Promise<R>"
    at: 2026-11-18T02:24:24.887Z
    source: extractor
  - node: ui-src-graph
    field: exports_declared
    op: add
    value: "newCallLine(c: NewCall): string"
    at: 2026-11-18T02:24:24.887Z
    source: extractor
committed_at: 2026-11-18T02:24:30.223Z
---
Spin up a nested session in order to apply logfire to purposes as well. I'd also like it to be documented that everywhere that calls a model should have traces being produced.
