class Loader {
  constructor(private fn: (k: string) => Promise<number>) {}
  load(k: string): Promise<number> {
    return this.fn(k);
  }
}

async function batch(k: string): Promise<number> {
  const res = await fetch(k);
  return res.status;
}

const loader = new Loader(batch);

export function loadOne(k: string): Promise<number> {
  return loader.load(k);
}
