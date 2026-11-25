import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { extract } from "../src/extract/index.ts";
import { acceptEnforcedBy, activeRequest, actOnIntent, addIntent, nestingParent, parseIntent, unacceptIntent, readIntent, recordOrigins, setActiveRequest, setRequestStatus, startRequest } from "../src/intent.ts";
import type { GraphPayload } from "../src/server/api.ts";
import { actOnDiffs, createServer, listen, readGraph } from "../src/server/server.ts";
import { detectRunner, parseRunnerJson, testResultsFile } from "../src/test-results.ts";
import { crossLinks, sectionStatus } from "../ui/src/intent-tree.ts";
import { writeTopology } from "../src/topology/write.ts";
import { isRelevant, refresh } from "../src/watcher.ts";

const FIXTURE = path.join(import.meta.dirname, "fixtures/basic");

function freshRepo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-intent-"));
  fs.cpSync(FIXTURE, root, { recursive: true });
  writeTopology(extract(root), { seed: true });
  return root;
}

const ADR = `---
id: adr-0003-invoice-is-pure
kind: adr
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
`;

const editPure = (root: string, from: string, to: string) => {
  const file = path.join(root, "src/pure.ts");
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(from, to));
  refresh(root);
};

describe("Intent Nodes", () => {
  it("parses the SPEC §3.2 ADR example", () => {
    const n = parseIntent("adr-0003-invoice-is-pure.adr.md", ADR);
    expect(n).toMatchObject({
      id: "adr-0003-invoice-is-pure",
      kind: "adr",
      title: "Invoice building is pure",
      rejected: ["Fetch tax rates inside buildInvoice."],
      invariants: [{ id: "inv-invoice-total-nonneg", enforced_by: ["test/billing/invoice.test.ts > buildInvoice > rejects negative totals"] }],
      body: "Free-form notes.",
    });
    expect(n.status).toBeUndefined();
  });

  it("takes id and kind from the file name when the frontmatter leaves them out, and reports unreadable files", () => {
    const root = freshRepo();
    const dir = path.join(root, ".topology/intent");
    fs.writeFileSync(path.join(dir, "prd-0001-checkout.prd.md"), "---\ntitle: Checkout\n---\nBody\n");
    fs.writeFileSync(path.join(dir, "notes.md"), "no frontmatter");
    const { nodes, errors } = readIntent(root);
    expect(nodes.map((n) => [n.id, n.kind, n.title])).toEqual([["prd-0001-checkout", "prd", "Checkout"]]);
    expect(errors.map((e) => e.file)).toEqual([".topology/intent/notes.md"]);
  });

  it("reads the body of a node with `source` from that doc, and rejects a missing or outside one", () => {
    const root = freshRepo();
    const dir = path.join(root, ".topology/intent");
    fs.writeFileSync(path.join(root, "SPEC.md"), "# Spec\n\n## 1. Purpose\nWhy.\n");
    fs.writeFileSync(path.join(dir, "prd-x.prd.md"), "---\ntitle: Spec\nsource: SPEC.md\n---\n");
    fs.writeFileSync(path.join(dir, "prd-gone.prd.md"), "---\nsource: GONE.md\n---\n");
    fs.writeFileSync(path.join(dir, "prd-out.prd.md"), "---\nsource: ../x.md\n---\n");
    const { nodes, errors } = readIntent(root);
    expect(nodes).toMatchObject([{ id: "prd-x", source: "SPEC.md", body: "# Spec\n\n## 1. Purpose\nWhy." }]);
    expect(errors.map((e) => e.message)).toEqual(['source "GONE.md" does not exist', 'source "../x.md" is outside the repo']);
  });
});

