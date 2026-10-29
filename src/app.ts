import express, { type Express } from "express";
import cors from "cors";
import helmet from "helmet";
import type { Database } from "./db/index.js";
import type { Env } from "./env.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { healthRouter } from "./routes/health.js";
import { subscriptionsRouter } from "./routes/subscriptions.js";

export interface AppDeps {
  db: Database;
  env: Pick<Env, "CORS_ORIGINS" | "NODE_ENV">;
}

export function createApp({ db, env }: AppDeps): Express {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", 1); // Behind Brimble's proxy: needed for correct client IPs and rate limiting later.

  app.use(helmet());
  app.use(
    cors({
      // Browser origins only (the admin dashboard). Native mobile requests send no Origin header.
      origin: env.CORS_ORIGINS,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "100kb" }));

  app.use(healthRouter(db));
  app.use(subscriptionsRouter(db));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
