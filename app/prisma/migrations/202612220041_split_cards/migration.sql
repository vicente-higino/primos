-- Crédito and Débito take the place of Cartão at checkout (owner decision, 2026-12-22), together, so no screen shows
-- the three at once or none. Cartão receipts, and deliveries already agreed in it, stay as they are. A database where a
-- manager already chose otherwise is left alone.
UPDATE "PaymentMethod" SET "active" = ("id" <> 'card'), "version" = "version" + 1
WHERE "id" IN ('credit', 'debit', 'card') AND 3 = (
  SELECT count(*) FROM "PaymentMethod" m
  WHERE m."version" = 0 AND m."archivedAt" IS NULL AND ((m."id" IN ('credit', 'debit') AND NOT m."active") OR (m."id" = 'card' AND m."active"))
);
UPDATE "PaymentPolicy" SET "version" = "version" + 1;