describe("requests", () => {
  it("start writes an open request with the user's words and makes it active; done stops it", () => {
    const root = freshRepo();
    const id = startRequest(root, "Make add async", "Make add return a promise.", new Date("2026-11-12T10:00:00Z"));
    expect(id).toBe("req-20261112-make-add-async");
    expect(activeRequest(root)).toBe(id);
    expect(readIntent(root).nodes[0]).toMatchObject({ id, kind: "request", status: "open", body: "Make add return a promise." });
    expect(startRequest(root, "Make add async", "", new Date("2026-11-12T11:00:00Z"))).toBe(`${id}-2`);

    expect(setRequestStatus(root, id, "done")).toBe(true);
    expect(readIntent(root).nodes.find((n) => n.id === id)?.status).toBe("done");
    expect(activeRequest(root)).toBe(`${id}-2`);
    expect(setRequestStatus(root, `${id}-2`, "done")).toBe(true);
    expect(activeRequest(root)).toBeNull();
    expect(setActiveRequest(root, "req-nope")).toBe(false);
  });

  it("links a diff to the request active when it is first seen, and never moves it", () => {
    const root = freshRepo();
    editPure(root, "return a + b;", "return a + b + Math.random();");
    // Seen with no active request: stays unlinked after a request starts.
    expect(readGraph(root).drift.staged.map((d) => d.request)).toEqual([null]);
    const id = startRequest(root, "Async add");
    editPure(root, "export function add(a: number, b: number): number {", "export async function add(a: number, b: number): Promise<number> {");
    const staged = readGraph(root).drift.staged;
    expect(staged.find((d) => d.value === "random")?.request).toBeNull();
    const fromRequest = staged.filter((d) => d.field === "exports_declared").map((d) => d.request);
    expect(fromRequest).toEqual([id, id]);

    // Stopping the request does not unlink diffs already seen.
    setActiveRequest(root, null);
    expect(readGraph(root).drift.staged.filter((d) => d.request === id)).toHaveLength(2);
  });

  it("forgets a diff once it is gone, so a recurrence is linked to the request active then", () => {
    const root = freshRepo();
    const first = startRequest(root, "One");
    expect(recordOrigins(root, ["a"]).get("a")).toBe(first);
    expect(recordOrigins(root, []).size).toBe(0);
    const second = startRequest(root, "Two");
    expect(recordOrigins(root, ["a"]).get("a")).toBe(second);
  });

  it("refreshes the canvas when an Intent Node or the active request changes", () => {
    expect(isRelevant(".topology/intent/req-x.request.md")).toBe(true);
    expect(isRelevant(".topology/.streams/active-request.json")).toBe(true);
    expect(isRelevant(".topology/.streams/diff-origins.json")).toBe(false);
    expect(isRelevant("SPEC.md")).toBe(true);
    expect(isRelevant("node_modules/x/README.md")).toBe(false);
  });
});

describe("nesting and staged Intent Nodes", () => {
  const prd = (root: string) => fs.writeFileSync(path.join(root, ".topology/intent/prd-x.prd.md"), "---\ntitle: Spec\n---\n");

  it("writes a proposed node as staged, linked to the active request, under a parent and section", () => {
    const root = freshRepo();
    prd(root);
    const req = startRequest(root, "Break the spec into tickets");
    const id = addIntent(root, { kind: "ticket", title: "Layer tabs", parent: "prd-x", section: "4.1", purpose: "Tabs for reading." });
    expect(id).toBe("ticket-layer-tabs");
    expect(readIntent(root).nodes.find((n) => n.id === id)).toMatchObject({ parent: "prd-x", section: "4.1", staged: true, request: req });
    expect(() => addIntent(root, { kind: "ticket", title: "Orphan", parent: "prd-nope" })).toThrow('unknown parent "prd-nope"');
  });

  it("accepting a node also accepts its staged parents; reverting deletes it and the staged nodes under it", () => {
    const root = freshRepo();
    prd(root);
    const t = addIntent(root, { kind: "ticket", title: "T", parent: "prd-x" });
    const inv = addIntent(root, { kind: "invariant", title: "I", parent: t });
    const other = addIntent(root, { kind: "ticket", title: "U", parent: "prd-x" });
    const sub = addIntent(root, { kind: "ticket", title: "V", parent: other });

    expect(actOnIntent(root, "accept", [inv])).toEqual([inv, t].sort());
    const staged = () => readIntent(root).nodes.filter((n) => n.staged).map((n) => n.id).sort();
    expect(staged()).toEqual([other, sub].sort());
    expect(actOnIntent(root, "revert", [other])).toEqual([other, sub].sort());
    expect(readIntent(root).nodes.map((n) => n.id).sort()).toEqual(["prd-x", inv, t].sort());
    // Nodes that are not staged are never reverted.
    expect(actOnIntent(root, "revert", ["prd-x", t])).toEqual([]);
    expect(fs.existsSync(path.join(root, ".topology/intent/prd-x.prd.md"))).toBe(true);
  });

  it("reports a missing or cyclic parent and nests the node at the top level", () => {
    const root = freshRepo();
    const dir = path.join(root, ".topology/intent");
    fs.writeFileSync(path.join(dir, "ticket-a.ticket.md"), "---\nparent: ticket-b\n---\n");
    fs.writeFileSync(path.join(dir, "ticket-b.ticket.md"), "---\nparent: ticket-a\n---\n");
    fs.writeFileSync(path.join(dir, "ticket-c.ticket.md"), "---\nparent: prd-gone\n---\n");
    const { nodes, errors } = readIntent(root);
    expect(errors.map((e) => e.message)).toEqual([
      'parent "ticket-b" leads back to ticket-a; shown at the top level',
      'parent "ticket-a" leads back to ticket-b; shown at the top level',
      'parent "prd-gone" does not exist; shown at the top level',
    ]);
    expect(nodes.map((n) => nestingParent(nodes, n))).toEqual([undefined, undefined, undefined]);
  });

  it("undoes accepting a proposed node until something is built on it", () => {
    const root = freshRepo();
    prd(root);
    const t = addIntent(root, { kind: "ticket", title: "T", parent: "prd-x" });
    const u = addIntent(root, { kind: "ticket", title: "U", parent: "prd-x" });
    actOnIntent(root, "accept", [t, u]);
    startRequest(root, "Work on U", "", new Date(), u);
    const linked = new Set<string>();

    expect(unacceptIntent(root, [t, u, "prd-x"], linked)).toEqual({
      unaccepted: [t],
      refused: [
        { id: u, reason: expect.stringMatching(/^built on by req-/) },
        { id: "prd-x", reason: "never staged: written by hand, not accepted in Patchbay" },
      ],
    });
    expect(readIntent(root).nodes.find((n) => n.id === t)).toMatchObject({ staged: true, accepted: undefined });
    actOnIntent(root, "accept", [t]);
    expect(unacceptIntent(root, [t], new Set([t])).refused).toEqual([{ id: t, reason: "listed in a Contract Node's intent" }]);
  });

  it("starts a request under a ticket", () => {
    const root = freshRepo();
    prd(root);
    const id = startRequest(root, "Do it", "", new Date("2026-11-12T10:00:00Z"), "prd-x");
    expect(readIntent(root).nodes.find((n) => n.id === id)?.parent).toBe("prd-x");
  });
});

