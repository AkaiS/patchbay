# Patchbay — Specification (rev 2)

## 1. Purpose

Patchbay is a local CLI + web UI that shows the structure of a TypeScript repository as cards on a canvas, keeps those cards accurate by recomputing them from source on every change, and lets agents change the repository only through staged diffs that the user accepts or reverts.

The primary goal is that the user does not lose track of the codebase's structure as it grows, and that agents can navigate a large codebase by reading `.topology/` files instead of grepping source.

### 1.1 Problems this replaces (from linear chat)

| # | Problem in chat | Patchbay mechanism |
|---|---|---|
| 1 | Module boundaries, state machines and invariants are not visible unless asked for. | `patchbay init` generates Contract Nodes; canvas shows them collapsed by directory. |
| 2 | Asking a follow-up scrolls the artifact out of view. | Discussions attach to nodes; the card stays on the canvas during the discussion. |
| 3 | Summaries in scrollback go stale after the next edit. | Derived fields (§3.1) are recomputed by the extractor on every file change. |
| 4 | A multi-part answer cannot be drilled into one part at a time. | Agents emit one staged diff per node; each diff is accepted, reverted or discussed on its own. |
| 5 | The user relays conclusions between side chats by hand. | Resolve writes a discussion's outcome as staged diffs onto its nodes; Async Workers write results to nodes. |
| 6 | Decisions are not recorded; the harness writes hidden memory. | ADRs are Intent Nodes changed only via accepted diffs; the Agent SDK is configured to load no memory or settings files. |

### 1.2 Non-goals for v1

- Languages other than TypeScript. Patchbay handles only TypeScript repos today; supporting another language means changing each place that assumes TypeScript:
  - the extractor (`src/extract/`), which parses with the TypeScript compiler API (§5.2);
  - the agent prompts, which tell the agent it works on a TypeScript codebase: `BUILD_PROMPT` (`src/builds.ts`), `DISCUSSION_PROMPT` and `FREE_PROMPT` (`src/discussions.ts`), and `SYSTEM_PROMPT` (`src/summarizer.ts`);
  - the `typecheck` MCP tool (`src/mcp/tools.ts`), which runs `tsc --noEmit`, and the Build and Finish checks that call it (§7.5);
  - `detectRunner` (`src/test-results.ts`), which knows only vitest and jest.
- Replacing code review of behavior. Behavior is checked by tests; Patchbay shows which tests enforce which invariants (§6).
- Workspace Switcher. One server process serves one target directory.
- Subsystem Clusters layout mode.
- Final visual design. Dark theme is the default; exact colors are not fixed by this spec.

## 2. Glossary

- **Node** — one card on the canvas, backed by one file in `.topology/`.
- **Layer** — one of `intent`, `contract`, `data`. Every node belongs to exactly one layer.
- **Derived field** — a field the extractor recomputes from source on every file change. Never edited by hand or by an agent.
- **Authored field** — a field written by the user or an agent, changed only through an accepted staged diff.
- **Staged diff** — a proposed `+` / `−` change to one authored field of one node. Stored in `.topology/.streams/` until accepted or reverted. Drift diffs are not stored: they are recomputed from the contract files on every read, and only the ids of reverted ones are stored (`.streams/reverted.json`).
- **Drift** — a state where an authored field contradicts a derived field (e.g. `effects_declared` lists no `net_out` for `ping`, but the derived effects of `ping` include it).
- **Discussion** — a multi-turn agent conversation bound to a set of nodes, or to the whole project. Ends with Resolve, Finish or Clear.
- **Free mode** — a Discussion whose agent edits code as it talks, without a committed contract first (§7.3). Whole-project Discussions start in free mode; Discussions bound to nodes do not.
- **Locked** — a Contract Node whose code changes only contract-first: an agent edits its file only to build a committed agent diff on it (§3.1, §7.5).
- **Invariant** — a condition on the system's state or behavior that must hold in every state the system can reach, e.g. "submitting the same order twice creates one order" or "`Discussions.say` refuses a message while the Discussion is `running`". Checked by the tests in its `enforced_by` (§6). A rule about how the code is written (a convention, a key binding, a naming scheme) is not an invariant: if it is broken, the code is inconsistent, but no state is wrong. Such a rule is a design choice and belongs in an ADR.
- **ADR** — an Intent Node that records a decision: what it is for (`purpose`), what was `chosen`, what was `rejected`, and when to revisit it (`drop_dead`). It may give rise to invariants but does not need any.
- **Async Worker** — a background agent task that writes its result to a new or existing node.
- **Collapse level** — the directory depth at which Contract Nodes are grouped on the canvas.
- **Function contract** — one function's inputs (parameters with their types expanded one level), output, side effects with the call path that causes each, callers, and calls. Derived. Keyed `<source path>#<name>`; class methods are `Class.method`.
- **Module** — a directory on the canvas (after single-child merging, §4.2). Any directory at any depth is a module.
- **Module interface** — the functions, types and values declared inside a module that source files outside the module import. Computed from actual imports, not from `export` keywords: an export used only inside its own module is internal.
- **Module contract** — a module's interface (each entry's function contract) plus how much sits behind it: internal functions and files. A module with a few interface functions and many internal ones is a deep module.
- **Summarized field** — a field a model writes from derived fields and linked intent. It stores the text, a `basis` hash of the inputs it was written from, and a status (`unreviewed`, `confirmed`, `overridden`). It is rewritten when its basis changes, unless the user overrode it. Purposes are the only summarized field (§3.1.2).

## 3. Node layers and schemas

All node files are human-readable and committed to git. Layout and edges are stored in `.topology/graph.json`.

### 3.1 Contract Nodes (layer `contract`)

**Status:** Built.

One Contract Node per source file. A directory node aggregates the Contract Nodes beneath it (§4.2).

File: `.topology/contracts/<path-with-dashes>.contract.toml`

```toml
id = "src-billing-invoice"
source = "src/billing/invoice.ts"

# ---- authored fields ----
title = "Invoice builder"
intent = ["prd-0002-checkout"]       # ids of Intent Nodes this contract comes from: why it exists
exports_declared = ["buildInvoice(cart: Cart, tax: TaxTable): Invoice", "type Invoice"]  # accepted export lines
invariants = ["inv-invoice-total-nonneg"]   # ids of Intent invariants this module must satisfy
locked = true                        # code changes only contract-first (§7.5); omitted when false

[effects_declared]                   # what each exported function is allowed to do (§5.4)
buildInvoice = []
"(file)" = []                        # top-level code and exported values; omitted when empty

# ---- summarized fields (written by a model, §3.1.2) ----
[summaries."(file)"]
text = "Builds an Invoice from a Cart and a TaxTable. Does not persist."
basis = "sha256:…"
status = "unreviewed"                # unreviewed | confirmed | overridden

[summaries.buildInvoice]             # one entry per function, by name
text = "…"
basis = "sha256:…"
status = "unreviewed"

# ---- derived fields (written by extractor; do not edit) ----
[derived]
imports = ["src/billing/tax.ts", "src/cart/cart.ts"]   # project files only
external_imports = ["node:fs", "semver"]                # packages and Node builtins
side_effects = []                    # union over every function in the file, direct + transitive, see §5.3
state_types = []                     # exported string-literal unions and enums
tests = ["test/billing/invoice.test.ts > buildInvoice > rejects negative totals"]
source_hash = "sha256:…"

[[derived.exports]]
name = "buildInvoice"
kind = "function"
signature = "(cart: Cart, tax: TaxTable): Invoice"
# side_effects = [...] per export, omitted when empty

[[derived.exports]]
name = "Invoice"
kind = "type"
```

There is no extraction timestamp: re-running `patchbay init` on unchanged source produces byte-identical files, so `.topology/` only shows git diffs when code changed.

**Locked.** `locked = true` marks a file whose code must change contract-first (see §3.1.3 for repo-level locks and task-level write scopes).

#### 3.1.1 Function contracts and symbol uses

**Status:** Built.

Each Contract Node also lists every named function in the file (exported or not: module-level functions, module-level `const f = () => …`, and methods of module-level classes) as a function contract, plus the project symbols the file uses:

```toml
[derived]
uses = ["src/billing/tax.ts#rateFor"]        # project symbols this file imports, by declaring file

[[derived.functions]]
name = "buildInvoice"
exported = true
line = 12
signature = "(cart: Cart, tax: TaxTable): Invoice"
returns = "Invoice"
return_fields = [ { name = "total", type = "number", optional = false } ]
side_effects = []
calls = ["src/billing/tax.ts#rateFor"]
called_by = ["src/checkout/submit.ts#submitOrder"]

[[derived.functions.params]]
name = "cart"
type = "Cart"
optional = false
fields = [ { name = "lines", type = "CartLine[]", optional = false } ]

[[derived.functions.effect_paths]]
effect = "net_out"
path = ["src/x.ts#a", "src/y.ts#b", "fetch() at src/y.ts:40"]   # one call path per effect
```

`fields` / `return_fields` expand an object type one level (at most 15 properties). Built-in types (`Promise`, `Map`, `Date`, arrays) are not expanded; for `Promise<T>` the fields of `T` are listed. `uses` resolves through barrels, so importing `getCommitInfo` from a package's `index.ts` records the file that declares it. Module interfaces (§4.2) are computed from `uses`.

#### 3.1.2 Purpose

**Status:** Built.

