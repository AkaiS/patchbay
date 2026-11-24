---
id: issue-drift-is-attributed-to-whichever-request
kind: issue
title: Drift is attributed to whichever request is active, not to the session
  that made the edit
parent: req-20261117-logfire-traces-for-purposes
status: open
created: 2026-11-18T19:36:23.758Z
request: req-20261118-discussion-in-this-request-why-were-new
accepted: 2026-11-24T19:14:23.058Z
---
## What is wrong

Patchbay keeps one active request per repo (`activeRequest` / `setActiveRequest` in `src/intent.ts`, stored in `.topology/.streams/active-request.json`). It links code drift to requests by time: `recordOrigins` links each diff it sees for the first time to whatever request is active at that moment. Nothing records which session, agent or request made the edit that caused the diff. `startRequest` overwrites the active request with no warning.

So when two tasks change the working tree while one request is active, all of their drift goes to that request, and the other request gets none.

## Where it showed

Two requests were started 133 ms apart, apparently by one outside agent calling `start_request` twice for a single message with two asks:

- `req-20261117-effects-on-new-calls`, created 23:42:51.745
- `req-20261117-logfire-traces-for-purposes`, created 23:42:51.878

The second one replaced the first as active before any code changed. All ten extractor diffs were then linked to `req-20261117-logfire-traces-for-purposes`, including six that belong to the effects-on-new-calls fix (SPEC §4.4):

- `src-modules`: `callEdges(tree, newCalls?: Set<string>)` → `Map<string, NewCall>`
- `src-new-calls`: `callPairs` returns `CallPair[]` instead of `NewCall[]`
- `ui-src-graph`: new `newCallLine(c: NewCall)`

Only the diffs on `src-telemetry` (`traceSpan` passes the span), `src-summaries` (`type SummaryAbout`) and `src-summarizer` (`summaryCall(input, about?)`) belong to the Logfire request. `req-20261117-effects-on-new-calls` has no diffs. The misfiled diffs can be moved by hand with `relinkOrigins` (`src/intent.ts`).

## Evidence in the code

- `src/intent.ts`:
  - `startRequest` → `setActiveRequest` overwrites the single active id.
  - `recordOrigins` uses `activeRequest(root)` for every new diff id.
- `src/outside.ts#recordEdit`: the watcher in `serve` (`src/cli.ts`) files outside edits under the active request. This is the same time-based guess.
- `src/discussions.ts#Discussions.canUseTool` already knows the Discussion's request for every free-mode edit (`ensureRequest`, `d.edited`). It temporarily makes that request active (`previousActive`) rather than recording the request per file.
- `builds.hold(id)` allows only one code-change task inside Patchbay at a time. That serializes Builds and free-mode edits, but not outside agents that use Claude Code's built-in `Edit`/`Write` through the MCP tools.

## Still unclear

- Should Patchbay support several requests changing code at once, or enforce one at a time and only guard against silent replacement?
- How an outside session's id would reach Patchbay (MCP server, env var, hook input).
- How to attribute propagated drift. A diff on file B can be caused by an edit to file A, for example an effect reached through B's call into A. The extractor's `effect_paths` could trace the chain, but nothing uses it for this.
- What to do when two requests edit the same file.
- Edits with no session (a human in an editor) presumably still fall back to the active request.

## Options discussed (none chosen)

1. **Guard `start_request`.** Refuse or warn when it would replace an active open request, especially one with no diffs yet. Agent guidance would say one request per ask, finished before the next. Cheap. Doesn't allow parallel work, only stops silent misattribution.
2. **A Patchbay MCP edit tool that takes a `request` (or session) id.** Every write through it is recorded with its owner. Easy to build, but nothing forces agents to use it. Claude Code's built-in `Edit` gets around it, and those edits go back to the time-based guess.
3. **A Claude Code `PostToolUse` hook on `Edit|Write|MultiEdit`.** It reports `(session_id, file)` to Patchbay (CLI, or the running server via `runningServerPort`). `start_request` binds `session_id → request`, `request-edits.json` records `file → request`, and `recordOrigins` looks up the request by the contract's source file before falling back to `activeRequest`. This catches built-in edits without the agent changing anything. It needs the session-id plumbing and still has the propagated-drift and same-file gaps.
4. **Use what Patchbay already knows for its own sessions.** Builds and free-mode Discussions see every edit in `pathPermission` / `canUseTool`. Recording `file → request` there would fix attribution for in-Patchbay work, independent of 2 or 3, but not for outside agents.