describe("request endpoints", () => {
  let root: string;
  let base: string;
  let server: ReturnType<typeof createServer>;

  beforeAll(async () => {
    root = freshRepo();
    const uiDir = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-ui-"));
    fs.writeFileSync(path.join(uiDir, "index.html"), "<html>ui</html>");
    server = createServer({ root, uiDir, port: 0 });
    base = `http://127.0.0.1:${await listen(server, 5020)}`;
  });
  afterAll(() => {
    server.close();
  });

  const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${base}${url}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

  it("starts, stops and finishes a request; /api/graph reports it", async () => {
    expect((await post("/api/requests", { title: "x" }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post("/api/requests", { title: " " })).status).toBe(400);
    const { id } = (await (await post("/api/requests", { title: "Group staged diffs", text: "By request." })).json()) as { id: string };
    let g = (await (await fetch(`${base}/api/graph`)).json()) as GraphPayload;
    expect(g.activeRequest).toBe(id);
    expect(g.intent.map((n) => n.title)).toEqual(["Group staged diffs"]);

    expect((await post("/api/requests/active", { id: null })).status).toBe(200);
    expect((await post("/api/requests/active", { id: "req-nope" })).status).toBe(404);
    expect((await post("/api/requests/status", { id, status: "done" })).status).toBe(200);
    g = (await (await fetch(`${base}/api/graph`)).json()) as GraphPayload;
    expect(g.activeRequest).toBeNull();
    expect(g.intent[0].status).toBe("done");
  });

  it("accepts and reverts staged Intent Nodes", async () => {
    const a = addIntent(root, { kind: "ticket", title: "Keep" });
    const b = addIntent(root, { kind: "ticket", title: "Drop" });
    expect((await post("/api/intent/accept", { ids: "x" })).status).toBe(400);
    expect(await (await post("/api/intent/accept", { ids: [a] })).json()).toEqual({ accepted: [a] });
    expect(await (await post("/api/intent/revert", { ids: [b, a] })).json()).toEqual({ reverted: [b] });
    const g = (await (await fetch(`${base}/api/graph`)).json()) as GraphPayload;
    expect(g.intent.filter((n) => n.kind === "ticket").map((n) => [n.id, n.staged])).toEqual([[a, undefined]]);
  });
});

describe("enforced_by drift", () => {
  const INV = `---
rule: A saved value reads back unchanged.
enforced_by:
  - "src/store.test.ts > store > load > reads it back"
  - "src/store.test.ts > store > load > reads it back again"
---
`;

  it("stages a listed test the extractor no longer finds, with same-file candidates; accept removes it", () => {
    const root = freshRepo();
    fs.writeFileSync(path.join(root, ".topology/intent/inv-store-roundtrip.invariant.md"), INV);
    const node = readIntent(root).nodes.find((n) => n.id === "inv-store-roundtrip")!;
    expect(node.invariants).toEqual([
      { id: "inv-store-roundtrip", rule: "A saved value reads back unchanged.", enforced_by: [
        "src/store.test.ts > store > load > reads it back",
        "src/store.test.ts > store > load > reads it back again",
      ] },
    ]);
    const drift = readGraph(root).drift.staged.filter((d) => d.field === "enforced_by");
    expect(drift).toHaveLength(1);
    expect(drift[0]).toMatchObject({
      node: "inv-store-roundtrip",
      unit: "inv-store-roundtrip",
      op: "remove",
      value: "src/store.test.ts > store > load > reads it back again",
      breaks: true,
      candidates: ["src/store.test.ts > store > load > handles missing files", "src/store.test.ts > store > saves a value"],
    });
    expect(acceptEnforcedBy(root, drift)).toEqual(["inv-store-roundtrip"]);
    expect(readIntent(root).nodes.find((n) => n.id === "inv-store-roundtrip")!.invariants[0].enforced_by).toEqual([
      "src/store.test.ts > store > load > reads it back",
    ]);
    expect(readGraph(root).drift.staged.filter((d) => d.field === "enforced_by")).toEqual([]);
  });

  it("edits an ADR's invariants list", () => {
    const root = freshRepo();
    fs.writeFileSync(path.join(root, ".topology/intent/adr-0003-invoice-is-pure.adr.md"), ADR);
    const [d] = readGraph(root).drift.staged.filter((x) => x.field === "enforced_by");
    expect(d).toMatchObject({ node: "adr-0003-invoice-is-pure", unit: "inv-invoice-total-nonneg" });
    acceptEnforcedBy(root, [d]);
    const text = fs.readFileSync(path.join(root, ".topology/intent/adr-0003-invoice-is-pure.adr.md"), "utf8");
    expect(text).toContain("enforced_by: []");
    expect(text).toContain("Free-form notes.");
  });
});

describe("patchbay test results", () => {
  it("keys vitest/jest JSON results by the extractor's test id; a file that failed to load keeps its error", () => {
    const root = "/repo";
    const r = parseRunnerJson(
      root,
      {
        testResults: [
          {
            name: "/repo/src/store.test.ts",
            assertionResults: [
              { ancestorTitles: ["store"], title: "saves a value", status: "passed", duration: 3.4 },
              { ancestorTitles: ["store", "load"], title: "reads it back", status: "failed", failureMessages: ["AssertionError: expected 1 to be 2"] },
              { ancestorTitles: ["store", "load"], title: "handles missing files", status: "pending" },
            ],
          },
          { name: "/repo/src/broken.test.ts", message: "SyntaxError: Unexpected token", assertionResults: [] },
        ],
      },
      "vitest",
      "2026-11-13T00:00:00.000Z",
    );
    expect(r.results).toEqual({
      "src/store.test.ts > store > saves a value": { status: "passed", ms: 3 },
      "src/store.test.ts > store > load > reads it back": { status: "failed", message: "AssertionError: expected 1 to be 2" },
      "src/store.test.ts > store > load > handles missing files": { status: "skipped" },
    });
    expect(r.failedFiles).toEqual({ "src/broken.test.ts": "SyntaxError: Unexpected token" });
  });

  it("detects the runner from package.json and refreshes the canvas when results are written", () => {
    const root = freshRepo();
    fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ devDependencies: { jest: "29.7.0" } }));
    expect(detectRunner(root)).toBe("jest");
    fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ devDependencies: { jest: "29.7.0", vitest: "3.2.4" } }));
    expect(detectRunner(root)).toBe("vitest");
    fs.writeFileSync(path.join(root, "package.json"), "{}");
    expect(detectRunner(root)).toBeNull();
    expect(isRelevant(".topology/.streams/test-results.json")).toBe(true);
    expect(readGraph(root).testResults).toBeNull();
    fs.mkdirSync(path.dirname(testResultsFile(root)), { recursive: true });
    fs.writeFileSync(testResultsFile(root), JSON.stringify({ ranAt: "2026-11-13T00:00:00.000Z", runner: "vitest", results: {}, failedFiles: {} }));
    expect(readGraph(root).testResults?.runner).toBe("vitest");
  });
});

