-- What the cashier says after closing: the cash left for the next shift and why the count differed. Each is written once.
ALTER TABLE "CashShift" ADD COLUMN "kept" DECIMAL(14,2), ADD COLUMN "keptBy" TEXT, ADD COLUMN "differenceReason" TEXT, ADD COLUMN "differenceBy" TEXT;
ALTER TABLE "CashShift" ADD CONSTRAINT "shift_follow_up" CHECK (
  ("kept" IS NULL) = ("keptBy" IS NULL) AND ("differenceReason" IS NULL) = ("differenceBy" IS NULL)
  AND ("kept" IS NULL OR ("closedAt" IS NOT NULL AND "kept" >= 0 AND "kept" <= "counted"))
  AND ("differenceReason" IS NULL OR ("closedAt" IS NOT NULL AND "counted" <> "expected"))
);
