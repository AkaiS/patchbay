import type { Effect } from "../../src/types.ts";

const LABEL: Record<Effect, string> = {
  db_read: "db read",
  db_write: "db write",
  net_out: "net out",
  fs_read: "fs read",
  fs_write: "fs write",
  env_read: "env",
  process_spawn: "spawn",
  clock: "clock",
  random: "random",
};

const GROUP: Record<Effect, string> = {
  db_read: "db",
  db_write: "db",
  net_out: "net",
  fs_read: "fs",
  fs_write: "fs",
  env_read: "env",
  process_spawn: "proc",
  clock: "time",
  random: "time",
};

export function EffectChips({ effects, empty = "no side effects" }: { effects: string[]; empty?: string }) {
  if (effects.length === 0) return <span className="chip chip-none">{empty}</span>;
  return (
    <>
      {effects.map((e) => (
        <span key={e} className={`chip chip-${GROUP[e as Effect] ?? "env"}`} title={e}>
          {LABEL[e as Effect] ?? e}
        </span>
      ))}
    </>
  );
}

const SHORT: Record<Effect, string> = {
  db_read: "db r",
  db_write: "db w",
  net_out: "net",
  fs_read: "fs r",
  fs_write: "fs w",
  env_read: "env",
  process_spawn: "proc",
  clock: "clk",
  random: "rnd",
};

/** Compact effect tags for one function row. */
export function MiniEffects({ effects }: { effects: string[] }) {
  return (
    <span className="mini-effects">
      {effects.map((e) => (
        <span key={e} className={`mini chip-${GROUP[e as Effect] ?? "env"}`} title={e}>
          {SHORT[e as Effect] ?? e}
        </span>
      ))}
    </span>
  );
}

export const EFFECT_LEGEND: { group: string; label: string }[] = [
  { group: "db", label: "database" },
  { group: "net", label: "network" },
  { group: "fs", label: "filesystem" },
  { group: "proc", label: "process" },
  { group: "env", label: "env vars" },
  { group: "time", label: "clock / random" },
];
