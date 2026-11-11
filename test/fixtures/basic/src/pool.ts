// @ts-expect-error untyped-db is not installed; effects must still be found.
import { Pool } from "untyped-db";

const pool = new Pool();
export default pool;
