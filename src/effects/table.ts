import fs from "node:fs";
import path from "node:path";
import { parse as parseToml } from "smol-toml";
import type { Effect } from "../types.ts";

/**
 * How calls into a module map to effects.
 * `fs` and `db` split into read/write by the called member's name.
 */
export type EffectCategory =
  | "fs"
  | "db"
  | "net_out"
  | "process_spawn"
  | "env_read"
  | "clock"
  | "random";

const CATEGORIES = new Set<EffectCategory>([
  "fs",
  "db",
  "net_out",
  "process_spawn",
  "env_read",
  "clock",
  "random",
]);

const isEffectCategory = (v: string): v is EffectCategory => [...CATEGORIES].some((c) => c === v);

export const DEFAULT_MODULES: Record<string, EffectCategory> = {
  fs: "fs",
  "fs/promises": "fs",
  "fs-extra": "fs",
  "graceful-fs": "fs",
  child_process: "process_spawn",
  worker_threads: "process_spawn",
  tinyexec: "process_spawn",
  execa: "process_spawn",
  "cross-spawn": "process_spawn",
  spawndamnit: "process_spawn",
  http: "net_out",
  https: "net_out",
  http2: "net_out",
  net: "net_out",
  "node-fetch": "net_out",
  undici: "net_out",
  axios: "net_out",
  got: "net_out",
  ky: "net_out",
  "@octokit/rest": "net_out",
  "@octokit/core": "net_out",
  "@octokit/graphql": "net_out",
  pg: "db",
  mysql2: "db",
  "@prisma/client": "db",
  ".prisma": "db",
  mongoose: "db",
  mongodb: "db",
  "drizzle-orm": "db",
  knex: "db",
  kysely: "db",
  ioredis: "db",
  redis: "db",
  "better-sqlite3": "db",
  sqlite3: "db",
  "@supabase/supabase-js": "db",
  dotenv: "env_read",
  crypto: "random",
};

export interface EffectTable {
  lookup(moduleName: string): EffectCategory | undefined;
}

/** `node:fs/promises` -> `fs/promises`; `drizzle-orm/pg-core` -> `drizzle-orm`; `@types/pg` -> `pg`. */
function candidates(moduleName: string): Array<string> {
  const m = moduleName.replace(/^node:/, "").replace(/^@types\//, "");
  const parts = m.split("/");
  const pkg = m.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
  return m === pkg ? [m] : [m, pkg];
}

/**
 * Default table plus per-repo additions from `.topology/effects.toml`:
 *
 *   [modules]
 *   "my-db-client" = "db"
 */
export function loadEffectTable(root: string): EffectTable {
  const modules: Record<string, EffectCategory> = { ...DEFAULT_MODULES };
  const configPath = path.join(root, ".topology", "effects.toml");
  if (fs.existsSync(configPath)) {
    const doc = parseToml(fs.readFileSync(configPath, "utf8")) as { modules?: Record<string, unknown> };
    for (const [name, category] of Object.entries(doc.modules ?? {})) {
      if (typeof category === "string" && isEffectCategory(category)) {
        modules[name] = category;
      } else {
        throw new Error(`${configPath}: unknown effect category for "${name}": ${String(category)}`);
      }
    }
  }
  return {
    lookup: (moduleName) => {
      for (const c of candidates(moduleName)) { if (modules[c]) { return modules[c]; } }
      return undefined;
    },
  };
}

const FS_WRITE =
  /^(write|append|mkdir|mkdtemp|rm|rmdir|unlink|rename|copy|cp|move|remove|ensure|output|chmod|chown|symlink|link|truncate|utimes|createWriteStream|emptyDir)/i;
const FS_READ =
  /^(read|stat|lstat|exists|access|readdir|readlink|realpath|open|createReadStream|watch|opendir|glob|pathExists)/i;

const DB_WRITE =
  /^\$?(create|insert|update|upsert|delete|remove|set|save|del|hset|hdel|incr|decr|expire|lpush|rpush|lpop|rpop|zadd|zrem|sadd|srem|publish|xadd|executeRaw|truncate|drop|bulkWrite|replace)/i;
const DB_READ =
  /^\$?(find|get|select|count|aggregate|groupBy|exists|scan|keys|ttl|hget|mget|hgetall|smembers|zrange|lrange|xread|load)/i;
const DB_BOTH = /^\$?(query|queryRaw|raw|exec|execute|transaction|multi|eval|evalsha|pipeline)/i;

const NET_CALLS = /^(request|get|fetch|connect|createConnection|default)$/;
const RANDOM_CALLS = /^(random|getRandomValues)/;

/** Effects of calling `member` on a module whose category is `category`. */
export function effectsFor(category: EffectCategory, moduleName: string, member: string): Array<Effect> {
  const mod = candidates(moduleName)[0];
  switch (category) {
    case "fs":
      if (FS_WRITE.test(member)) { return ["fs_write"]; }
      if (FS_READ.test(member)) { return ["fs_read"]; }
      return [];
    case "db":
      if (DB_WRITE.test(member)) { return ["db_write"]; }
      if (DB_READ.test(member)) { return ["db_read"]; }
      if (DB_BOTH.test(member)) { return ["db_read", "db_write"]; }
      return [];
    case "net_out":
      // http/https/net also export servers and helpers; only outbound calls count.
      if (["http", "https", "http2", "net"].includes(mod) && !NET_CALLS.test(member)) { return []; }
      return ["net_out"];
    case "process_spawn":
      if (mod === "worker_threads" && member !== "Worker") { return []; }
      return ["process_spawn"];
    case "random":
      if (mod === "crypto" && !RANDOM_CALLS.test(member)) { return []; }
      return ["random"];
    case "env_read":
      return ["env_read"];
    case "clock":
      return ["clock"];
  }
}

/** Calls to globals, keyed by the callee text (`fetch`, `Date.now`, ...). */
export const GLOBAL_CALLS: Record<string, Array<Effect>> = {
  fetch: ["net_out"],
  "Date.now": ["clock"],
  "performance.now": ["clock"],
  "Math.random": ["random"],
  "crypto.randomUUID": ["random"],
  "crypto.getRandomValues": ["random"],
};
