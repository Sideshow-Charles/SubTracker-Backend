import { Router } from "express";
import { sql } from "drizzle-orm";
import type { Database } from "../db/index.js";

export function healthRouter(db: Database): Router {
  const router = Router();

  // Liveness: the process is up. Brimble's health check can point here.
  router.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  // Readiness: the database answers.
  router.get("/health/ready", async (_req, res) => {
    try {
      await db.execute(sql`select 1`);
      res.json({ status: "ok", database: "ok" });
    } catch {
      res.status(503).json({ status: "degraded", database: "unreachable" });
    }
  });

  return router;
}
