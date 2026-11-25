import { EFFECTS } from "../../src/types.ts";
import type { Effect } from "../../src/types.ts";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const isEffect = (v: string): v is Effect => EFFECTS.some((e) => e === v);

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

/** Text color per effect group; the tinted background comes from the `.chip-<group>` rules. */
const TONE: Record<string, string> = {
  db: "text-(color:--c-db)",
  net: "text-(color:--c-net)",
  fs: "text-(color:--c-fs)",
  proc: "text-(color:--c-proc)",
  env: "text-(color:--c-env)",
  time: "text-(color:--c-time)",
};

export function EffectChips({ effects, empty = "no side effects" }: { effects: Array<string>; empty?: string }) {
  if (effects.length === 0) {
    return (
      <Badge variant="outline" className="rounded-[5px] text-[11px] font-normal text-(color:--faint)">
        {empty}
      </Badge>
    );
  }
  return (
    <>
      {effects.map((e) => {
        const group = isEffect(e) ? GROUP[e] : "env";
        return (
          <Badge key={e} variant="outline" className={cn("rounded-[5px] border-transparent text-[11px] font-normal", `chip-${group}`, TONE[group])} title={e}>
            {isEffect(e) ? LABEL[e] : e}
          </Badge>
        );
      })}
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
export function MiniEffects({ effects }: { effects: Array<string> }) {
  return (
    <span className="mini-effects">
      {effects.map((e) => (
        <span key={e} className={`mini chip-${isEffect(e) ? GROUP[e] : "env"}`} title={e}>
          {isEffect(e) ? SHORT[e] : e}
        </span>
      ))}
    </span>
  );
}

export const EFFECT_LEGEND: Array<{ group: string; label: string }> = [
  { group: "db", label: "database" },
  { group: "net", label: "network" },
  { group: "fs", label: "filesystem" },
  { group: "proc", label: "process" },
  { group: "env", label: "env vars" },
  { group: "time", label: "clock / random" },
];
