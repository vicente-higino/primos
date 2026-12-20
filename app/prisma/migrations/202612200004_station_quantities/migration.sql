-- Completed units carried forward when an order is revised, keyed by station.
ALTER TABLE "OrderLine" ADD COLUMN "prepared" JSONB;
