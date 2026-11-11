export type JobState = "queued" | "running" | "done";

export enum Color {
  Red,
  Green,
}

export function add(a: number, b: number): number {
  return a + b;
}

export function shuffle<T>(items: T[]): T[] {
  return [...items].sort(() => Math.random() - 0.5);
}
