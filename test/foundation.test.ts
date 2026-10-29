import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import type { DbHandle } from "../src/db/index.js";
import { reminderLog, subscriptions, user } from "../src/db/schema.js";
import { setupTestDb } from "./helpers.js";

let handle: DbHandle;

beforeAll(async () => {
  handle = await setupTestDb();
});

afterAll(async () => {
  await handle?.pool.end();
});

function app() {
  return createApp({ db: handle.db, env: { CORS_ORIGINS: [], NODE_ENV: "test" } });
}

// Postgres errors arrive wrapped by Drizzle; the SQLSTATE code sits on the error or its cause.
function pgCode(err: unknown): string | undefined {
  const e = err as { code?: string; cause?: { code?: string } };
  return e.code ?? e.cause?.code;
}

async function expectPgError(promise: Promise<unknown>, code: string) {
  const err = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err, `expected Postgres error ${code}`).toBeDefined();
  expect(pgCode(err)).toBe(code);
}

describe("health", () => {
  it("reports the process is up", async () => {
    const res = await request(app()).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("reports the database is reachable", async () => {
    const res = await request(app()).get("/health/ready");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", database: "ok" });
  });
});

describe("error handling", () => {
  it("returns JSON for unknown routes", async () => {
    const res = await request(app()).get("/nope");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("not_found");
  });

  it("rejects malformed JSON bodies", async () => {
    const res = await request(app()).post("/nope").set("Content-Type", "application/json").send("{bad json");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_json");
  });
});

describe("schema", () => {
  let subscriptionId: string;

  beforeAll(async () => {
    await handle.db.insert(user).values({
      id: "user_1",
      name: "Alex Morgan",
      email: "alex@example.com",
      timezone: "Africa/Lagos",
    });
    const [row] = await handle.db
      .insert(subscriptions)
      .values({
        userId: "user_1",
        name: "Netflix",
        category: "Entertainment",
        amountMinor: 1549,
        currency: "USD",
        interval: "monthly",
        anchorDay: 31,
        nextPaymentDate: "2026-10-31",
      })
      .returning();
    subscriptionId = row!.id;
  });

  it("applies defaults for new users", async () => {
    const [row] = await handle.db.select().from(user);
    expect(row).toMatchObject({ plan: "standard", role: "user", emailVerified: false, timezone: "Africa/Lagos" });
  });

  it("stores money as integer minor units", async () => {
    const [row] = await handle.db.select().from(subscriptions);
    expect(row!.amountMinor).toBe(1549);
    expect(row!.nextPaymentDate).toBe("2026-10-31");
  });

  it("logs a reminder only once per subscription, due date and offset", async () => {
    const entry = { subscriptionId, dueDate: "2026-10-31", offsetDays: 3 };
    await handle.db.insert(reminderLog).values(entry);
    await expectPgError(handle.db.insert(reminderLog).values(entry), "23505"); // unique_violation
  });

  it("rejects bad currency codes, anchor days and negative amounts", async () => {
    const base = {
      userId: "user_1",
      name: "Bad",
      amountMinor: 100,
      currency: "USD",
      interval: "monthly" as const,
      anchorDay: 1,
      nextPaymentDate: "2026-11-01",
    };
    await expectPgError(handle.db.insert(subscriptions).values({ ...base, currency: "usd" }), "23514"); // check_violation
    await expectPgError(handle.db.insert(subscriptions).values({ ...base, anchorDay: 32 }), "23514");
    await expectPgError(handle.db.insert(subscriptions).values({ ...base, amountMinor: -1 }), "23514");
  });
});
