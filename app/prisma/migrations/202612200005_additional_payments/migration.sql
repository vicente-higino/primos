-- Caixa serializes collections on the parent order and charges the outstanding
-- balance only. Keep every prior receipt and reversal in its original shift.
BEGIN;
DROP INDEX "one_active_payment";
CREATE INDEX "active_order_receipts" ON "Payment" ("orderId", "id" DESC) WHERE "reversedAt" IS NULL;
COMMIT;
