import { createApp } from "./app.js";
import { createDb } from "./db/index.js";
import { loadEnv } from "./env.js";

const env = loadEnv();
const { db, pool } = createDb(env.DATABASE_URL);
const app = createApp({ db, env });

const server = app.listen(env.PORT, () => {
  console.log(`API listening on port ${env.PORT} (${env.NODE_ENV})`);
});

// Brimble stops containers with SIGTERM on redeploys: finish in-flight requests, then close the pool.
function shutdown(signal: string) {
  console.log(`${signal} received, shutting down`);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
