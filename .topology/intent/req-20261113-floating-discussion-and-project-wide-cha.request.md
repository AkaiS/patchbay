---
id: req-20261113-floating-discussion-and-project-wide-cha
kind: request
title: Floating discussion and project-wide chat
status: done
created: 2026-11-13T21:39:20.164Z
parent: prd-patchbay
accepted_diffs:
  - node: src-discussions
    field: exports_declared
    op: add
    value: 'const RESOLVE_PROMPT: "The developer pressed Resolve. Turn what this
      discussion decided into proposals:\n- stage_diff for each change to an
      authored field of a node the discussion was about (effects_declared,
      intent, inva…'
    at: 2026-11-13T21:49:07.304Z
  - node: src-discussions
    field: exports_declared
    op: remove
    value: 'const RESOLVE_PROMPT: "The developer pressed Resolve. Turn what this
      discussion decided into proposals:\n- stage_diff for each change to an
      authored field of a bound node (effects_declared, intent, invariants),
      with a rat…'
    at: 2026-11-13T21:49:07.304Z
  - node: ui-src-discussionpanel
    field: exports_declared
    op: add
    value: "DiscussionComposer(props: { target: Discussion | undefined; running:
      number; start(nodes: string[], text: string): Promise<void>; say(id:
      string, text: string): Promise<void>; detach(): void; expand(): void; }):
      Eleme…"
    at: 2026-11-13T21:49:07.304Z
---
I cannot start a general conversation about the project, a discussion about the project in general; I still have to switch back to the Claude Code desktop app. I don't like how the discussion is tied to the right pane. It'd be nice to have a floating chat I could move. Like Claude Code when the browser is open and the chat is collapsed: a bubble at the bottom I can type into, which makes the agent work in the background. And I also want to have a discussion.
