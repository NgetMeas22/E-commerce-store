-- Krama insights: ratings on answers, and questions it could not answer (no personal details kept).
-- CreateTable
CREATE TABLE "AssistantFeedback" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "question" TEXT,
    "answer" TEXT,
    "locale" TEXT NOT NULL,
    "tools" TEXT[],
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssistantFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssistantGap" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssistantGap_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AssistantFeedback_scope_createdAt_idx" ON "AssistantFeedback"("scope", "createdAt");

-- CreateIndex
CREATE INDEX "AssistantGap_scope_createdAt_idx" ON "AssistantGap"("scope", "createdAt");

