import pool from "./pool.ts";

export function rows() {
  return pool.query("select 1");
}
