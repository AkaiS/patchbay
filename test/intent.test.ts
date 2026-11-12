import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { extract } from "../src/extract/index.ts";
import { activeRequest, parseIntent, readIntent, recordOrigins, setActiveRequest, setRequestStatus, startRequest } from "../src/intent.ts";
import type { GraphPayload } from "../src/server/api.ts";
import { createServer, listen, readGraph } from "../src/server/server.ts";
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
});
