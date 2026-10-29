import { sql } from "drizzle-orm";
import { createDb, type DbHandle } from "../src/db/index.js";
import { runMigrations } from "../src/db/migrate.js";

// Tests run against a real Postgres. Point TEST_DATABASE_URL at a throwaway database:
// everything in it is dropped before the suite runs.
export async function setupTestDb(): Promise<DbHandle> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error("Set TEST_DATABASE_URL to a throwaway Postgres database to run the tests.");
  }
  const handle = createDb(url);
  await handle.db.execute(sql`drop schema if exists public cascade`);
  await handle.db.execute(sql`drop schema if exists drizzle cascade`);
  await handle.db.execute(sql`create schema public`);
  await runMigrations(handle.db);
  return handle;
}
