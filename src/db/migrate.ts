import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { loadEnv } from "../env.js";
import { createDb, type Database } from "./index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
// Works from both src/db (tsx) and dist/db (compiled): migrations live at the project root.
export const MIGRATIONS_FOLDER = path.resolve(here, "../../drizzle");

export async function runMigrations(db: Database): Promise<void> {
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
}

const isEntryPoint = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntryPoint) {
  const env = loadEnv();
  const { db, pool } = createDb(env.DATABASE_URL);
  try {
    await runMigrations(db);
    console.log("Migrations applied.");
  } finally {
    await pool.end();
  }
}
