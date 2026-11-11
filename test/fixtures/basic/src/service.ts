import { load, save } from "./store.ts";

export async function persist(value: string): Promise<void> {
  await save("/tmp/value", value);
}

export function loadAll(paths: string[]): Promise<string[]> {
  return Promise.all(paths.map(load));
}

export const stamp = (): number => Date.now();

export class Archiver {
  async archive(v: string): Promise<void> {
    await this.write(v);
  }
  private async write(v: string): Promise<void> {
    await save("/tmp/archive", v);
  }
}
