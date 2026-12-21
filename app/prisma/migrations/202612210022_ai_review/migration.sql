-- CreateTable
CREATE TABLE "SimulatedAiReview" (
    "id" SERIAL NOT NULL,
    "analysisKey" TEXT NOT NULL,
    "summary" TEXT,
    "messageId" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "reason" TEXT,
    "appliedBy" TEXT,
    "editedBy" TEXT,
    "microUsd" INTEGER NOT NULL,

    CONSTRAINT "SimulatedAiReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SimulatedAiReview_analysisKey_key" ON "SimulatedAiReview"("analysisKey");

-- CreateIndex
CREATE INDEX "SimulatedAiReview_createdAt_idx" ON "SimulatedAiReview"("createdAt");

-- CreateIndex
CREATE INDEX "SimulatedAiReview_messageId_idx" ON "SimulatedAiReview"("messageId");
