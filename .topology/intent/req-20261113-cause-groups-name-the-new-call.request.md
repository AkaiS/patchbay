---
id: req-20261113-cause-groups-name-the-new-call
kind: request
title: Cause groups name the new call
status: done
created: 2026-11-13T18:43:35.307Z
parent: prd-patchbay
accepted_diffs:
  - node: src-drift
    field: exports_declared
    op: add
    value: "contractDrift(c: ContractDoc, reexported?: ((source: string) => string[]
      | undefined) | undefined, declares?: Declares): StagedDiff[]"
    at: 2026-11-13T18:44:32.842Z
  - node: src-drift
    field: exports_declared
    op: add
    value: "declaresIn(contracts: ContractDoc[]): Declares"
    at: 2026-11-13T18:44:32.842Z
  - node: src-drift
    field: exports_declared
    op: add
    value: type Declares
    at: 2026-11-13T18:44:32.842Z
  - node: src-drift
    field: exports_declared
    op: remove
    value: "contractDrift(c: ContractDoc, reexported?: ((source: string) => string[]
      | undefined) | undefined): StagedDiff[]"
    at: 2026-11-13T18:44:32.842Z
---
Yes, build it (cause groups should show the new call edge instead of the effect site: the first step in the cause path into a function that already declares the effect)