A purpose says what a function, file or module does for its callers, in one or two sentences. It is shown under the item's name on its card. A purpose is a summarized field: a model writes it, and the user confirms it, edits it or asks for a new one. Why the item exists is a separate authored field, `intent` (ids of Intent Nodes). A purpose is written from the code and may use linked intent only for its wording.

**Deviation from rev 2.** This section replaces the rev 2 design. See "Rev 2 design (not built)" below and §11.

Targets and storage:
- Function: `fn:<source>#<name>`, stored in the contract file's `[summaries]` under the function name.
- File: `file:<source>`, stored under `[summaries."(file)"]`.
- Module: `mod:<path>`, stored in `.topology/modules/<path-with-dashes>.module.toml`. Only folders with at least 2 files under them get one. A folder with one file shows that file's purpose.

Input and basis (`summaryTargets` in `src/summaries.ts`):
- Function: its function contract, its source lines and the text of linked Intent Nodes.
- File: its exports, its functions with their purposes, its side effects, its source and linked intent.
- Module: its module interface with each entry's purpose, its internal function count, and its files with their purposes.
- Each input also holds the current purpose, and the model returns it unchanged when it is still accurate.
- `basis` hashes the source hashes, linked intent and the purposes of the target's inputs. A changed function purpose queues its file, and a changed file purpose queues its module.

Queue and worker:
- A target is pending when it has no purpose or its stored `basis` differs from the current one. An `overridden` purpose is never pending. When its basis changes it is listed as stale, and Confirm clears that.
- The queue is recomputed after every extraction and every user action. Every change to an artifact queues an update of its purpose, even when the text ends up the same.
- `SummaryWorker` writes functions, then files, then modules deepest first, 4 calls at a time. A target waits while any of its inputs is pending or failed in the current run, so a module is never written from files without purposes. A batch in which every call fails stops the worker until the next change.
- Status after a write: `confirmed` stays `confirmed` when the new text is identical; any other new text is `unreviewed`.
- Each call is one Agent SDK `query()` (§7.1) on the user's own Claude Code login: `claude-opus-5-5` by default (`--summary-model` picks Sonnet 5.5 or Haiku 5.5), the summarizer system prompt in place of Claude Code's, no tools, one turn, low effort.

Controls:
- Drawer: Confirm, Edit (stores an `overridden` purpose) and Regenerate (drops the purpose so it is queued again).
- Top bar: queue state, and a Purposes on/off switch. Each purpose is one model call on the user's usage, so off stops the worker after the calls in flight return. Off is saved per repo in the user's settings file outside the repo (`~/.config/patchbay/settings.json`), so it holds across restarts and does not reach anyone else who opens the repo. `--no-summaries` turns purposes off for one run.

##### Rev 2 design (not built)

Rev 2 made `purpose` an authored field that an agent never writes freely. Its text, kept here so the design can be restored:

> `purpose` is authored, but it is not free text written by an agent. It is the link from a contract to the intent behind it:
>
> ```toml
> purpose = "Builds an Invoice from a Cart and a TaxTable. Does not persist."
> purpose_source = { intent = "prd-0002-checkout", kind = "stated" }   # stated | inferred
> ```
>
> - `stated`: the Intent Node (PRD, ticket or ADR) says what this contract is for.
> - `inferred`: the Intent Node asked for something, and this purpose is inferred from the implementation that was built for it.
>
> A purpose without a `purpose_source` is shown as unlinked. Until Intent Nodes exist (step 4), every purpose is empty.

Under rev 2, a repo with no PRDs or tickets (changesets, or Patchbay itself) shows no purposes at all. The user decided on 2026-11-11 to have a model write purposes: "I'm okay with a model producing a purpose. That purpose should take into account linked intent, but purpose should be separate from intent." They also said every update to an artifact must queue an update of its summary, so that it stays current.

To go back to rev 2:
1. Turn purposes off: the Purposes switch, or `--no-summaries`.
2. Add `purpose` and `purpose_source` back as authored fields, changed only through staged diffs. `intent = [...]` already holds the Intent Node ids. `purpose_source.kind` (`stated` / `inferred`) has no field today.
3. Remove `[summaries]` from contract files and delete `.topology/modules/`. The code is in `src/summaries.ts` (queue, worker, storage), `src/summarizer.ts` (the model call), `src/settings.ts` (the switch), `serve` in `src/cli.ts`, `POST /api/summaries` and `POST /api/summaries/enabled` in `src/server/server.ts`, and `ui/src/purpose.ts` with the Purpose section in `ui/src/Drawer.tsx`.
4. A middle path: keep the model-written text, and show it as unlinked until an Intent Node states or implies it (rev 2's `purpose_source`).

Side-effect vocabulary (v1): `db_read`, `db_write`, `net_out`, `fs_read`, `fs_write`, `env_read`, `process_spawn`, `clock`, `random`.

#### 3.1.3 Locks

**Status:** Partly built. Not built: task-level write scopes.

Locks constrain which files an agent may edit, at two levels:

- **Repo-level locks (built):** `locked = true` on a Contract Node marks a file whose code must change contract-first, such as code that guards security or consistency. No agent edits it except to build a committed agent diff on its node (§7.5); every other file can be changed in free mode (§7.3). "Lock" and "Unlock" on the file card's panel write the field directly (the user's choice, like Accept). An agent can only propose it with `stage_diff(field: "locked")`. A locked card shows a lock.
- **Task-level write scopes (not built):** per-session write allowlists on a Discussion or Build. Even when other files in the repo are unlocked, a specific agent operation may be restricted to edit only a chosen set of bound files or modules, enforced by the same `pathPermission` / `canUseTool` gate (§7.3, §7.5). This lets the user confine an agent to one subsystem without locking the rest of the repo.

### 3.2 Intent Nodes (layer `intent`)

**Status:** Partly built. Not built: staged Contract and Data Nodes from a request, and "Break into tickets".

File: `.topology/intent/<id>.<kind>.md` with kind `adr`, `prd`, `ticket`, `issue`, `invariant` or `request`. YAML frontmatter plus a Markdown body. All fields are authored. When the frontmatter has no `id` or `kind`, they come from the file name. A file that cannot be read is listed in the Intent tab with the reason.

Tickets are Intent Nodes, not task-tracker items: breaking a PRD into tickets often forces intent to be declared that the PRD left implicit. A ticket links to the PRD it came from (`parent: prd-…`) and can be a contract's purpose source.

**Issues.** An issue records a problem the user noticed, with no fix chosen: what is wrong, where it shows, and what is still unclear. It has `status: open` (the default) or `done`, like a request, and is never built: a ticket nested under it (`parent: issue-…`) says what to do about it. "+ Issue" at the top of the Intent tab writes one from a title and the user's words, not staged (the words are the user's), with `created`; `POST /api/issues {title, text?}`. A Discussion's "Resolve as issue" (§7.3) proposes one, staged.

`source: <repo path>` makes an Intent Node stand for a doc that already exists (a `SPEC.md` written before Patchbay). The node's body is that file's text, read on every load, so the doc is not copied and cannot go stale. The Intent tab shows the doc as an outline of its `#`–`####` headings, each section opened in place and rendered as Markdown (GitHub flavor: tables, code blocks, lists). A missing source, or one outside the repo, is listed as an unreadable file. Edits to any `.md` file outside skipped folders refresh the canvas.

**Status lines.** A section of a source doc that describes something to build starts with a status line: `**Status:** Built.`, `**Status:** Partly built.` followed by what is not built, or `**Status:** Not built.` The Intent tab shows it as a badge beside the heading, and the doc card's header counts the sections in each state. Sections that describe nothing to build (purpose, glossary, build order, open questions) have none. §9 records when each step was done.

**Intent produces nodes.** A request, spec or ticket can produce staged diffs and new nodes of any layer: Contract Nodes, Data Nodes, or other Intent Nodes (breaking a PRD into tickets). Built so far for Intent Nodes:

- **Nesting.** Intent Nodes nest through `parent` the way functions nest in files and files in modules. A card with nested nodes shows "▸ 3 tickets" and opens them below itself. A child of a node with a `source` doc may name a `section` (`"4.1"`, `"4.1."` or the full heading); it is shown under that heading in the doc's outline, with a count beside the heading. A request nests under a ticket with `patchbay request start --parent <id>`. A missing parent, or parents that lead back to the node, put it at the top level and are listed as errors.
- **Staged Intent Nodes.** `patchbay intent add <kind> <title> [--parent] [--section] [--purpose] [--text]` writes a node with `staged: true` and `request: <active request>`. The Staged list shows it under that request as "New Intent Nodes", and the Intent tab shows it with a dashed border and Accept / Revert; a parent with staged nodes under it opens by default. Accept removes `staged`, and also accepts the node's staged parents. Revert deletes the file, and also the staged nodes under it. Nodes that are not staged are never deleted. Accept records `accepted: <time>`.
- **Undo accept.** An accepted node can go back to staged (and from there be reverted) while nothing is built on it: no node nested under it is accepted (a request is never staged, so any request started under it counts), and no Contract Node lists it in `intent`. Only a node that was staged in Patchbay (`accepted` or `request` set) can; a hand-written node cannot. The Intent tab shows "Undo accept" under the card, disabled with the reason once something is built on it. What was built from a node after that is read from git history, not from Patchbay.
- **Not built:** staged Contract and Data Nodes from a request, and an overlay action ("Break into tickets") that asks a model to propose them; today an agent runs `patchbay intent add`.

