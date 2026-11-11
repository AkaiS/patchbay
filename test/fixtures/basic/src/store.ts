import { readFile, writeFile as wf } from "node:fs/promises";

export async function save(path: string, data: string): Promise<void> {
  await wf(path, data);
}

export async function load(path: string): Promise<string> {
  return readFile(path, "utf8");
}
