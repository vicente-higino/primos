-- What a sales channel keeps of each order. Rows are only added.
CREATE TABLE "ChannelFee" (
  "id" SERIAL PRIMARY KEY,
  "source" "Source" NOT NULL,
  "percent" DECIMAL(7,4) NOT NULL,
  "delivery" BOOLEAN NOT NULL,
  "effectiveFrom" DATE NOT NULL,
  "actor" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "channel_fee_percent" CHECK ("percent" >= 0 AND "percent" < 100)
);
CREATE INDEX "ChannelFee_source_effectiveFrom_idx" ON "ChannelFee"("source", "effectiveFrom");
