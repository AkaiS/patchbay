---
id: req-20261116-use-shadcn-ui-for-ui-components
kind: request
title: Use shadcn/ui for UI components
status: done
created: 2026-11-16T23:33:43.705Z
parent: prd-patchbay
accepted_diffs:
  - node: src-builds
    field: exports_declared
    op: add
    value: "runChecks(root: string, goal: AcceptedDiff[]): Promise<BuildCheck[]>"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
  - node: src-builds
    field: exports_declared
    op: remove
    value: "changedNodes(goal: AcceptedDiff[], edited: string[]): string[]"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
  - node: src-builds
    field: exports_declared
    op: remove
    value: "runChecks(root: string, nodes: string[]): Promise<BuildCheck[]>"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
  - node: src-commit
    field: exports_declared
    op: remove
    value: "buildTickets(nodes: IntentNode[], request: string): IntentNode[]"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
  - node: src-commit
    field: exports_declared
    op: remove
    value: "needsBuild(nodes: IntentNode[], request: string): boolean"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
  - node: ui-src-components-ui-badge
    field: exports_declared
    op: add
    value: "Badge({ className, variant, asChild, ...props }:
      ClassAttributes<HTMLSpanElement> & HTMLAttributes<HTMLSpanElement> &
      VariantProps<(props?: (ConfigVariants<{ variant: { default: string; ... 4
      more ...; li…"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
  - node: ui-src-components-ui-badge
    field: exports_declared
    op: add
    value: "const badgeVariants: (props?: (ConfigVariants<{ variant: { default:
      string; secondary: string; destructive: string; outline: string; ghost:
      string; link: string; }; }> & ClassProp) | undefined) => string"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
  - node: ui-src-components-ui-button
    field: exports_declared
    op: add
    value: "Button({ className, variant, size, asChild, ...props }:
      ClassAttributes<HTMLButtonElement> &
      ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<(props?:
      (ConfigVariants<...> & ClassProp) | undefined) =…"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
  - node: ui-src-components-ui-button
    field: exports_declared
    op: add
    value: "const buttonVariants: (props?: (ConfigVariants<{ variant: { default:
      string; outline: string; secondary: string; ghost: string; destructive:
      string; link: string; }; size: { default: string; xs: string; sm: string;
      lg: st…"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
  - node: ui-src-components-ui-input
    field: exports_declared
    op: add
    value: "Input({ className, type, ...props }:
      DetailedHTMLProps<InputHTMLAttributes<HTMLInputElement>,
      HTMLInputElement>): Element"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
  - node: ui-src-components-ui-native-select
    field: exports_declared
    op: add
    value: "NativeSelect({ className, size, ...props }: NativeSelectProps): Element"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
  - node: ui-src-components-ui-native-select
    field: exports_declared
    op: add
    value: "NativeSelectOptGroup({ className, ...props }:
      DetailedHTMLProps<OptgroupHTMLAttributes<HTMLOptGroupElement>,
      HTMLOptGroupElement>): Element"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
  - node: ui-src-components-ui-native-select
    field: exports_declared
    op: add
    value: "NativeSelectOption({ className, ...props }:
      DetailedHTMLProps<OptionHTMLAttributes<HTMLOptionElement>,
      HTMLOptionElement>): Element"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
  - node: ui-src-components-ui-tabs
    field: exports_declared
    op: add
    value: "Tabs({ className, orientation, ...props }: TabsProps &
      RefAttributes<HTMLDivElement>): Element"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
  - node: ui-src-components-ui-tabs
    field: exports_declared
    op: add
    value: "TabsContent({ className, ...props }: TabsContentProps &
      RefAttributes<HTMLDivElement>): Element"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
  - node: ui-src-components-ui-tabs
    field: exports_declared
    op: add
    value: "TabsList({ className, variant, ...props }: TabsListProps &
      RefAttributes<HTMLDivElement> & VariantProps<(props?: (ConfigVariants<{
      variant: { default: string; line: string; }; }> & ClassProp) | undefined)
      =>…"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
  - node: ui-src-components-ui-tabs
    field: exports_declared
    op: add
    value: "TabsTrigger({ className, ...props }: TabsTriggerProps &
      RefAttributes<HTMLButtonElement>): Element"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
  - node: ui-src-components-ui-tabs
    field: exports_declared
    op: add
    value: "const tabsListVariants: (props?: (ConfigVariants<{ variant: { default:
      string; line: string; }; }> & ClassProp) | undefined) => string"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
  - node: ui-src-components-ui-textarea
    field: exports_declared
    op: add
    value: "Textarea({ className, ...props }:
      DetailedHTMLProps<TextareaHTMLAttributes<HTMLTextAreaElement>,
      HTMLTextAreaElement>): Element"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
  - node: ui-src-lib-utils
    field: exports_declared
    op: add
    value: "cn(...inputs: ClassValue[]): string"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
  - node: ui-src-stagedpanel
    field: exports_declared
    op: add
    value: "CommitButton({ request, intent, staged, commit }: { request: string;
      intent: IntentNode[]; staged: StagedDiff[]; commit(id: string): void; }):
      Element | null"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
  - node: ui-src-stagedpanel
    field: exports_declared
    op: remove
    value: "CommitButton({ request, intent, staged, builds, commit }: { request:
      string; intent: IntentNode[]; staged: StagedDiff[]; builds: Build[];
      commit(id: string): void; }): Element | null"
    at: 2026-11-17T00:43:47.461Z
    source: extractor
committed_at: 2026-11-17T00:44:40.398Z
---
I'd like us to use Shad CN for our components. The styling is a bit inconsistent, and so I'd like to aggregate our styling into using a set style pack that already exists.
