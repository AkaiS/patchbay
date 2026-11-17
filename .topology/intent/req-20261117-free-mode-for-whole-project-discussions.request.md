---
id: req-20261117-free-mode-for-whole-project-discussions
kind: request
title: Free mode for whole-project Discussions
status: done
created: 2026-11-17T01:59:14.581Z
parent: prd-patchbay
accepted_diffs:
  - node: src-builds
    field: effects_declared
    unit: Builds.record
    op: add
    value: fs_write
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: Builds.record
    op: add
    value: clock
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: src-builds
    field: effects_declared
    unit: Builds.record
    op: add
    value: random
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: src-builds
    field: exports_declared
    op: add
    value: "checksFailedPrompt(failed: BuildCheck[]): string"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: src-builds
    field: exports_declared
    op: add
    value: "const CODE_TOOLS: string[]"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: src-builds
    field: exports_declared
    op: add
    value: "pathPermission(root: string, name: string, input: Record<string,
      unknown>, task?: string): { allow: true; edit?: string | undefined; } | {
      allow: false; message: string; }"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: src-discussions
    field: effects_declared
    unit: Discussions.canUseTool
    op: add
    value: fs_read
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: src-discussions
    field: effects_declared
    unit: Discussions.canUseTool
    op: add
    value: fs_write
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: src-discussions
    field: effects_declared
    unit: Discussions.canUseTool
    op: add
    value: clock
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: src-discussions
    field: effects_declared
    unit: Discussions.finish
    op: add
    value: fs_read
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: src-discussions
    field: effects_declared
    unit: Discussions.finish
    op: add
    value: fs_write
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: src-discussions
    field: effects_declared
    unit: Discussions.finish
    op: add
    value: env_read
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: src-discussions
    field: effects_declared
    unit: Discussions.finish
    op: add
    value: process_spawn
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: src-discussions
    field: effects_declared
    unit: Discussions.finish
    op: add
    value: clock
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: src-discussions
    field: effects_declared
    unit: Discussions.finish
    op: add
    value: random
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: src-discussions
    field: effects_declared
    unit: Discussions.setFree
    op: add
    value: fs_read
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: src-discussions
    field: effects_declared
    unit: Discussions.setFree
    op: add
    value: fs_write
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: src-discussions
    field: exports_declared
    op: add
    value: 'const FREE_PROMPT: "You work on a TypeScript codebase with its developer
      inside Patchbay, the way a coding agent does: when the developer asks for
      a change, make it. Patchbay shows the repo as Contract Nodes (one per s…'
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: ui-src-components-ui-badge
    field: exports_declared
    op: add
    value: "Badge({ className, variant, asChild, ...props }:
      ClassAttributes<HTMLSpanElement> & HTMLAttributes<HTMLSpanElement> &
      VariantProps<(props?: (ConfigVariants<{ variant: { default: string; ... 4
      more ...; li…"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: ui-src-components-ui-badge
    field: exports_declared
    op: add
    value: "const badgeVariants: (props?: (ConfigVariants<{ variant: { default:
      string; secondary: string; destructive: string; outline: string; ghost:
      string; link: string; }; }> & ClassProp) | undefined) => string"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: ui-src-components-ui-badge
    field: exports_declared
    op: remove
    value: "Badge({ className, variant, asChild, ...props }: any): Element"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: ui-src-components-ui-badge
    field: exports_declared
    op: remove
    value: "const badgeVariants: any"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: ui-src-components-ui-button
    field: exports_declared
    op: add
    value: "Button({ className, variant, size, asChild, ...props }:
      ClassAttributes<HTMLButtonElement> &
      ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<(props?:
      (ConfigVariants<...> & ClassProp) | undefined) =…"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: ui-src-components-ui-button
    field: exports_declared
    op: add
    value: "const buttonVariants: (props?: (ConfigVariants<{ variant: { default:
      string; outline: string; secondary: string; ghost: string; destructive:
      string; link: string; }; size: { default: string; xs: string; sm: string;
      lg: st…"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: ui-src-components-ui-button
    field: exports_declared
    op: remove
    value: "Button({ className, variant, size, asChild, ...props }: any): Element"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: ui-src-components-ui-button
    field: exports_declared
    op: remove
    value: "const buttonVariants: any"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: ui-src-components-ui-tabs
    field: exports_declared
    op: add
    value: "Tabs({ className, orientation, ...props }: TabsProps &
      RefAttributes<HTMLDivElement>): Element"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: ui-src-components-ui-tabs
    field: exports_declared
    op: add
    value: "TabsContent({ className, ...props }: TabsContentProps &
      RefAttributes<HTMLDivElement>): Element"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: ui-src-components-ui-tabs
    field: exports_declared
    op: add
    value: "TabsList({ className, variant, ...props }: TabsListProps &
      RefAttributes<HTMLDivElement> & VariantProps<(props?: (ConfigVariants<{
      variant: { default: string; line: string; }; }> & ClassProp) | undefined)
      =>…"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: ui-src-components-ui-tabs
    field: exports_declared
    op: add
    value: "TabsTrigger({ className, ...props }: TabsTriggerProps &
      RefAttributes<HTMLButtonElement>): Element"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: ui-src-components-ui-tabs
    field: exports_declared
    op: add
    value: "const tabsListVariants: (props?: (ConfigVariants<{ variant: { default:
      string; line: string; }; }> & ClassProp) | undefined) => string"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: ui-src-components-ui-tabs
    field: exports_declared
    op: remove
    value: "Tabs({ className, orientation, ...props }: any): Element"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: ui-src-components-ui-tabs
    field: exports_declared
    op: remove
    value: "TabsContent({ className, ...props }: any): Element"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: ui-src-components-ui-tabs
    field: exports_declared
    op: remove
    value: "TabsList({ className, variant, ...props }: any): Element"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: ui-src-components-ui-tabs
    field: exports_declared
    op: remove
    value: "TabsTrigger({ className, ...props }: any): Element"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: ui-src-components-ui-tabs
    field: exports_declared
    op: remove
    value: "const tabsListVariants: any"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: ui-src-discussionpanel
    field: exports_declared
    op: add
    value: type DiscussionAction
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: ui-src-lib-utils
    field: exports_declared
    op: add
    value: "cn(...inputs: ClassValue[]): string"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
  - node: ui-src-lib-utils
    field: exports_declared
    op: remove
    value: "cn(...inputs: ClassValue[]): any"
    at: 2026-11-17T02:10:52.678Z
    source: extractor
committed_at: 2026-11-17T02:10:55.944Z
---
Alright, go ahead and build the merge is complete
