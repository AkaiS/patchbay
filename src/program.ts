import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { findWorkspacePackages, relPath, resolveWorkspaceImport, toPosix, walkRepo } from "./workspace.ts";
import type { WorkspacePackage } from "./workspace.ts";

export interface Project {
  root: string;
  program: ts.Program;
  checker: ts.TypeChecker;
  /** Absolute paths of Contract Node source files. */
  sources: Set<string>;
  /** Absolute paths of test files. */
  tests: Set<string>;
  workspace: Array<WorkspacePackage>;
  rel(abs: string): string;
  /** Resolve an import specifier the same way the program did. */
  resolve(specifier: string, containingFile: string): string | undefined;
}

function extensionOf(file: string): ts.Extension {
  if (file.endsWith(".tsx")) { return ts.Extension.Tsx; }
  if (file.endsWith(".mts")) { return ts.Extension.Mts; }
  if (file.endsWith(".cts")) { return ts.Extension.Cts; }
  return ts.Extension.Ts;
}

function compilerOptionsFor(root: string): ts.CompilerOptions {
  let options: ts.CompilerOptions = {};
  const configPath = path.join(root, "tsconfig.json");
  if (fs.existsSync(configPath)) {
    const parsed = ts.getParsedCommandLineOfConfigFile(configPath, {}, {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: () => {},
    });
    if (parsed) { options = parsed.options; }
  }
  options = {
    ...options,
    noEmit: true,
    skipLibCheck: true,
    allowJs: false,
    allowImportingTsExtensions: true,
    composite: false,
    incremental: false,
    declaration: false,
  };
  if (options.moduleResolution === undefined) {
    options.module = ts.ModuleKind.ESNext;
    options.moduleResolution = ts.ModuleResolutionKind.Bundler;
  }
  return options;
}

export function loadProject(rootDir: string): Project {
  const root = toPosix(path.resolve(rootDir));
  const files = walkRepo(root);
  const workspace = findWorkspacePackages(root);
  const options = compilerOptionsFor(root);
  const host = ts.createCompilerHost(options, true);

  const resolve = (specifier: string, containingFile: string): string | undefined => {
    const ws = resolveWorkspaceImport(specifier, workspace);
    if (ws) { return ws; }
    return ts.resolveModuleName(specifier, containingFile, options, host).resolvedModule
      ?.resolvedFileName;
  };

  host.resolveModuleNames = (names, containingFile) =>
    names.map((name) => {
      const ws = resolveWorkspaceImport(name, workspace);
      if (ws) {
        return { resolvedFileName: ws, extension: extensionOf(ws), isExternalLibraryImport: false };
      }
      return ts.resolveModuleName(name, containingFile, options, host).resolvedModule;
    });

  const program = ts.createProgram({
    rootNames: [...files.sources, ...files.tests, ...files.decls],
    options,
    host,
  });

  return {
    root,
    program,
    checker: program.getTypeChecker(),
    sources: new Set(files.sources),
    tests: new Set(files.tests),
    workspace,
    rel: (abs) => relPath(root, abs),
    resolve,
  };
}
