-- CreateTable
CREATE TABLE "SimulatedAiUsage" (
    "key" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "inputTokens" INTEGER NOT NULL,
    "outputTokens" INTEGER NOT NULL,
    "audioSeconds" INTEGER NOT NULL,
    "microUsd" INTEGER NOT NULL,

    CONSTRAINT "SimulatedAiUsage_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "SimulatedAiUsage_month_idx" ON "SimulatedAiUsage"("month");
