import { Router } from "express";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "../db/index.js";
import { subscriptions } from "../db/schema.js";
import { HttpError } from "../lib/http-error.js";
import { requireUser } from "../middleware/require-user.js";

const STANDARD_PLAN_LIMIT = 5;

// What the app is allowed to send when adding a subscription.
// Anything not listed here (status, id, createdAt, userId...) is silently dropped.
const CreateSubscriptionBody = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  category: z.string().trim().max(50).optional(),
  amountMinor: z.number().int("Use whole minor units, e.g. 1549 for 15.49").nonnegative(),
  currency: z.string().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code like USD or NGN"),
  interval: z.enum(["weekly", "monthly", "quarterly", "yearly"]),
  anchorDay: z.number().int().min(1).max(31),
  nextPaymentDate: z.iso.date("Use a date like 2026-11-15"),
  isTrial: z.boolean().optional(),
  color: z.string().max(20).optional(),
});

export function subscriptionsRouter(db: Database): Router {
  const router = Router();

  // Every route below this line requires a signed-in user.
  router.use(requireUser);

  // List my subscriptions
  router.get("/v1/subscriptions", async (req, res) => {
    const userId: string = res.locals.userId;

    // SELECT * FROM subscriptions WHERE user_id = userId
    const rows = await db.select().from(subscriptions).where(eq(subscriptions.userId, userId));

    res.json({ data: rows });
  });

  // Add a subscription
  router.post("/v1/subscriptions", async (req, res) => {
    const userId: string = res.locals.userId;

    const body = CreateSubscriptionBody.parse(req.body);

    // SELECT COUNT(*) FROM subscriptions WHERE user_id = userId AND status = 'active'
    const activeCount = await db.$count(
      subscriptions,
      and(eq(subscriptions.userId, userId), eq(subscriptions.status, "active")),
    );

    // Free plan rule: no more than 5 active subscriptions
    if (activeCount >= STANDARD_PLAN_LIMIT) {
      throw new HttpError(403, "plan_limit_reached", "The free plan allows up to 5 active subscriptions.");
    }

    const [row] = await db
      .insert(subscriptions)
      .values({ ...body, userId })
      .returning();

    res.status(201).json({ data: row });
  });

  router.delete("/v1/subscriptions/:id", async (req, res) => {
    const userId: string = res.locals.userId;
    
    const id = z.uuid("Invalid Subscription ID").parse(req.params.id)

    const[deleted] = await db
    .delete(subscriptions)
    .where(and(eq(subscriptions.id, id), eq(subscriptions.userId, userId)))
    .returning();
    if (!deleted) throw HttpError.notFound("Subscription not found");

    res.status(204).end();
  })

  return router;
}