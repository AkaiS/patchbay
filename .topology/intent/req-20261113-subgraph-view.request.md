---
id: req-20261113-subgraph-view
kind: request
title: Subgraph view
status: done
created: 2026-11-13T19:16:04.737Z
parent: prd-patchbay
accepted_diffs:
  - node: ui-src-graph
    field: exports_declared
    op: add
    value: "subgraph(edges: AggregatedEdge[], core: string[], neighbors: boolean): {
      members: Set<string>; edges: AggregatedEdge[]; }"
    at: 2026-11-13T21:03:55.934Z
---
Right now when I select a file, it queues it up to be discussed. However, I'd also like the ability to zoom in on the subgraph of that file or, if I've selected multiple files, to zoom in on that subgraph. Understanding the connections between one file and all the files that connect to it is difficult as the graph gets bigger, and when I stop hovering I stop seeing the edges. I see the same when I highlight staged changes: all the nodes, but spread out. I want a subgraph that is more clustered, where everything in the change is grouped together, and I want to be able to see both views: the whole graph and the subgraph.
