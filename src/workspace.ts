import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";

/** Directory names never walked when collecting source files. */
const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  "out",
  "coverage",
  "__fixtures__",
  "fixtures",
]);

const TS_FILE = /\.(c|m)?tsx?$/;
const DECL_FILE = /\.d\.(c|m)?ts$/;
const CONFIG_FILE = /\.config\.(c|m)?ts$/;
const TEST_FILE = /\.(test|spec)\.(c|m)?tsx?$/;
const TEST_DIRS = new Set([
  "__tests__",
  "__mocks__",
  "test",
  "tests",
  "testing",
  "test-utils",
  "test-helpers",
  "testutils",
]);
/** Helper files that only tests import: `test-utils.ts`, `testUtils.ts`, `test-helpers.ts`, `testing.ts`. */
const TEST_HELPER_FILE = /^(test[-_]?utils?|test[-_]?helpers?|testing)\.(c|m)?tsx?$/i;

export interface RepoFiles {
  /** Absolute paths of files that become Contract Nodes. */
  sources: Array<string>;
  /** Absolute paths of test files and test helpers. */
  tests: Array<string>;
  /** Absolute paths of project `.d.ts` files (ambient declarations). */
  decls: Array<string>;
}

export function toPosix(p: string): string {
  return p.split(path.sep).join("/");
}

export function relPath(root: string, abs: string): string {
  return toPosix(path.relative(root, abs));
}

export function isTestPath(rel: string): boolean {
  if (TEST_FILE.test(rel)) { return true; }
  const parts = rel.split("/");
  if (TEST_HELPER_FILE.test(parts.at(-1) ?? "")) { return true; }
  return parts.slice(0, -1).some((d) => TEST_DIRS.has(d));
}

export function walkRepo(root: string): RepoFiles {
  const files: RepoFiles = { sources: [], tests: [], decls: [] };
  const visit = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) { continue; }
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) { visit(abs); }
        continue;
      }
      if (!entry.isFile() || !TS_FILE.test(entry.name)) { continue; }
      const rel = relPath(root, abs);
      if (DECL_FILE.test(entry.name)) { files.decls.push(toPosix(abs)); }
      else if (isTestPath(rel)) { files.tests.push(toPosix(abs)); }
      else if (CONFIG_FILE.test(entry.name)) { continue; }
      else { files.sources.push(toPosix(abs)); }
    }
  };
  visit(root);
  for (const list of [files.sources, files.tests, files.decls]) { list.sort(); }
  return files;
}

export interface WorkspacePackage {
  name: string;
  dir: string;
  manifest: Record<string, unknown>;
}

function readJson(file: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

function workspaceGlobs(root: string): Array<string> {
  const pnpm = path.join(root, "pnpm-workspace.yaml");
  if (fs.existsSync(pnpm)) {
    const doc = parseYaml(fs.readFileSync(pnpm, "utf8")) as { packages?: Array<string> } | null;
    return doc?.packages ?? [];
  }
  const manifest = readJson(path.join(root, "package.json"));
  const ws = manifest?.workspaces;
  if (Array.isArray(ws)) { return ws as Array<string>; }
  if (ws && typeof ws === "object" && "packages" in ws && Array.isArray(ws.packages)) {
    return ws.packages.filter((p): p is string => typeof p === "string");
  }
  return [];
}

const listDirs = (dir: string) =>
  fs.existsSync(dir)
    ? fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules")
        .map((e) => path.join(dir, e.name))
    : [];

function expandGlob(root: string, glob: string): Array<string> {
  const clean = glob.replace(/\/+$/, "");
  if (clean.endsWith("/**")) {
    const out: Array<string> = [];
    const visit = (dir: string) => {
      for (const d of listDirs(dir)) {
        out.push(d);
        visit(d);
      }
    };
    visit(path.join(root, clean.slice(0, -3)));
    return out;
  }
  if (clean.endsWith("/*")) { return listDirs(path.join(root, clean.slice(0, -2))); }
  return [path.join(root, clean)];
}

export function findWorkspacePackages(root: string): Array<WorkspacePackage> {
  const packages: Array<WorkspacePackage> = [];
  for (const glob of workspaceGlobs(root)) {
    if (glob.startsWith("!")) { continue; }
    for (const dir of expandGlob(root, glob)) {
      const manifest = readJson(path.join(dir, "package.json"));
      if (manifest && typeof manifest.name === "string") {
        packages.push({ name: manifest.name, dir: toPosix(dir), manifest });
      }
    }
  }
  return packages;
}

/** First string target in a package.json `exports` condition object. */
function pickExportTarget(target: unknown): string | undefined {
  if (typeof target === "string") { return target; }
  if (!target || typeof target !== "object") { return undefined; }
  const obj: Record<string, unknown> = Object.fromEntries(Object.entries(target));
  for (const key of ["source", "import", "default", "require", "types"]) {
    const t = pickExportTarget(obj[key]);
    if (t) { return t; }
  }
  for (const value of Object.values(obj)) {
    const t = pickExportTarget(value);
    if (t) { return t; }
  }
  return undefined;
}

const SOURCE_EXTS = [".ts", ".tsx", ".mts", ".cts", "/index.ts", "/index.tsx"];

function firstExisting(dir: string, stems: Array<string>): string | undefined {
  for (const stem of stems) {
    for (const ext of SOURCE_EXTS) {
      const candidate = path.join(dir, stem + ext);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) { return toPosix(candidate); }
    }
  }
  return undefined;
}

/**
 * Resolve an import of a workspace package name to that package's source file,
 * so analysis crosses package boundaries instead of stopping at built `dist/` output.
 */
export function resolveWorkspaceImport(
  specifier: string,
  packages: Array<WorkspacePackage>,
): string | undefined {
  const pkg = packages.find((p) => specifier === p.name || specifier.startsWith(p.name + "/"));
  if (!pkg) { return undefined; }
  const sub = specifier === pkg.name ? "" : specifier.slice(pkg.name.length + 1);
  const exportKey = sub ? `./${sub}` : ".";

  const stems: Array<string> = [];
  const exportsField = pkg.manifest.exports;
  let target: string | undefined;
  if (typeof exportsField === "string" && !sub) { target = exportsField; }
  else if (exportsField && typeof exportsField === "object") {
    const map: Record<string, unknown> = Object.fromEntries(Object.entries(exportsField));
    target = pickExportTarget(exportKey in map ? map[exportKey] : sub ? undefined : map);
  }
  if (!target && !sub) {
    for (const key of ["source", "module", "main", "types"]) {
      const v = pkg.manifest[key];
      if (typeof v === "string") {
        target = v;
        break;
      }
    }
  }
  if (target) {
    const stripped = target.replace(/^\.\//, "").replace(/(\.d)?\.(c|m)?(j|t)sx?$/, "");
    stems.push(stripped, stripped.replace(/^(dist|build|lib|out|esm|cjs)\//, "src/"));
  }
  if (sub) { stems.push(`src/${sub}`, sub); }
  else { stems.push("src/index", "index"); }
  return firstExisting(pkg.dir, stems);
}
