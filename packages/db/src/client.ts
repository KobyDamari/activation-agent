import { drizzle } from "drizzle-orm/node-postgres";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import pg from "pg";
import * as schema from "./schema.js";

/** Any Postgres connection: Neon in production, PGlite in tests. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

/** Opens a connection pool. A script must call `close`, or it never exits. */
export function connect(url: string): { db: Db; close: () => Promise<void> } {
  const pool = new pg.Pool({ connectionString: url });
  // Neon drops idle connections. Without a listener, that would crash the process.
  pool.on("error", (error) => console.error("Idle database connection lost:", error.message));
  return { db: drizzle(pool, { schema }), close: () => pool.end() };
}