```yaml
---
id: adr-0003-invoice-is-pure
kind: adr            # adr | prd | ticket | issue | invariant | request
title: Invoice building is pure
purpose: Keep invoice math testable without a DB.
chosen: buildInvoice takes all inputs as arguments and returns a value.
rejected:
  - Fetch tax rates inside buildInvoice.
invariants:
  - id: inv-invoice-total-nonneg
    rule: Invoice.total is never negative.
    enforced_by:
      - "test/billing/invoice.test.ts > buildInvoice > rejects negative totals"
drop_dead: Revisit if tax rates must be fetched per line item at runtime.
---
Free-form notes.
```

#### 3.2.1 Requests

**Status:** Built.

A request is the smallest Intent Node: something the user asked for, in their words. Every change has a reason, and most reasons start as a request ("make purposes toggleable"), long before anyone writes an ADR for them. Requests let the Staged list show which diffs came from which request, instead of one flat list.

```yaml
---
id: req-20261112-make-purposes-toggleable
kind: request
title: Make purposes toggleable
status: open          # open | done
created: 2026-11-12T09:32:00.000Z
---
I can see this being pretty intensive on someone's usage, so I want it to be something that can be toggled on or off.
```

- **Active request.** At most one request is active per repo, stored in `.topology/.streams/active-request.json` (not committed: it is one person's working state). Whoever makes the change sets it: the agent with `patchbay request start <title> --text <the user's words>`, or the user from the top bar. `patchbay request stop` clears it; `patchbay request done` marks the request done and clears it, unless the request has outside edits (below).
- **Linking diffs.** Drift diffs are recomputed from the code, so nothing in them says why they happened. When the server first sees a drift diff id, it records the active request for it, or null when none is active, in `.topology/.streams/diff-origins.json`. A diff keeps that link until it is gone (accepted, or the code changed back); if the same drift comes back later, it is linked to whatever is active then. Starting a request never claims diffs that were already staged.
- **Showing it.** The Staged list groups diffs by request: the active request first, then the others newest first, then "Not linked to a request". The top bar shows the active request, with ✕ to stop it, or "+ Request", which opens a form over the current tab. The Intent tab lists requests with how many staged diffs and which files each one has.
- **Outside edits**. While a request is active, the server records each file it sees change in `.topology/.streams/request-edits.json` (`{ "<request id>": [paths] }`): any file git does not ignore, outside `.topology/`, not only the files the extractor reads (a `.css` file or `SPEC.md` counts). These are edits made outside a Patchbay Build or Discussion, by an agent such as Claude Code or by the user. Edits made while the server is not running are not recorded. A deleted file git does not track, such as an editor's temp file, is dropped from the list. The server writes its port to `.topology/.streams/server.json`. `patchbay request done <id>` on a request with outside edits and no `done` Build runs the checks of §7.5 on them instead of marking the request done:
  - The edited files are the recorded paths that still differ from `HEAD` (`git status --porcelain`), so an edit that was undone drops out. With none left, `request done` marks the request done as before.
  - When the checks pass, it records a `done` Build of the request (`source: "outside"`, its `edited` files and checks, no transcript), sets `built_at`, and clears the active request. The request stays open and shows Commit code (§7.5, step 3), which marks it done.
  - When a check fails, it prints the failing output, exits with status 1 and records nothing; the request stays active, so the agent fixes the code and runs `request done` again. The drift check fails while effect drift on the edited files is still staged: the user accepts or reverts it first, so outside work goes Accept, then `request done`, then Commit code.
  - It asks the running server to run the checks (`POST /api/requests/done` with `{ "id" }`), so the Build appears in the app at once; with no server running, it runs them itself.
- **Accepted diffs.** Accept records each diff in the request's `accepted_diffs` (§4.1), which names the Contract Node it changed.
- Open: promoting a request to a ticket or an ADR.

### 3.3 Data Nodes (layer `data`)

**Status:** Not built.

File: `.topology/manifests/<id>.manifest.toml`, pointing at a `.csv`, `.json` or `.evidence.md` file. `schema`, `stats` and `sample` are derived fields computed from the backing file. `title`, `purpose` and `proposed_constraint` are authored. Data Nodes are built last (§9).

### 3.4 Edges

**Status:** Partly built. Not built: `evidences` (no Data Nodes). `constrains` and `verifies` are shown as card badges and through `list_neighbors`, not stored in `graph.json`.

Stored in `.topology/graph.json`. Edge kinds: `imports` (derived; kept on disk, not drawn), `calls` (derived from function contracts; drawn on the Contract tab), `constrains` (Intent → Contract, from a Contract's `invariants` list), `verifies` (test → invariant, from `enforced_by`), `evidences` (Data → Intent or Contract, authored).

## 4. UI

### 4.1 Layer tabs

**Status:** Partly built. Not built: the Data tab's content and links to it; the combined view is deferred.

The canvas shows one layer at a time, chosen by tabs: **Intent**, **Contract**, **Data**. Each tab has its own layout (dagre, left-to-right).

Tabs are for reading. Writing, and starting work with a model, is an overlay opened from any tab, depending on what is selected and what kind of work is being started; today the only overlay is the "+ Request" form in the top bar.

The Intent tab has two views, switched at its top left and remembered per browser. **List** (the default) shows every Intent Node by kind, PRDs first, then ADRs, tickets, issues (open ones first, each with its status), invariants and requests. A node with `source` shows the doc's outline. A request card shows its words, status, and the staged diffs linked to it. Other cards show purpose, chosen and rejected options, invariants with each `enforced_by` test, marking the ones no test has (Remove accepts the diff, Keep reverts it), and the Contract Nodes whose `intent` lists them.

**Canvas** lays out one card per Intent Node, left to right with dagre like the Contract tab, with an edge from each parent to the nodes nested under it, labelled with the doc section (`§4.1`). A staged node has a dashed border and edge. Unparented requests stack in the first column. Clicking a card selects it, as in the list.

Clicking a node's card on the Intent tab selects it and opens a side panel with every diff of that node, through the requests nested under it: staged and reverted diffs with Accept and Revert, then accepted diffs. They are grouped by request, then by file; a file name reveals the card on the Contract tab, and "Show on Contract →" highlights the staged ones there. Esc or ✕ closes the panel. A request lists its accepted diffs in its frontmatter as `accepted_diffs` (`node`, `field`, `unit`, `op`, `value`, `at`), written on Accept. Diffs accepted before 2026-11-13 were not recorded.

Edges that cross layers are not drawn. They appear as badges on the card, e.g. "constrained by 2 ADRs" on a Contract Node. Clicking a badge switches tab and centers the linked node.
- A Contract file card has one badge per link reason and Intent Node kind, in its footer: "for N <kind>" (the contract's `intent` lists them), "constrained by N <kind>" (its `invariants` lists an invariant they hold), "from N requests" (a staged diff on it came from them). A badge with one node switches to the Intent tab, opens the nodes and doc section above it, centers it and flashes it. A badge with several lists them to pick from.
- On the Intent tab, a request's files and an Intent Node's linked files are links: clicking one switches to the Contract tab and reveals the card (opens its folders, selects and frames it). A staged diff on an Intent Node (`enforced_by`) has "Show on Intent" in the Staged list.
- A folder card has the same badges, for every file under it, each Intent Node counted once per reason.
- Not built: links to the Data tab (there are no Data Nodes yet). A request's link to a file lasts only while the diff is staged: after Accept the contract does not record the request.

A combined view is deferred until the tabs have been used on a real repository.

### 4.2 Collapse

**Status:** Partly built. Not built: the count of unenforced invariants on a folder card.

- Contract Nodes are grouped by directory. A directory with no Contract Nodes and exactly one subdirectory is merged into it (`packages/git` + `packages/git/src` show as one `git/src` node).
- Default collapse: expand directories breadth-first, shallowest first, while at most 30 cards are visible.
- A collapsed directory node is a module card. It shows the module contract: the module interface (each entry with its inputs, output and side effects), then the count of internal functions and files behind it. It also shows the union of `side_effects`, count of nodes with drift, and count of unenforced invariants beneath it.
- Clicking expand replaces the directory node with its child directories and files, drawn inside a frame. The frame's header names the module and lists its interface, so an expanded module still shows what crosses its boundary. Nested collapse (directory → subdirectory → file) is supported from v1; frames nest.
- A file card lists its functions. Each row shows inputs → output and the function's own side effects, and marks whether the function is in its module's interface, exported but used only inside its module, or not exported. Clicking a row opens its function contract.
- Canvas edges are function calls, not imports: an edge A → B means a function in file A calls a function in file B (from `calls` in §3.1.1). Each (caller function, callee function) pair counts once; edges between collapsed nodes are aggregated into one edge labelled with the number of pairs. Calls within one file draw no edge. An edge holding a call not yet committed is drawn as new (§4.4, new calls).

### 4.3 Card interactions

**Status:** Partly built. Selected cards keep their edges lit (built 2026-11-17). Not built: the "select neighbors" button and click-to-edit on authored fields.

- 1-hop spotlight on hover: highlight direct upstream/downstream nodes, dim the rest.
- Selected cards keep their edges lit and the other edges dimmed after the pointer leaves, until they are deselected. Cards are not dimmed. Hovering any card shows that card's spotlight instead while the pointer is on it.
- Multi-select with no limit; "select neighbors" button on each card.
- Click-to-edit on authored fields. Derived fields are read-only and visually distinct.
- Raw file drawer: opens the backing `.toml` / `.md` / `.csv` and, for Contract Nodes, the source file.
- Minimap in the bottom-left.

### 4.4 Staged diffs

**Status:** Built.

- Additions: green left border and tint. Removals: red left border, tint, strikethrough.
- Each diff line has Accept (`✓`) and Revert (`↺`). Card header has Accept All.
- Drift is shown as a staged diff on the authored field, proposed by the extractor (source `extractor`), so the user resolves it with the same Accept/Revert controls.
- Accept writes the change into the authored field of the contract file; `[derived]` is not touched. Revert keeps the authored field. If keeping it leaves the code contradicting the contract (an effect the code has but the contract does not declare, an export the code added, or a declared export the code no longer has), the line stays on the card as `✕ breaks contract` with Accept only, until the code changes back or the user accepts. A reverted removal of an effect (the code stopped doing something the contract allows) breaks nothing and disappears.
- An added effect's diff carries its cause: the shortest `effect_paths` entry from a function in the file to the call site (for a barrel, from the file it re-exports). Because `side_effects` is transitive, one new call adds the same effect to every file that reaches it (one `Date.now()` in `should-skip-package` staged 16 diffs in changesets). The call site is often old code in another file, so the cause also names the **new call**: the step in the path into the first function whose accepted contract already declares the effect. Example: `patchbayTools → setRequestStatus → fs.writeFileSync() at src/intent.ts:346`, where `setRequestStatus` already declares `fs_write`; the new call is `patchbayTools → setRequestStatus`, even though `src/intent.ts` did not change. When no function on the path declares the effect, the whole path is new and the call site is the cause. Diff lines show the new call in bold.
- The Staged list (toolbar button, right drawer) lists every staged diff in the repo, including inside collapsed folders. It groups added effects by new call (else by call site), labelled "`fs_write` in 3 places, because `patchbayTools` now calls `setRequestStatus` (`src/intent.ts`), which already has it", and removed effects by effect, each group with Accept all / Revert all. "Show" opens the folders down to a card, selects it and frames it.
- A collapsed folder card shows how many staged and contract-breaking diffs are on files beneath it.
- **New calls.** A new call is a (caller function, callee function) pair in different files that the code has and the committed contract file does not: the server reads `[derived].functions[].calls` of each contract file that differs from git `HEAD` (`git diff`, plus untracked contract files) and compares it with the `HEAD` copy. Every pair of a contract file not in `HEAD` (a new file) is new; a renamed function's pairs are new. Outside a git repo nothing is new. `GET /api/graph` lists them as `newCalls` (`{ from, to, effects }`: function ids, and the callee's `side_effects`). A pure call stages no diff, so new calls are worked out from git, not from staged diffs; they stay new until the contract files are committed (Commit contract or Commit code, §7.5), not until a diff is accepted.
  - On the Contract canvas an edge that holds a new call is drawn green and dashed, in both views and between collapsed folders, and its label adds "+N new" (N new pairs of its count). Hover and selection dim it like any edge; a lit new edge stays green.
  - The Staged list starts with a "New calls" section, one row per file pair (`src/a.ts → src/b.ts`) with each new function pair under it and the effects it brings (`saveUser` calls `writeCache` · `fs_write`), and "Show", which reveals the calling file's card.
  - **Effects on new calls.** Each new call carries its callee function's `side_effects` (transitive, §5.3), because `effects_declared` holds effect kinds per function: when `saveUser` already declares `fs_write` and gains a call to `writeCache`, which also does `fs_write`, no effect diff is staged, and the new call is the only sign of the new write. A new edge's tooltip lists each new call on it with its effects (`src/a.ts#saveUser → src/b.ts#writeCache · fs_write`). A call to a pure function shows no effects.
- **Request dots.** Every diff line, on cards and in the Staged list, starts with a dot in its request's color (§3.2.1), so diffs from the same request match across cards. Requests are colored newest first from 8 colors. A hollow dot means the diff is not linked to a request.
- **Intent focus.** The Intent Node whose staged diffs the Contract canvas highlights. A request's diffs are its own; a ticket's or PRD's are those of every request nested under it. It is set by clicking a request dot, "Highlight" on a Staged list request group, or "Show N staged diffs on Contract →" under an Intent tab card, which switches to the Contract tab. The canvas opens the folders down to those cards and frames them, outlines them and the folders around them, dims every other card and edge, lists the focused diffs first on each card, and dims the card's other diff lines. A bar at the bottom names the node and counts its diffs and files, with "Show all" (frame them again), "Subgraph", "Discuss" and ✕; Esc also clears it. "Discuss" opens a new Discussion (§7.3) bound to the focused Intent Node and its files (at most 20 in all, the Intent Node first), so the agent reads those diffs with `read_node` and the user can question them. The Data tab will use the same focus once Data Nodes exist (step 7).

### 4.5 Streams dock

**Status:** Partly built. Not built: Async Workers in the list, and framing an entry's bound nodes on click.

Lists Discussions and Async Workers with state `running`, `awaiting_review`, or `idle`. Clicking an entry selects its bound nodes and pans/zooms to frame them. So far the list is the top of the Discussions window (§7.3): clicking an entry opens its transcript, and its bound nodes are links to their cards. Discussions are never `idle`; that state is for Async Workers.

### 4.6 Subgraph view

**Status:** Built.

The Contract canvas has two views: the **whole graph** (every file in its folders, §4.2) and a **subgraph**, which shows only some files, laid out on their own so the cards and calls between them sit together.

- "Subgraph" on the selection bar opens it for the selected files (a selected folder stands for every file under it). "Subgraph" on the intent focus bar opens it for the files holding the focused diffs.
- The subgraph shows those files (the **core**), and, with "connected files" on (the default), every file one call away from a core file. It is laid out left to right with dagre, without folder frames. Every call between two shown files is drawn; calls into and out of core files are always lit. Connected files are faded; hover works as on the whole graph.
- There is at most one subgraph, and it exists only while it is on screen. The toolbar names it ("Subgraph: src/cli.ts"). Subgraph on the selection bar, inside the subgraph too, replaces it with the selected files' subgraph.
- "← Whole graph" on the toolbar, or Esc with nothing selected, clears the subgraph and returns to the whole graph with its open folders and layout kept. The subgraph's core files are opened, selected and framed there, so Subgraph on the selection bar opens the same subgraph again.
- "Show on canvas" in a Discussion opens the subgraph of its touched nodes (§7.3), named after the Discussion; the files it only read are shown faded, like connected files.
- "Discuss" on the subgraph toolbar opens a new Discussion (§7.3) bound to the files on screen: the core files first, then connected files, at most 20. Selecting cards in the subgraph and pressing Discuss on the selection bar works as on the whole graph.
- The intent focus applies in both views. "Show" in the Staged list frames a card in the subgraph when it is there, and otherwise returns to the whole graph.

## 5. Extractor (bottom-up)

### 5.1 Trigger

**Status:** Built.

`fs.watch(root, { recursive: true })` (Node ≥ 22, no `chokidar` dependency) watches the target directory. Changes count when they are to `.ts`/`.tsx`/`.mts`/`.cts` files, `tsconfig.json`, `package.json`, `pnpm-workspace.yaml`, or `.topology/effects.toml`, outside `node_modules`, `.git`, `dist`, `build`, `out`, `coverage` and `.topology/`. After 200 ms without further changes, the extractor re-runs over the whole repo (about 1 s for changesets' 90 files, 1.8 s for bullmq's 122) and rewrites only the contract files whose content changed. At most one run is in progress; changes during a run trigger one more. Per-file incremental extraction is deferred until a full run is too slow. `patchbay [dir]` also runs one refresh at startup, since code may have changed while nothing was watching. The server announces each run over `GET /api/events` (server-sent events: `extracting`, `updated`, `error`), and the UI reloads the graph while keeping open folders and card positions: cards below a card that got taller move down; a new file or folder triggers "Tidy layout" for the open folders.

### 5.2 Parsing

**Status:** Built.

Uses the TypeScript compiler API (`ts.createProgram` with the repo's `tsconfig.json`) so imports and types resolve. tree-sitter is not used in v1.

### 5.3 Side-effect detection

**Status:** Partly built. Not built: reporting unresolvable calls (item 4, deferred).

1. **Direct effects**: match call sites against a table of known APIs (`fetch`, `axios.*`, `node:fs` / `fs/promises`, `process.env`, `child_process`, `Date.now`, `Math.random`, and DB clients: `pg`, `prisma`, `drizzle`, `mongoose`). The table is a config file in Patchbay, extendable per repo via `.topology/effects.toml`.
2. **Transitive effects**: a function's effects = its direct effects ∪ effects of every function it references, resolved through the type checker. "References" includes calls, functions passed as arguments (`paths.map(load)`), inline callbacks, and `this.method()`. A file's `side_effects` = union over every function and initializer in the file.
3. **Value units**: a non-function variable or class-field initializer is analyzed as its own unit. Code that references the variable inherits what the initializer references. Example: `const loader = new DataLoader(batchLoad)`; any function calling `loader.load()` inherits `batchLoad`'s `net_out`.
4. **Unresolvable calls** (dynamic dispatch through interfaces, `any`) are not yet reported. Deferred: without installed dependencies most external values are `any`, so a naive `unknown` report is mostly noise.
5. **Type-based matching**: DB and cache clients are called as methods on instances (`prisma.user.create(...)`, `redis.set(...)`). The effect table matches, in order: the module that declares the called symbol; the module the call's root identifier is imported from; the module that declares the root value's type; the module whose constructor or factory built the root value (`const prisma = new PrismaClient()`, traced through local variables and default exports). The last two rules let extraction work on a repo whose dependencies are not installed.
6. **Workspace packages**: in a monorepo, imports of workspace package names (e.g. `@changesets/git`) resolve to that package's source files, not its built `dist/`, so transitive effects cross package boundaries.

### 5.4 Drift detection

**Status:** Built.

After extraction, compare derived fields to authored fields and stage a diff for each mismatch:
- Effects, per exported function: `effects_declared.<name>` is compared to that function's derived `side_effects` (transitive, so a private helper's effects count in every exported function that reaches it). A method of an exported class is keyed `Class.method`. Effects that no exported function has (top-level code, exported values such as `export const loader = new DataLoader(batch)`) are compared under `"(file)"`. A barrel declares nothing for what it re-exports: the file that declares the function does. An effect the code gained is `+` on the function that gained it, even when another function in the file already declares it; an effect it lost is `−`. The diff's cause is the shortest call path from that function to the call site.
- An export was added, removed, or its signature changed: `exports_declared` is compared to the derived `exports`, one line per export (`name(params): T` for functions, `<kind> name: T` for consts, `<kind> name` for types). A changed signature is a `−` of the old line and a `+` of the new one. Signatures longer than the extractor's truncation limit are compared truncated. A type's body is not compared, only its name.
- A test listed in an `enforced_by` no longer exists: no test file the extractor found has that test id. The diff is a `−` on the Intent Node that holds the invariant (`unit` is the invariant id). It breaks the invariant when reverted, because the invariant then claims a test that does not exist. Accept removes the id from `enforced_by` in the node's frontmatter. The diff lists up to 3 test ids from the same test file that no invariant lists, longest shared prefix first, so a renamed test can be found; adding the new id is a hand edit.

`patchbay init` seeds `effects_declared` and `exports_declared` from the derived fields for contracts that have never had them, so the first run shows no drift: init means "the code as it is now is the accepted contract". The watcher never seeds, so a file created while it runs has every effect and export staged as `+`. A contract whose source file was deleted is left on disk, left out of `/api/graph`, and counted as "stale" in the top bar.

## 6. Invariants and enforcement

**Status:** Partly built. Not built: a watch mode for `patchbay test`.

- Every invariant has an `enforced_by` list of test IDs (`<file> > <describe> > <it>`). An invariant is either an entry in a node's `invariants` list, or an Intent Node of kind `invariant` with top-level `rule` and `enforced_by` (its id is the invariant id).
- The extractor discovers test IDs from vitest/jest files statically.
- `patchbay test` runs the test runner with JSON output and stores results in `.topology/.streams/test-results.json`: the run's start time, the runner, a status (`passed`, `failed`, `skipped`) per test id, the first 2000 characters of each failure message, and the error of each test file that failed to load. A test id from the runner is `<file> > <describe…> > <it>`, the same id the extractor finds statically; an `it.each` title with placeholders gets a different id at run time and shows as "not run". There is no watch mode yet.
- Invariant cards show pass/fail per linked test. An invariant with empty `enforced_by` shows as **unenforced**. Contract file and folder cards show "N tests · all passed" (a folder counts every test of the files under it), "· K failed" or "· K not run" against the last run; the tooltip lists the failed tests and when the run was. A test not in the last run is "not run", so results go stale silently until the next `patchbay test`.

### 6.1 State map

**Status:** Partly built. Built: flat string-literal union and enum extraction (`derived.state_types`). Not built: discriminated unions, state interactions and transitions, State Map view, unconstrained-state diagnostics, and state drift.

A state map shows the domain states the system can reach and which functions can move it between them, without requiring the developer to read implementation branches line by line.

- **State extraction:** extend `derived.state_types` beyond flat string-literal unions and enums to include **discriminated unions** (tagged unions carrying per-state payloads, e.g., `{ state: "running", abort } | { state: "error", error }`).
- **Path-insensitive state interactions:** static extraction does not evaluate `if` conditions or simulate `while` loops. Instead, it over-approximates reachability per function by recording:
  - **Writers / producers:** which state values a function assigns or returns.
  - **Guards:** `if` / `switch` checks on the state field itself, which identify precondition (`from`) states.
  - **Transitions:** observable `from → to` edges per function. Arbitrary business conditions remain inside the black box; tests and invariants verify that the right inputs produce the right state, output, and side effects.
- **Scope (avoiding state explosion):** never render the global Cartesian product of all states in an application.
  - **Primary view:** one state machine per domain state type (states as nodes, writing functions as edges, guarded functions listed on states, with badges for invariants and tests covering each transition). Most domain state types have 3–8 states and stay readable at a glance.
  - **System-level view:** cross-entity relationships are shown as coupling edges between small state machines (e.g., `BuildState.running` blocks `Discussion` free-mode edits; `Discussion.finish` creates a `Build` in `done`), not by multiplying their states together.
- **Unconstrained-state diagnostics:** if a single state type accumulates excessive values/writers, or an entity mixes many orthogonal optional/boolean flags alongside a state field, flag it as a structural smell indicating options are not constrained into a clean discriminated union.
- **State drift:** stage diffs in `drift.ts` when code adds or removes a state value or when a new function begins mutating a state field, reviewed with the same Accept / Revert flow as `effects_declared`.

### 6.2 Behavioral and structural verification

**Status:** Partly built. Built: static test discovery, `patchbay test`, `enforced_by` drift, module interface computation, and runtime-only test crediting. Not built: `source_hash`-bound test staleness, the link path and fan-out anomalies, a runtime coverage cross-check, module boundary contracts, cycle detection, type-shape drift, purity caveats, and automated invariant bootstrapping.

Trusting a codebase without reading every line requires verifying both **behavior** (that inputs produce expected outputs, state transitions, and side effects) and **structure** (that boundaries stay tight enough for humans and agents to make changes without blast-radius creep).

- **Behavioral verification:**
  - **Accurate test attribution:** a test file credits all of its tests to (a) each project file it imports at runtime, (b) the file declaring each value it imports, so a test importing through a barrel credits both, and (c) each barrel that re-exports a value the test imports from anywhere. An import written as type-only, or whose target has no runtime value (an interface imported without `type`), credits nothing, and a barrel that re-exports only types gets no tests. `graph.json` stores every discovered test id as `tests`, and `enforced_by` drift and the UI's test counts read that list, so a test whose file credits nothing is still found. `runChecks` (§7.5) runs the test files credited to the changed Contract Nodes, so it runs fewer files than when type-only imports and whole-file re-export inheritance credited tests. Not built: surface the link path (like `effect_paths`) and fan-out anomalies, and optionally cross-check static links against runtime coverage (`vitest --coverage`).
  - **Staleness & coverage honesty:** record each contract's `source_hash` alongside results in `test-results.json` so edits immediately mark affected cards as `stale` instead of showing a green checkmark from an older run. In `runChecks` (§7.5), distinguish "no linked tests" (warning) from "tests passed", and explicitly run every `enforced_by` test for invariants attached to changed contracts.
  - **Invariant adoption & richer checks:** support automated bootstrapping (e.g., via an Async Worker) that proposes staged `invariants`, `enforced_by` links, and `locked` flags from existing tests and high-fan-in modules. Leave room to attach additional behavioral verification signals—such as mutation testing, property/fuzz tests, and contract tests—to the same Contract and Invariant nodes.
- **Structural verification:**
  - **Module boundary contracts & cycle detection:** allow `.topology/modules/*.module.toml` to declare `allowed_deps` / `forbidden_deps` (layering rules), automatically detect and flag circular dependencies (file-level and module-level), and stage drift when a previously internal file or symbol becomes part of a module's external interface.
  - **Exported type-shape drift:** compare the fields (or a structural hash) of exported interfaces and type aliases in `exports_declared`, so breaking changes to shared data shapes stage drift on the defining file.
  - **Purity caveats:** surface an indicator when a function with `side_effects = []` makes unresolvable or `any`-typed calls (§5.3), so "pure" means verified pure rather than unchecked.

## 7. Agents

### 7.1 Runtime

**Status:** Built.

Claude Agent SDK (TypeScript). Configured with `settingSources: []` so no CLAUDE.md, memory or user settings are loaded. The only context an agent receives is its prompt, the bound nodes, and what it reads through tools. It runs on the user's own Claude Code login (a claude.ai subscription, or whatever Claude Code is set up with); Patchbay never asks for or stores an API key.

The purpose summarizer (§3.1.2) is the first user of the runtime. It has no tools and no MCP servers, and runs one turn per purpose. If Claude Code is not logged in, the worker reports `no-login` and the top bar says to run `claude`, then /login.

### 7.2 Patchbay MCP server

**Status:** Built.

Patchbay's MCP server is named `patchbay`. Patchbay's own agent sessions (Discussions, §7.3) run it in process through the Agent SDK; `patchbay mcp [dir]` serves the same tools over stdio for any MCP client, such as Claude Code in the target repo. Tools (`src/mcp/tools.ts`):

- Read-only: `read_node(id)` (a contract id, a source path, `<source>#<function>`, or an Intent Node id; an Intent Node's answer lists the staged and reverted diffs of the requests under it, as the intent focus counts them, §4.4), `search_nodes(query, layer?)` (up to 30 matches), `list_neighbors(id, edge_kind?)` (`imports`, `calls`, `constrains`, `nesting`), `read_source(path, range?)` (inside the repo only; refuses `.git`, `node_modules` and `.env*`; numbered lines), `run_tests(filter?)` (runs `patchbay test`, §6), `typecheck()` (`tsc --noEmit`, first 60 lines).
- `stage_diff(node_id, field, op, value, rationale, unit?)` — the only way an agent changes an authored field. `field` is `effects_declared` (with `unit`, a function name or `(file)`; `value` must be in the effect table), `intent` (an Intent Node id), `invariants` (an invariant id) or `locked` (`true` or `false`, §3.1). A diff that changes nothing is refused. The diff is stored in `.topology/.streams/agent-diffs.json` with `source: "agent"`, the rationale and the active request, and shows with the extractor's staged diffs as `agent · <field>`; the tooltip shows the rationale. Accept writes it into the contract and records it in the request's `accepted_diffs`; Revert deletes it.
- `add_intent(kind, title, purpose?, body?, parent?, section?)` — a staged Intent Node (§3.2).
- `start_request(title, text, parent?)`, `finish_request(id?)` (§3.2.1).

The server's instructions tell the agent to start a request before changing code and to read nodes before proposing diffs. Agents are not limited to 1-hop context; they pull more nodes with these tools as needed.

### 7.3 Discussion

**Status:** Partly built. Not built: the setup skill.

- Started with **Discuss** on the Contract tab's selection bar (the selected files, at most 20), the subgraph toolbar (§4.6), or an Intent Node's panel; or about the **whole project**, with no bound nodes, from "+ New" in the Discussions window or from the chat bubble.
- **Discussions window.** A floating window over every tab, moved by its header and resized from its corner; its place and size are kept in the browser (`localStorage`). "Discussions" on the top bar opens or minimizes it; "—" minimizes it.
- **Keys.** In every Discussion text box (the bubble, a new Discussion, a reply) Enter sends and Shift+Enter adds a line; Enter while an input method is composing text confirms the text instead.
- **Chat bubble.** While the window is minimized, a one-line composer sits at the bottom center of the page (canvas bars at the bottom center move above it). Enter sends: a reply to the Discussion open in the window, named in the bubble with its state, or, with none (✕ drops it), the first message of a new Discussion about the whole project. The turn runs in the background; the bubble shows "running" and then "your turn", and ⤢ opens the window.
- Multi-turn. The agent can read anything through the read-only tools of §7.2; outside free mode it can call `stage_diff` and `add_intent` only during Resolve and has no built-in tools (no file edits, no shell). In both modes it loads no settings, hooks or CLAUDE.md files. The first prompt carries `read_node` of each bound node.
- Each message is one Agent SDK `query()` with the user's Claude Code login (model `claude-opus-5-5`); turns after the first resume the same SDK session. The transcript (messages, tool calls as one line each, state) is stored in `.topology/.streams/discussions/<id>.json`. States: `running`, `awaiting_review` (the agent answered; the next message is the user's), `error` (the turn failed, or Patchbay stopped during it; the user can send another message). A message sent while a turn runs is refused.
- **Resolve**: one last turn with `RESOLVE_PROMPT`: the agent converts the discussion's outcome into staged diffs on the bound nodes (and may propose a new Intent Node, e.g. an ADR). Its proposals are linked to a request of the discussion's own, `Discussion: <title>`, nested under the first bound Intent Node that is not a request; the active request is not changed. When the turn succeeds, the agent's last message is appended to that request's body under "Resolved:", the request is marked done, and the transcript and the SDK session are deleted. If the turn fails, the discussion stays, with the error; a retried Resolve reuses the same request.
- **Resolve as issue** (beside Resolve): the same, with `ISSUE_PROMPT` in place of `RESOLVE_PROMPT` and only `add_intent` with kind `issue`. The agent writes up the problem the discussion found as one staged issue: a title that names the problem, and a body with what is wrong, the evidence (files, functions, diffs) and the open questions or options discussed, without choosing one. For a discussion that found a problem the user has not decided how to solve.
- **Clear**: stops a running turn; the transcript and the SDK session are deleted; nothing is staged.
- **Stop** (shown while a turn runs, in place of Send): ends the running turn and keeps the transcript and the SDK session. The transcript gets a "Stopped." note and the Discussion waits for the user's next message, which resumes the same SDK session. Stop during Finish's checks ends them; nothing is recorded.
- **Free mode**. A Discussion about the whole project starts in free mode; "Contract first" in its header turns free mode off (refused once it has edited: Finish or Clear first), and a Discussion bound to nodes starts with it off. In free mode the agent can change code as it talks, the way an agent in Claude Code does, so the user can ask for X and get X:
  - Tools: those of a Build (§7.5): `Read`, `Glob`, `Grep`, `Edit` and `Write` limited to the repo by the same permission check (no `.topology/`, `.git/` or `node_modules/`, and the Locked rule), the read-only tools of §7.2 including `typecheck` and `run_tests`, and `stage_diff` and `add_intent` at any turn, not only in Resolve. No Bash: commands that set a repo up for Patchbay, such as building Patchbay's UI and starting its server, are run before the page can load, by a setup skill outside Patchbay (not built).
  - The first allowed edit starts the Discussion's request (`Discussion: <title>`, as for Resolve; a `stage_diff` or `add_intent` before any edit writes it too, and links to it) and makes it active until Finish or Clear, so the drift its edits cause is linked to it as it appears and shows on the Contract canvas while it changes. The previous active request is restored after. A free-mode Discussion that edits counts as the repo's one running code-change task: a Build cannot start while it edits, and it cannot edit while a Build runs.
  - An edit to a locked file is refused unless the request has a committed agent diff on that file's node. The refusal tells the agent to call `stage_diff` and to wait while the user accepts the diff and presses Commit contract; the Discussion then shows "Waiting for contract" until the commit.
  - **Finish** (beside Resolve and Clear, shown once the Discussion has edited) runs the checks of §7.5 on the files it edited. Failed checks go back to the agent as the next turn, at most 4 runs in all, as for a Build. When they pass, Patchbay records the work as a `done` Build of the request (`source: "discussion"`, with its `edited` files, checks and transcript), sets `built_at`, and appends the agent's last message under "Built:". The request then shows Commit code (§7.5, step 3), and the Discussion's transcript and SDK session are deleted.
  - Clear stops the agent and keeps its edits in the working tree; the request stays, with its drift, so the edits can still be accepted, reverted or committed by hand.
  - **Revert** (shown once the Discussion has edited, refused while a turn runs) puts back each file it edited as it was before its first edit in this Discussion: Patchbay saves a file's content (or that it did not exist) when the agent's first edit of it is allowed, in `.streams/discussions/<id>.before.json`. A file the agent created is deleted. The Discussion stays, with `edited` empty, and gives back the code-change task; the drift of those edits goes away once the watcher sees the restored files. The transcript gets a "Reverted: <files>" note, so the agent knows on its next turn.
- **Touched nodes**. A Discussion records the Contract Nodes it read (`read_node` of a contract id, source path or `<source>#<function>`; `read_source`; `Read`) in `read`, and, in free mode, the files it edited in `edited`. The Discussions window shows "Touches N files · M edited" and a checked chip per file, edited files first. "Show on canvas" opens a subgraph (§4.6) of them: the edited files as the core and the files it only read beside them, faded; with no edits, the read files are the core. "Narrow to these" binds the Discussion to the checked files (at most 20), so the next message's prompt carries their `read_node` and the conversation is about that part of the graph; it keeps free mode as it was.
- API: `GET /api/discussions`, `POST /api/discussions` with `{ "nodes", "text" }`, `POST /api/discussions/say` with `{ "id", "text" }` (409 while a turn runs), `POST /api/discussions/resolve`, `POST /api/discussions/clear` and `POST /api/discussions/finish` with `{ "id" }`, `POST /api/discussions/free` with `{ "id", "free": boolean }`, and `POST /api/discussions/narrow` with `{ "id", "nodes": [contract ids] }`. Turns run in the background; a `discussions` server event announces each change.

### 7.4 Async Worker

**Status:** Not built.

Background task with a goal and target nodes. Writes results only through `stage_diff` or by creating a new node with staged content. Never posts into a Discussion.

### 7.5 Code changes (top-down)

**Status:** Built.

Work in Patchbay is contract-first: a request's contract is accepted, then committed, then built. Accept never edits code. Each of the three steps is started by the user.

**1. Commit contract.** A request is ready to commit when it has no staged diffs left (every diff linked to it is accepted or reverted) and has accepted diffs that are not yet committed. Its group in the Staged panel and its card on the Intent tab then show **Commit contract**; "Commit now" commits earlier, while diffs are still staged. Committing runs `git add` on exactly these files, then `git commit -m "Contract: <request title>"`:

- the contract files named by the request's uncommitted `accepted_diffs`,
- Intent Nodes accepted under the request,
- the request file itself.

Code files and every other change in the working tree are left out. Before committing, Patchbay writes `committed_at: <time>` into the request's frontmatter, so the commit carries it (the request file cannot hold its own commit hash; `git log` on the file gives it). Diffs in `accepted_diffs` and Intent Nodes accepted under the request after that time are uncommitted, unless git already has their file as it is (the request file for diffs, the node's own file for a node): a request committed by hand, or before Commit contract existed, has nothing to commit. Committing uses `git commit --only`, so files already in the git index stay out too; if git fails, the request file is put back as it was. A repo that is not a git repository shows no Commit contract button. A contract file also holds `[derived]` fields, so the commit carries whatever the extractor last wrote there.

