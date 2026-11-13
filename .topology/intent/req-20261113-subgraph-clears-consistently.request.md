---
id: req-20261113-subgraph-clears-consistently
kind: request
title: Subgraph clears consistently
status: done
created: 2026-11-13T20:50:43.693Z
parent: prd-patchbay
---
The subgraph view gets stuck on whatever the original subgraph was. I selected a node and looked at its subgraph, then went to a different node and tried to look at its subgraph, but it showed the original subgraph. Unless I press the close button, switching back to the whole graph no longer shows the subgraph state, so I'm not aware there's still a subgraph in the application state. If I select a new node and hit subgraph anywhere, it goes back to the subgraph that has not been cleared. There needs to be a more consistent way of clearing this subgraph.
