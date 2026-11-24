---
id: req-20261118-discussion-in-this-request-why-were-new
kind: request
title: "Discussion: In this request, why were new calls changed? What about a…"
status: done
created: 2026-11-18T19:36:04.166Z
committed_at: 2026-11-24T19:14:29.806Z
---
In this request, why were new calls changed? What about adding telemetry required us to change other modules?

Bound nodes: req-20261117-logfire-traces-for-purposes, src-modules, src-new-calls, src-summaries, src-summarizer, src-telemetry, ui-src-graph

Resolved:

I've added the issue as `issue-drift-is-attributed-to-whichever-request`, nested under `req-20261117-logfire-traces-for-purposes`; it's staged for you to accept or revert. It describes the problem, the ten misfiled diffs and the code behind it, the open questions, and four possible fixes without choosing one.

Two things from this discussion still aren't proposed, because this Resolve was for the issue only:
- **Model-call tracing rule:** your original ask to document that every model call must produce traces.
- **Misfiled diffs:** the six new-call diffs still need moving to `req-20261117-effects-on-new-calls`, for example with `relinkOrigins`.

Drift is attributed to whichever request is active, not to the session that made the edit