describe("cross-layer links", () => {
  it("links a contract to Intent Nodes through intent, invariants and staged diffs' requests", () => {
    const node = (id: string, kind: string, invariants: Array<{ id: string; rule: string; enforced_by: Array<string> }> = []) =>
      ({ id, kind, title: id, file: "", invariants, rejected: [], body: "" }) as unknown as Parameters<typeof crossLinks>[1][number];
    const nodes = [
      node("adr-1", "adr", [{ id: "inv-a", rule: "", enforced_by: [] }]),
      node("ticket-1", "ticket"),
      node("req-1", "request"),
    ];
    const contracts = [
      { id: "src-a", intent: ["ticket-1", "missing"], invariants: ["inv-a"] },
      { id: "src-b", intent: [], invariants: [] },
    ];
    const diff = { id: "d1", node: "src-b", field: "exports_declared", op: "add", value: "x", source: "extractor", breaks: false, request: "req-1" } as const;
    const { toIntent, toContract } = crossLinks(contracts, nodes, [diff, { ...diff, id: "d2" }]);
    expect(toIntent.get("src-a")!.map((l) => [l.node.id, l.via])).toEqual([
      ["ticket-1", "intent"],
      ["adr-1", "invariant"],
    ]);
    expect(toIntent.get("src-b")!.map((l) => [l.node.id, l.via])).toEqual([["req-1", "request"]]);
    expect([...toContract.get("adr-1")!]).toEqual(["src-a"]);
    expect([...toContract.get("req-1")!]).toEqual(["src-b"]);
  });
});

