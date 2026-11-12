import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Per-user Patchbay settings, kept outside the repo so one person's choice does not
 * reach anyone else who opens it: `$PATCHBAY_CONFIG_DIR/settings.json`, else
 * `$XDG_CONFIG_HOME/patchbay/settings.json`, else `~/.config/patchbay/settings.json`.
 */
interface Settings {
  /** By absolute repo path. */
  repos?: Record<string, { summaries?: boolean }>;
}

export function settingsFile(env: NodeJS.ProcessEnv = process.env): string {
  const dir = env.PATCHBAY_CONFIG_DIR ?? path.join(env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config"), "patchbay");
  return path.join(dir, "settings.json");
}

function read(file: string): Settings {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as Settings;
  } catch {
    return {};
  }
}

/** Whether purpose generation is on for `root`. On unless the user turned it off. */
export function summariesEnabled(root: string, file = settingsFile()): boolean {
  return read(file).repos?.[path.resolve(root)]?.summaries ?? true;
}

export function setSummariesEnabled(root: string, enabled: boolean, file = settingsFile()): void {
  const settings = read(file);
  const key = path.resolve(root);
  settings.repos = { ...settings.repos, [key]: { ...settings.repos?.[key], summaries: enabled } };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + "\n");
}
