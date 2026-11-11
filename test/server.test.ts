import fs from "node:fs";
import type http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { extract } from "../src/extract/index.ts";
import type { GraphPayload, RawPayload } from "../src/server/api.ts";
import { createServer, listen } from "../src/server/server.ts";
import { writeTopology } from "../src/topology/write.ts";

let server: http.Server;
let base: string;

beforeAll(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-srv-"));
  fs.cpSync(path.join(import.meta.dirname, "fixtures/basic"), root, { recursive: true });
  writeTopology(extract(root));
  const uiDir = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-ui-"));
  fs.writeFileSync(path.join(uiDir, "index.html"), "<html>ui</html>");
  server = createServer({ root, uiDir, port: 0 });
  const port = await listen(server, 4970);
  base = `http://127.0.0.1:${port}`;
});
afterAll(() => server.close());

describe("server", () => {
  it("serves every contract and edge from .topology/", async () => {
    const g = (await (await fetch(`${base}/api/graph`)).json()) as GraphPayload;
    expect(g.contracts).toHaveLength(10);
    expect(g.contracts.find((c) => c.id === "src-store")?.derived.side_effects).toEqual(["fs_read", "fs_write"]);
    expect(g.edges.length).toBeGreaterThan(0);
  });

  it("serves a contract's TOML and its source file", async () => {
    const contract = (await (await fetch(`${base}/api/raw?id=src-store&kind=contract`)).json()) as RawPayload;
    expect(contract.path).toBe(".topology/contracts/src-store.contract.toml");
    expect(contract.text).toContain('source = "src/store.ts"');
    const source = (await (await fetch(`${base}/api/raw?id=src-store&kind=source`)).json()) as RawPayload;
    expect(source.text).toContain("export async function save");
  });

  it("refuses unknown contract ids instead of reading arbitrary paths", async () => {
    const res = await fetch(`${base}/api/raw?id=../../etc/passwd&kind=source`);
    expect(res.status).toBe(404);
  });

  it("falls back to index.html for paths outside the UI directory", async () => {
    const res = await fetch(`${base}/..%2f..%2fetc/passwd`);
    expect(await res.text()).toBe("<html>ui</html>");
  });
});