describe("accepted diffs on their request", () => {
  it("records an accepted diff on its request, where a ticket above it still lists it", () => {
    const root = freshRepo();
    addIntent(root, { kind: "ticket", title: "Async add" });
    actOnIntent(root, "accept", ["ticket-async-add"]);
    const id = startRequest(root, "Async add", undefined, new Date("2026-11-13T10:00:00Z"), "ticket-async-add");
    editPure(root, "export function add(a: number, b: number): number {", "export async function add(a: number, b: number): Promise<number> {");
    const staged = readGraph(root).drift.staged.filter((d) => d.request === id);
    expect(staged).toHaveLength(2);
    actOnDiffs(root, "accept", [staged[0].id]);
    const g = readGraph(root);
    const req = g.intent.find((n) => n.id === id)!;
    expect(req.acceptedDiffs).toEqual([
      { node: staged[0].node, field: "exports_declared", op: staged[0].op, value: staged[0].value, at: expect.any(String), source: "extractor" },
    ]);
    expect(g.drift.staged.filter((d) => d.request === id).map((d) => d.id)).toEqual([staged[1].id]);
    // Reverting records nothing.
    actOnDiffs(root, "revert", [staged[1].id]);
    expect(readGraph(root).intent.find((n) => n.id === id)!.acceptedDiffs).toHaveLength(1);
  });
});

describe("sectionStatus (SPEC §3.2 Status lines)", () => {
  it("reads the status line that starts a section", () => {
    expect(sectionStatus("**Status:** Built.\n\nText.")).toEqual({ status: "built", note: "" });
    expect(sectionStatus("\n**Status:** Partly built. Not built: `locked`.\nMore")).toEqual({ status: "partly", note: "Not built: `locked`." });
    expect(sectionStatus("**Status:** Not built.")).toEqual({ status: "not-built", note: "" });
  });
  it("ignores a status line that is not first, and sections without one", () => {
    expect(sectionStatus("Text.\n\n**Status:** Built.")).toBeNull();
    expect(sectionStatus("")).toBeNull();
  });
  it("finds a status on every section SPEC.md marks", () => {
    const spec = fs.readFileSync(path.join(import.meta.dirname, "../SPEC.md"), "utf8");
    const lines = spec.split("\n").filter((l) => l.startsWith("**Status:**"));
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) { expect(sectionStatus(l), l).not.toBeNull(); }
  });
});
