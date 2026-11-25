import fs from "node:fs";
import path from "node:path";
import { TOPOLOGY_DIR } from "./write.ts";

/**
 * `.topology/.streams/` holds state that is not committed (SPEC §10 layout):
 * reverted diff ids live in `reverted.json`.
 */
function revertedPath(root: string): string {
  return path.join(root, TOPOLOGY_DIR, ".streams", "reverted.json");
}

export function readReverted(root: string): Set<string> {
  const file = revertedPath(root);
  if (!fs.existsSync(file)) { return new Set(); }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { reverted?: unknown };
    return new Set(Array.isArray(parsed.reverted) ? parsed.reverted.filter((x) => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

export function writeReverted(root: string, ids: Set<string>): void {
  const file = revertedPath(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ reverted: [...ids].sort() }, null, 2) + "\n");
}
