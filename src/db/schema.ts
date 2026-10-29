import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  check,
  date,
  index,
  jsonb,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// Column names are written camelCase here and stored snake_case in Postgres
// (casing: "snake_case" in drizzle.config.ts and src/db/index.ts).

const timestamps = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const planEnum = pgEnum("plan", ["standard", "premium", "max"]);
export const roleEnum = pgEnum("role", ["user", "admin"]);
export const billingIntervalEnum = pgEnum("billing_interval", ["weekly", "monthly", "quarterly", "yearly"]);
export const subscriptionStatusEnum = pgEnum("subscription_status", ["active", "paused", "cancelled"]);
export const paymentStatusEnum = pgEnum("payment_status", ["expected", "confirmed", "skipped", "cancelled"]);
export const paymentSourceEnum = pgEnum("payment_source", ["assumed", "user", "receipt", "statement", "bank"]);
export const channelEnum = pgEnum("reminder_channel", ["email", "push", "whatsapp"]);
export const digestStatusEnum = pgEnum("digest_status", ["queued", "sent", "failed", "bounced"]);


export const user = pgTable("user", {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: boolean().notNull().default(false),
  image: text(),
  // Extra fields (registered as additionalFields in Better Auth)
  timezone: text().notNull().default("UTC"), // IANA zone, e.g. "Africa/Lagos"
  plan: planEnum().notNull().default("standard"),
  role: roleEnum().notNull().default("user"),
  ...timestamps,
});

export const session = pgTable(
  "session",
  {
    id: text().primaryKey(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    token: text().notNull().unique(),
    ipAddress: text(),
    userAgent: text(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ...timestamps,
  },
  (t) => [index().on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text().primaryKey(),
    accountId: text().notNull(),
    providerId: text().notNull(), // "credential", "google", "apple"
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp({ withTimezone: true }),
    refreshTokenExpiresAt: timestamp({ withTimezone: true }),
    scope: text(),
    password: text(),
    ...timestamps,
  },
  (t) => [index().on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [index().on(t.identifier)],
);


export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text().notNull(),
    category: text(), // "Entertainment", "Productivity", "Internet", ...
    // Money is stored as an integer in minor units (cents, kobo, pesewas) + ISO 4217 code. Never floats.
    amountMinor: bigint({ mode: "number" }).notNull(),
    currency: char({ length: 3 }).notNull(),
    interval: billingIntervalEnum().notNull(),
    // Day of month the plan was first billed (1-31). Lets a Jan 31 plan land on Feb 28, then return to Mar 31.
    anchorDay: smallint().notNull(),
    // Calendar date in the user's timezone (no time component).
    nextPaymentDate: date({ mode: "string" }).notNull(),
    isTrial: boolean().notNull().default(false),
    status: subscriptionStatusEnum().notNull().default("active"),
    color: text(), // avatar colour from the UI
    ...timestamps,
  },
  (t) => [
    index().on(t.userId),
    index("subscriptions_due_active_idx").on(t.nextPaymentDate).where(sql`${t.status} = 'active'`),
    check("subscriptions_amount_non_negative", sql`${t.amountMinor} >= 0`),
    check("subscriptions_anchor_day_range", sql`${t.anchorDay} between 1 and 31`),
    check("subscriptions_currency_upper", sql`${t.currency} ~ '^[A-Z]{3}$'`),
  ],
);

/* ------------------------------------------------------------------ */
/* Payments: one row per subscription per due date                     */
/* Feeds the monthly report ("expected" vs "confirmed").               */
/* ------------------------------------------------------------------ */

export const payments = pgTable(
  "payments",
  {
    id: uuid().primaryKey().defaultRandom(),
    subscriptionId: uuid()
      .notNull()
      .references(() => subscriptions.id, { onDelete: "cascade" }),
    dueDate: date({ mode: "string" }).notNull(),
    // Snapshot at the time: the subscription's price may change later.
    amountMinor: bigint({ mode: "number" }).notNull(),
    currency: char({ length: 3 }).notNull(),
    status: paymentStatusEnum().notNull().default("expected"),
    source: paymentSourceEnum().notNull().default("assumed"),
    confirmedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("payments_subscription_due_unique").on(t.subscriptionId, t.dueDate),
    index().on(t.dueDate),
  ],
);

/* ------------------------------------------------------------------ */
/* Reminders                                                           */
/* ------------------------------------------------------------------ */

// One digest = one message to one user on one channel, covering several subscriptions.
export const reminderDigests = pgTable(
  "reminder_digests",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    channel: channelEnum().notNull(),
    status: digestStatusEnum().notNull().default("queued"),
    providerMessageId: text(), // Resend email id, Expo push ticket id, ...
    error: text(),
    sentAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.userId), index().on(t.createdAt)],
);

// The idempotency guard: a reminder for (subscription, due date, offset) can only ever be logged once,
// so retries and overlapping cron runs cannot double-send.
export const reminderLog = pgTable(
  "reminder_log",
  {
    id: uuid().primaryKey().defaultRandom(),
    subscriptionId: uuid()
      .notNull()
      .references(() => subscriptions.id, { onDelete: "cascade" }),
    dueDate: date({ mode: "string" }).notNull(),
    offsetDays: smallint().notNull(), // 3, 2, 1 or 0 days before the due date
    digestId: uuid().references(() => reminderDigests.id, { onDelete: "set null" }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("reminder_log_unique").on(t.subscriptionId, t.dueDate, t.offsetDays),
    check("reminder_log_offset_range", sql`${t.offsetDays} between 0 and 30`),
  ],
);

/* ------------------------------------------------------------------ */
/* Admin                                                               */
/* ------------------------------------------------------------------ */

export const adminAuditLog = pgTable(
  "admin_audit_log",
  {
    id: uuid().primaryKey().defaultRandom(),
    actorUserId: text().references(() => user.id, { onDelete: "set null" }),
    action: text().notNull(), // "user.resend_verification", "subscription.view", ...
    targetType: text(),
    targetId: text(),
    metadata: jsonb(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.actorUserId), index().on(t.createdAt)],
);