**2. Build.** After a commit, the request shows **Build** when a committed diff needs code: one with `source: "agent"` (proposed by an agent, e.g. from a Discussion's Resolve) on `effects_declared` or `invariants`. An agent's `intent` link needs no code, and extractor drift needs no build because the code already matches. Accept records each diff's `source`, and an agent's `rationale`, in `accepted_diffs`; diffs accepted before 2026-11-16 have no `source` and never need a build. It also shows Build when a committed ticket needs code: a ticket accepted under the request (its `request` names it, e.g. a ticket a Discussion's Resolve proposed). A ticket can ask for a change that no contract field records, such as what a function does on collapse, so it is built from its words. A request whose build finished keeps `built_at` in its frontmatter; agent diffs and tickets accepted before it are built. Build starts a code-change task.

**The code-change task** (`Builds` in `src/builds.ts`) is Agent SDK turns on the user's Claude Code login (model `claude-opus-5-5`), run in the background. Each task is model calls on the user's usage, so it starts only from Build. One task runs at a time per repo.

- Goal: make the code match the request's committed agent diffs and do what its committed tickets say. The first prompt carries the request's words, those diffs with their rationales, `read_node` of each node they change, and each ticket's title, purpose and body (its "Done when" included).
- Tools: `Read`, `Glob`, `Grep`, `Edit` and `Write`, limited to files inside the repo; edits under `.topology/`, `.git/` and `node_modules/` are refused, so it changes a contract only by staging a diff. An edit to a locked file (§3.1) is refused unless the build's goal has a diff on that file's node; the refusal tells the agent to propose a contract change with `stage_diff`, which stops the build as `proposed`. No shell: it checks its work with the `typecheck` and `run_tests` tools of §7.2. It also gets the other read-only tools of §7.2 and `stage_diff`. No settings, hooks or CLAUDE.md files are loaded.
- While it runs, its request is the active request, so new drift caused by its edits is linked to it (§3.2.1 Linking diffs) and shows under the same request in the Staged panel. The previous active request is restored when it ends.
- The request in the Staged panel and its card on the Intent tab show the task's state, Stop while it runs, and a Log with the checks and the transcript. States: `running`, `checking`, `done`, `proposed` (the agent staged a contract change) and `error`. The transcript is stored in `.topology/.streams/builds/<id>.json`.

The task is complete only when Patchbay itself (not the agent) checks, after re-running the extractor, that:

1. `tsc --noEmit` passes,
2. the tests linked to the changed nodes (their `tests`) pass,
3. there is no extractor drift on `effects_declared` of the changed nodes.

Drift on a locked node caused by edits to other files (a new effect reached through a call) is staged like any drift and marked locked in the Staged list, so the user sees that a locked contract moved.

The changed nodes are the nodes the committed diffs change plus the Contract Nodes of the files the task edited. Other drift, such as a changed export, is staged for the user like any drift.

A failed check is sent back to the agent as the next turn, on the same SDK session, with the failing output; after 4 runs of the checks the task stops in `error` and keeps its edits. If the agent cannot satisfy the contract (e.g. needs an undeclared side effect), it stages a diff proposing either a change to `effects_declared` or a split into two modules, and stops in `proposed`; the request then has staged diffs again and returns to step 1. When the checks pass, the agent's last message is appended to the request's body under "Built:".

**3. Commit code.** A `done` task, or a free-mode Discussion after Finish (§7.3), leaves its edits uncommitted for the user to review. Once the request has no staged diffs, it shows **Commit code** in place of Commit contract, which commits the files the task edited, their contract files, the contracts of drift accepted since the last commit, `graph.json` and the request file, with the message "<request title>", using `git commit --only`. The request is marked done and the task's transcript is deleted. Work done outside Patchbay gets Commit code the same way, once `patchbay request done` has recorded it as a Build (outside edits, §3.2.1). Its Commit code lists the edited files with a checkbox each, checked, so the user can leave out a file that was changed for something else; the files left out stay in the working tree.

API: `POST /api/requests/commit` with `{ "id" }` (step 1), `POST /api/builds` with `{ "request" }` (step 2; 409 while another runs or with nothing to build), `GET /api/builds`, `POST /api/builds/stop` with `{ "id" }`, `POST /api/requests/commit-code` with `{ "id", "files"? }` (step 3; 409 without a finished build or while diffs are staged; `files` is a subset of the Build's edited files, all of them when omitted), and `POST /api/requests/done` with `{ "id" }` (outside edits, §3.2.1; 422 with the failing checks). A `builds` server event announces each change.

### 7.6 Traces

**Status:** Built, for Discussions, Builds and purposes.

**Rule: every place in Patchbay that calls a model produces traces.** A new model call gets a span per call, with what it is for (the Discussion, Build or target id), the model, the outcome or error, and the token usage the SDK result carries, and a test with stubbed telemetry that checks those spans. The places that call a model today, all through the Agent SDK's `query()` (`@anthropic-ai/claude-agent-sdk`; Patchbay uses no other model client):

| Place | Code | Spans |
| --- | --- | --- |
| Discussions (§7.3) | `Discussions` in `src/discussions.ts` | `discussion turn {id}`, `discussion checks {id}` |
| Builds (§7.5) | `Builds` in `src/builds.ts` | `build turn {id}`, `build checks {id}` |
| Purposes (§3.1.2) | `summaryCall` in `src/summarizer.ts`, called by `SummaryWorker` in `src/summaries.ts` | `purpose batch`, `purpose call {id}` |

When `LOGFIRE_TOKEN` is set in the environment that starts the server, or the Logfire CLI's `logfire init` wrote a project credential to `.logfire/logfire_credentials.json` in the server's working directory (`$LOGFIRE_CREDENTIALS_DIR` when set), Patchbay sends traces of its model calls to that Logfire project (`src/telemetry.ts`, `@pydantic/logfire-node`). Without either, nothing is traced or sent. Patchbay never writes the token; the SDK reads it, and Patchbay hands it only to the Claude Code processes of its turns. `.logfire/` is git-ignored by its own `.gitignore`.

- Each Discussion turn and Build turn is a span, `discussion turn {id}` or `build turn {id}`, with the model, free mode or resolve (Discussions), the attempt (Builds), and from the SDK: the Claude Code `session_id`, `duration_ms`, `duration_api_ms`, `num_turns`, `total_cost_usd`, token usage and the last text.
- Its children: a `model response` span per API response, from the moment the model had everything it needed (the prompt or the last tool result) to the response, with its token usage; and a `tool` span per tool call, from `tool_use` to `tool_result`, with the input, the output size and any error.
- The checks after a Build turn or a Discussion's Finish are a span, `build checks {id}` or `discussion checks {id}`.
- Each turn's Claude Code process gets the env that makes Claude Code export its own events, metrics and beta spans to the same project, under the turn's trace: `CLAUDE_CODE_ENABLE_TELEMETRY=1`, `CLAUDE_CODE_ENHANCED_TELEMETRY_BETA=1`, the OTLP exporters, endpoint and `Authorization` header, `OTEL_LOG_TOOL_DETAILS=1`, `TRACEPARENT`, and `OTEL_RESOURCE_ATTRIBUTES` with `patchbay.kind` and `patchbay.id`. A variable already set in Patchbay's environment wins, so `OTEL_LOG_USER_PROMPTS=1` there turns on prompt text.
- Each batch of purpose calls `SummaryWorker` sends at once (up to its concurrency, all of one order level) is a span, `purpose batch`, with the target kind, the order level, the size and the target ids. Its children: a `purpose call {id}` span per call, with the target `id`, `target_kind`, the `contract` id (function and file targets) or `module` path (module targets), the configured `model`, and the `outcome`: `ok`, `refusal` or `error`, with the `error` message. When the SDK returned a result, the span also gets the `served_model`, `stop_reason`, token usage, `total_cost_usd` and `duration_ms`. The Claude Code process of a purpose call does not get the telemetry env above.
- The server's own HTTP, file and DNS calls are not traced.

## 8. CLI and on-disk footprint

**Status:** Partly built. Not built: `init` listing `.md` and `.csv` files to opt in, `manifests/`, and a published `bin`.

- `patchbay [dir] [--port N] [--no-open]` — start the server for `dir` (default `cwd`) on 127.0.0.1 (default port 4870, next free port if taken), print the URL, open the browser, and watch `dir` (§5.1). Runs `init` first if `.topology/graph.json` is missing. API: `GET /api/graph` (all Contract Nodes, edges, drift, stale contracts), `GET /api/raw?id=<contract id>&kind=contract|source` (only files named by a Contract Node), `GET /api/events` (server-sent events), `POST /api/diffs/accept` and `POST /api/diffs/revert` with `{ "ids": [...] }`, `POST /api/summaries` with `{ "target", "action": "confirm" | "override" | "regenerate", "text"? }`, and `POST /api/summaries/enabled` with `{ "enabled": boolean }`, `POST /api/requests` with `{ "title", "text"? }` (start a request and make it active), `POST /api/requests/active` with `{ "id": string | null }`, `POST /api/requests/status` with `{ "id", "status": "open" | "done" }`, and `POST /api/intent/accept` / `POST /api/intent/revert` with `{ "ids": [...] }` (staged Intent Nodes), `POST /api/diffs/link` with `{ "ids": [...], "request": string | null }` (link staged diffs to another request, or to none; the Staged panel's "Link to…" / "Move to…" on each request group), and `POST /api/intent/unaccept` with `{ "ids": [...] }` (409 when every id is refused, with the reasons). Purpose flags: `--no-summaries` and `--summary-model ID` (§3.1.2). With `LOGFIRE_TOKEN` or a `.logfire/` credential, agent turns are traced to Logfire (§7.6). The POST endpoints accept only `application/json` and reject a request whose `Origin` is not the server's own, so another web page cannot accept diffs.
- `patchbay init [dir]` — run the extractor over the repo, create `.topology/`, generate Contract Nodes (authored fields empty, except `effects_declared` and `exports_declared`, seeded from the derived fields, §5.4), list existing `.md`/`.csv` files for the user to opt in as Intent/Data Nodes.
- `patchbay request start <title> [--text T] [--parent ID] | stop | done [id]` (no subcommand: show the active request), `--dir D` for the repo — start, stop or finish a request (§3.2.1). Works without the server running.
- `patchbay intent add <prd|adr|ticket|issue|invariant> <title> [--parent ID] [--section S] [--purpose P] [--text T] [--dir D]` — write a staged Intent Node linked to the active request (§3.2).
- `patchbay mcp [dir]` — serve the Patchbay MCP server (§7.2) over stdio for `dir`. To use it from Claude Code in the target repo, add it to that repo's `.mcp.json` as `{"mcpServers": {"patchbay": {"command": "npx", "args": ["tsx", "<patchbay checkout>/src/cli.ts", "mcp"]}}}` (Patchbay has no published `bin` yet).
- `patchbay test [dir] [-- runner args]` — run the repo's tests (vitest if `package.json` lists it, else jest) with JSON output and write `.topology/.streams/test-results.json` (§6). Exits with the runner's exit code. Works without the server running; a running server picks up the new file through the watcher.

```
<target>/.topology/
  graph.json
  effects.toml            # optional per-repo effect table additions
  contracts/*.contract.toml
  modules/*.module.toml   # module purposes (§3.1.2)
  intent/*.adr.md | *.prd.md
  manifests/*.manifest.toml
  .streams/               # gitignored: reverted diff ids (reverted.json), the active request and diff origins
                          # (active-request.json, diff-origins.json), purpose usage, Discussion transcripts (discussions/), test results,
                          # diffs staged by agents (agent-diffs.json)
```

Patchbay writes nothing inside the target directory except `.topology/`. Outside it, Patchbay writes only the user's settings file, `~/.config/patchbay/settings.json` (`$PATCHBAY_CONFIG_DIR` or `$XDG_CONFIG_HOME/patchbay` when set), which holds the per-repo Purposes switch. The ignore rule for `.streams/` is in `.topology/.gitignore`, so the target's own `.gitignore` is not edited.

Files excluded from Contract Nodes: `node_modules`, `dist`, `build`, `out`, `coverage`, `fixtures`, `__fixtures__`, dot-directories, `*.d.ts`, `*.config.ts`. Test files (`*.test.ts`, `*.spec.ts`, `test-utils.ts`, `test-helpers.ts`, `testing.ts`, anything under `test/`, `tests/`, `__tests__/`, `__mocks__/`, `testing/`, `test-utils/`, `test-helpers/`) are scanned for test IDs but do not become Contract Nodes.

A test ID is linked to a Contract Node's `tests` when the test file (a) imports that file, (b) imports a symbol declared in that file, even through a barrel, or (c) imports a file that the node re-exports from. A file that tests reach only through calls (a helper called by a tested function) has `tests = []`.

## 9. Build order

1. **(Done 2026-11-11)** **Extractor + `patchbay init`** on one TypeScript repo: exports, imports, direct and transitive side effects, test discovery. No LLM. Output: `.topology/contracts/*.contract.toml` and `graph.json`.
2. **(Done 2026-11-11)** **Read-only canvas**: Contract tab, nested directory collapse, spotlight, raw file drawer. Run with `npm run build:ui` once, then `npm run patchbay -- <dir>`. Expanding a folder lays out its contents as a block where the folder card was; cards to the right shift right and cards below it in its column shift down, by the block's extra size. Collapsing reverses that shift exactly. "Tidy layout" re-runs dagre for the folders currently open. Known issues: no search or filter yet; repeated expands leave wide gaps until "Tidy layout".
2b. **(Done 2026-11-11)** **Contract display**: function contracts (§3.1.1) in the extractor; module contracts, frames for expanded modules, and the function contract panel in the canvas. No LLM.
3. **(Done 2026-11-11)** **Watcher + drift**: file changes update derived fields; drift shown as staged diffs with Accept/Revert (§4.4, §5.1, §5.4). Known issues: a new file re-runs the layout for open folders, so cards move; after many height changes the layout has gaps until "Tidy layout"; signature drift does not see changes inside type bodies.
   **(Done 2026-11-12)** **Purposes** as summarized fields (§3.1.2), written through the Agent SDK. Deviates from rev 2 (§11). Known issues: an eval comparing Opus 5.5, Sonnet 5.5 and Haiku 5.5 was run with subagents and judged not representative, so the model choice is not measured.
4. **Intent tab + invariants**: ADR/PRD nodes, `enforced_by`, test results on cards. Done 2026-11-12: Intent Nodes are read and listed, and requests group staged diffs (§3.2.1). Nodes can stand for existing docs (`source`); this repo's `SPEC.md` is `prd-patchbay`. Intent Nodes nest by `parent` and `section`, and new ones are staged (§3.2). `enforced_by` drift (§5.4). `patchbay test` and test results on file cards and invariants (§6). Cross-layer badges between the Contract and Intent tabs (§4.1), on file and folder cards. The Intent tab as a canvas, beside the list (§4.1). Step 4 is done.
5. **Discussions** (Resolve/Clear) and the Patchbay MCP server. MCP server done 2026-11-13 (§7.2): read tools, `stage_diff` for `effects_declared`, `intent` and `invariants`, `add_intent`, requests; `patchbay mcp` over stdio. Discussions done 2026-11-13 (§7.3); the first real Discussion and Resolve ran 2026-11-16 (the collapsing-folder ticket). Step 5 is done.
6. **(Done 2026-11-16)** **Top-down code changes** (§7.5): Commit contract, Build, Commit code. Build from a committed ticket added 2026-11-16.
6b. **(Done 2026-11-17)** **Free mode and locked contracts**: whole-project Discussions that change code (§7.3), with Finish recording the work as a Build so Commit code works; `locked` Contract Nodes that only change contract-first (§3.1, §7.5); touched nodes and "Narrow to these" (§7.3). Built: free mode for whole-project Discussions, without Bash; locked contracts; touched nodes and "Narrow to these". Known issue to handle: on Patchbay's own repo under `tsx watch`, an edit to server code restarts the server and interrupts the Discussion's turn.
6c. **(Done 2026-11-17)** **Commit code for outside work** (§3.2.1 outside edits, §7.5 step 3): the server records the files changed under the active request; `patchbay request done` checks them and records a Build, so Commit code works for edits made in Claude Code. Known issue: on Patchbay's own repo under `tsx watch`, an edit to server code restarts the server, so edits made during the restart are not recorded.
7. **Async Workers, Data tab.**

Steps 1–3 answer the question "do these cards help the user understand a repo?" before any agent work is built.

## 10. Open questions

- **Test repository.** Needs a TypeScript repo of 50–300 files with real side effects (DB, network, fs) and some tests. Proposed: `changesets/changesets` as the primary repo (117 source files, 20 packages, vitest, no external services needed for tests), with `gothinkster/node-express-realworld-example-app` (29 source files, Prisma, jest) as a small smoke-test fixture. Not yet confirmed by the user.
- **Default collapse level** for repos with a flat `src/`.
- **Whether a combined (all layers) view is needed** after using the tabs.
- **Purpose for existing repos**: decided 2026-11-11: a model writes purposes from the code, so a repo without PRDs or tickets still has them (§3.1.2, §11). Open: how an existing repo gets Intent Nodes. `source` covers docs that exist; requests made before Patchbay could be reconstructed from agent transcripts or git history, not yet decided. Revisit the purpose decision after the Intent tab (step 4) is built.
- **State transitions**: specified in §6.1 (path-insensitive extraction of writers, guards, and transitions per state type; static analysis alone may need runtime/test cross-checking for dynamic state updates).

## 11. Deviations from rev 2

Each entry names what rev 2 said, what was built instead, and where the rev 2 text is kept so the decision can be reversed.

| Date | Section | Rev 2 | Built | Rev 2 text | Revisit |
|---|---|---|---|---|---|
| 2026-11-12 | §3.1, §5.4 Effects | One authored list per file, `side_effects_declared`, compared to the file's derived `side_effects`. | `effects_declared`: one list per exported function plus `"(file)"`. Once a file declared an effect, a second function picking it up staged nothing; now it stages a diff on that function. Contracts with the old field are migrated: each function keeps the effects the old list allowed, and the rest are staged. | This row. To go back: replace `effects_declared` with the union of its lists as `side_effects_declared`, and compare it to `derived.side_effects` (`contractDrift` in `src/drift.ts`). | After step 4, if per-function diffs are too many to review. |
| 2026-11-11 | §3.1.2 Purpose | `purpose` is authored and comes from an Intent Node through `purpose_source` (`stated` / `inferred`). Agents do not draft purposes. Empty until step 4. | A model writes every function, file and module purpose as a summarized field. The user confirms, edits or regenerates it. `intent = [...]` holds the Intent Node ids separately. | §3.1.2 "Rev 2 design (not built)", with the steps to go back. | After step 4 (Intent tab). |
