const base = process.env.BASE_URL ?? "http://localhost";

export async function ping(path: string): Promise<number> {
  const res = await fetch(base + path);
  return res.status;
}
