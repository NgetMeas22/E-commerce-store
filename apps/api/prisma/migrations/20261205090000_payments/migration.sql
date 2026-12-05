-- Payments and a safer order state model. Additive: no rows are deleted.
--   * Orders now start as PENDING (stock reserved, waiting for the payment provider) instead of PAID.
--   * A Payment row records each attempt; PaymentEvent keeps provider confirmations once (de-duplication).
--   * Order.stockReleasedAt makes "put the stock back" happen at most once per order.
--   * Order.checkoutKey makes a retried checkout return the same order instead of a second one.
-- Rollback (only before any real payment is recorded): drop PaymentEvent, Payment, the PaymentStatus type and the
-- four new Order columns; REFUNDED stays in the OrderStatus enum (PostgreSQL cannot drop enum values) but is unused.

ALTER TYPE "OrderStatus" ADD VALUE 'REFUNDED';

CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED', 'EXPIRED', 'CANCELLED', 'REFUNDED');

ALTER TABLE "Order"
  ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'USD',
  ADD COLUMN "checkoutKey" TEXT,
  ADD COLUMN "paidAt" TIMESTAMP(3),
  ADD COLUMN "stockReleasedAt" TIMESTAMP(3);

ALTER TABLE "Order" ALTER COLUMN "status" SET DEFAULT 'PENDING';

CREATE UNIQUE INDEX "Order_checkoutKey_key" ON "Order"("checkoutKey");

-- Orders cancelled before this change already had their stock returned: record it so it is never returned twice.
UPDATE "Order" SET "stockReleasedAt" = "updatedAt" WHERE "status" = 'CANCELLED';
-- The old (simulated) checkout paid at placement.
UPDATE "Order" SET "paidAt" = "createdAt" WHERE "status" IN ('PAID', 'SHIPPED', 'DELIVERED');

CREATE TABLE "Payment" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerRef" TEXT,
    "testMode" BOOLEAN NOT NULL DEFAULT false,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "instructions" JSONB,
    "providerData" JSONB,
    "method" TEXT,
    "brand" TEXT,
    "last4" TEXT,
    "failureCode" TEXT,
    "failureMessage" TEXT,
    "reviewReason" TEXT,
    "refundReason" TEXT,
    "refundReference" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "paidAt" TIMESTAMP(3),
    "refundedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Payment_idempotencyKey_key" ON "Payment"("idempotencyKey");
CREATE UNIQUE INDEX "Payment_provider_providerRef_key" ON "Payment"("provider", "providerRef");
CREATE INDEX "Payment_orderId_idx" ON "Payment"("orderId");
CREATE INDEX "Payment_status_expiresAt_idx" ON "Payment"("status", "expiresAt");

ALTER TABLE "Payment" ADD CONSTRAINT "Payment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PaymentEvent" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "data" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PaymentEvent_provider_eventId_key" ON "PaymentEvent"("provider", "eventId");
CREATE INDEX "PaymentEvent_paymentId_idx" ON "PaymentEvent"("paymentId");

ALTER TABLE "PaymentEvent" ADD CONSTRAINT "PaymentEvent_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
