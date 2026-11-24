---
id: req-20261124-build-test-crediting-inflation-ticket
kind: request
title: Build test crediting inflation ticket
status: done
created: 2026-11-24T05:25:48.177Z
parent: prd-patchbay
built_at: 2026-11-24T05:29:43.354Z
accepted_diffs:
  - node: src-drift
    field: exports_declared
    op: add
    value: "computeDrift(contracts: ContractDoc[], reverted: Set<string>, intent?:
      IntentNode[], tests?: string[] | undefined): Drift"
    at: 2026-11-24T19:14:01.219Z
    source: extractor
  - node: src-drift
    field: exports_declared
    op: remove
    value: "computeDrift(contracts: ContractDoc[], reverted: Set<string>, intent?:
      IntentNode[]): Drift"
    at: 2026-11-24T19:14:01.219Z
    source: extractor
committed_at: 2026-11-24T19:14:07.638Z
---
Patchbay is up, go ahead and build the ticket.
