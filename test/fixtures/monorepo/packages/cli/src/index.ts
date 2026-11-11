import { head } from "@m/git";

export async function version(): Promise<string> {
  return head();
}
