import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { parse as parseToml } from "smol-toml";
import { TOPOLOGY_DIR } from "../topology/write.ts";
import type { ContractDoc, GraphEdge, GraphPayload, RawPayload } from "./api.ts";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
};

export function readGraph(root: string): GraphPayload {
  const dir = path.join(root, TOPOLOGY_DIR);
  const contractsDir = path.join(dir, "contracts");
  const contracts: ContractDoc[] = [];
  for (const name of fs.readdirSync(contractsDir).sort()) {
    if (!name.endsWith(".contract.toml")) continue;
    const doc = parseToml(fs.readFileSync(path.join(contractsDir, name), "utf8")) as unknown as ContractDoc;
    contracts.push({ ...doc, contract_file: `${TOPOLOGY_DIR}/contracts/${name}` });
  }
  const graph = JSON.parse(fs.readFileSync(path.join(dir, "graph.json"), "utf8")) as { edges: GraphEdge[] };
  return { root, name: path.basename(root), contracts, edges: graph.edges };
}

export interface ServerOptions {
  root: string;
  /** Directory holding the built UI (`index.html` + assets). */
  uiDir: string;
  port: number;
  host?: string;
}

/**
 * Read-only HTTP server for one target directory.
 * `/api/raw` serves only files named by a Contract Node (its contract file or its source),
 * so the server never reads arbitrary paths.
 */
export function createServer(opts: ServerOptions): http.Server {
  const root = path.resolve(opts.root);
  const uiDir = path.resolve(opts.uiDir);

  const send = (res: http.ServerResponse, status: number, body: string | Buffer, type: string) => {
    res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
    res.end(body);
  };
  const json = (res: http.ServerResponse, status: number, value: unknown) =>
    send(res, status, JSON.stringify(value), MIME[".json"]);

  return http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      if (url.pathname === "/api/graph") return json(res, 200, readGraph(root));

      if (url.pathname === "/api/raw") {
        const id = url.searchParams.get("id");
        const kind = url.searchParams.get("kind");
        const contract = readGraph(root).contracts.find((c) => c.id === id);
        if (!contract || (kind !== "contract" && kind !== "source")) {
          return json(res, 404, { error: "unknown contract id or kind" });
        }
        const rel = kind === "contract" ? contract.contract_file : contract.source;
        const abs = path.resolve(root, rel);
        if (!abs.startsWith(root + path.sep)) return json(res, 403, { error: "path outside root" });
        const payload: RawPayload = { path: rel, text: fs.readFileSync(abs, "utf8") };
        return json(res, 200, payload);
      }

      if (url.pathname.startsWith("/api/")) return json(res, 404, { error: "not found" });

      // Static UI. Unknown paths fall back to index.html.
      const requested = path.resolve(uiDir, "." + decodeURIComponent(url.pathname));
      const file =
        requested.startsWith(uiDir + path.sep) && fs.existsSync(requested) && fs.statSync(requested).isFile()
          ? requested
          : path.join(uiDir, "index.html");
      if (!fs.existsSync(file)) {
        return send(res, 500, "UI is not built. Run `npm run build:ui` in the patchbay repo.", "text/plain");
      }
      send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] ?? "application/octet-stream");
    } catch (err) {
      json(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  });
}

/** Listen on `port`, or the next free port up to `port + 20`. Resolves to the bound port. */
export function listen(server: http.Server, port: number, host = "127.0.0.1"): Promise<number> {
  return new Promise((resolve, reject) => {
    const attempt = (p: number) => {
      server.once("error", (err: NodeJS.ErrnoException) => {
        if (err.code === "EADDRINUSE" && p < port + 20) attempt(p + 1);
        else reject(err);
      });
      server.listen(p, host, () => resolve(p));
    };
    attempt(port);
  });
}
