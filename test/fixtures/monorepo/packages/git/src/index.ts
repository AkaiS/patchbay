import { x } from "tinyexec";

export async function head(): Promise<string> {
  const result = await x("git", ["rev-parse", "HEAD"]);
  return result.stdout.trim();
}
