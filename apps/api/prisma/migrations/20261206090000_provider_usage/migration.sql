-- Requests made to a payment provider's API per day, for providers with a daily quota (Bakong: 100 a day).
CREATE TABLE "ProviderUsage" (
    "provider" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProviderUsage_pkey" PRIMARY KEY ("provider","day")
);
