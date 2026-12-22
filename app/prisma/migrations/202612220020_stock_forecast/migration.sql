-- Purchase coverage for the shortage forecast. No balance or movement changes.
ALTER TABLE "ServiceState" ADD COLUMN "stockCoverage" INTEGER NOT NULL DEFAULT 7;
ALTER TABLE "Ingredient" ADD COLUMN "coverageDays" INTEGER;
-- The forecast reads the last weeks of the ledger.
CREATE INDEX "StockMovement_createdAt_idx" ON "StockMovement"("createdAt");
