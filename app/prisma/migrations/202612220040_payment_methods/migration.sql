BEGIN;
-- CreateEnum
CREATE TYPE "PaymentCategory" AS ENUM ('cash', 'pix', 'credit', 'debit', 'card', 'meal', 'food', 'wallet', 'transfer', 'other', 'customerCredit');

-- CreateEnum
CREATE TYPE "CreditKind" AS ENUM ('sale', 'repayment', 'reversal', 'refund', 'adjustment');

-- CreateTable
CREATE TABLE "PaymentMethod" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "receiptName" TEXT NOT NULL,
    "icon" TEXT NOT NULL,
    "category" "PaymentCategory" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL,
    "accountId" TEXT,
    "terminalRequired" BOOLEAN NOT NULL DEFAULT false,
    "confirm" BOOLEAN NOT NULL DEFAULT false,
    "counter" BOOLEAN NOT NULL DEFAULT true,
    "delivery" BOOLEAN NOT NULL DEFAULT true,
    "pickup" BOOLEAN NOT NULL DEFAULT true,
    "dineIn" BOOLEAN NOT NULL DEFAULT true,
    "kiosk" BOOLEAN NOT NULL DEFAULT true,
    "phone" BOOLEAN NOT NULL DEFAULT true,
    "roleIds" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "notes" TEXT NOT NULL DEFAULT '',
    "archivedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PaymentMethod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentAccount" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "institution" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "position" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "archivedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PaymentAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentTerminal" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT '',
    "identifier" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "position" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "accountId" TEXT,
    "archivedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PaymentTerminal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentTerminalMethod" (
    "terminalId" TEXT NOT NULL,
    "methodId" TEXT NOT NULL,

    CONSTRAINT "PaymentTerminalMethod_pkey" PRIMARY KEY ("terminalId","methodId")
);

-- CreateTable
CREATE TABLE "PaymentFee" (
    "id" SERIAL NOT NULL,
    "methodId" TEXT NOT NULL,
    "terminalId" TEXT,
    "percent" DECIMAL(7,4) NOT NULL,
    "fixed" DECIMAL(14,2) NOT NULL,
    "settlementDays" INTEGER NOT NULL,
    "businessDays" BOOLEAN NOT NULL,
    "refundable" BOOLEAN NOT NULL DEFAULT false,
    "inherits" BOOLEAN NOT NULL DEFAULT false,
    "effectiveFrom" DATE NOT NULL,
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentFee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentPolicy" (
    "id" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "courtesies" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "PaymentPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Settlement" (
    "id" SERIAL NOT NULL,
    "accountId" TEXT,
    "receivedOn" DATE NOT NULL,
    "expected" DECIMAL(14,2) NOT NULL,
    "received" DECIMAL(14,2) NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "canceledAt" TIMESTAMPTZ(3),
    "canceledBy" TEXT,
    "cancelReason" TEXT,

    CONSTRAINT "Settlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SettlementItem" (
    "settlementId" INTEGER NOT NULL,
    "paymentId" INTEGER NOT NULL,
    "expected" DECIMAL(14,2) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "SettlementItem_pkey" PRIMARY KEY ("settlementId","paymentId")
);

-- CreateTable
CREATE TABLE "SettlementAdjustment" (
    "id" SERIAL NOT NULL,
    "settlementId" INTEGER NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "adjustedOn" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SettlementAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditAccount" (
    "customerId" INTEGER NOT NULL,
    "limit" DECIMAL(14,2) NOT NULL,
    "dueDays" INTEGER NOT NULL,
    "blocked" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CreditAccount_pkey" PRIMARY KEY ("customerId")
);

-- CreateTable
CREATE TABLE "CreditEntry" (
    "id" SERIAL NOT NULL,
    "customerId" INTEGER NOT NULL,
    "kind" "CreditKind" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "paymentId" INTEGER,
    "dueOn" DATE,
    "reason" TEXT NOT NULL DEFAULT '',
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CreditEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Courtesy" (
    "id" SERIAL NOT NULL,
    "orderId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "approvedBy" TEXT,
    "deviceId" TEXT NOT NULL,
    "collection" TEXT,
    "tendered" DECIMAL(14,2),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMPTZ(3),
    "revokedBy" TEXT,
    "revokeReason" TEXT,

    CONSTRAINT "Courtesy_pkey" PRIMARY KEY ("id")
);

-- The former enum values stay as the identities of their methods, so receipts, refunds, orders, deliveries,
-- drafts and older copies keep pointing at them. Dinheiro, Pix and Cartão remain in use exactly as before. Cartão does
-- not say credit or debit, and nothing here guesses it. The others wait for a manager to turn them on.
INSERT INTO "PaymentMethod" ("id", "name", "receiptName", "icon", "category", "active", "position", "delivery", "kiosk", "phone") VALUES
  ('cash', 'Dinheiro', 'Dinheiro', 'cash', 'cash', true, 1, true, true, true),
  ('pix', 'Pix', 'Pix', 'pix', 'pix', true, 2, true, true, true),
  ('credit', 'Crédito', 'Crédito', 'card', 'credit', false, 3, true, true, true),
  ('debit', 'Débito', 'Débito', 'card', 'debit', false, 4, true, true, true),
  ('card', 'Cartão', 'Cartão', 'card', 'card', true, 5, true, true, true),
  ('fiado', 'Fiado', 'Fiado', 'person', 'customerCredit', false, 6, false, false, false);
INSERT INTO "PaymentPolicy" ("id") VALUES (1);

-- These compare with the enums, so they are added again below.
ALTER TABLE "Payment" DROP CONSTRAINT "valid_payment";
ALTER TABLE "Delivery" DROP CONSTRAINT "delivery_amounts";

ALTER TABLE "Payment" ALTER COLUMN "method" TYPE TEXT USING "method"::TEXT;
ALTER TABLE "OrderCorrection" ALTER COLUMN "method" TYPE TEXT USING "method"::TEXT;
ALTER TABLE "Order" ALTER COLUMN "preferredMethod" TYPE TEXT USING "preferredMethod"::TEXT;
ALTER TABLE "Delivery" ALTER COLUMN "collection" TYPE TEXT USING "collection"::TEXT;
DROP TYPE "Method";
DROP TYPE "Collection";

ALTER TABLE "CashShift" ADD COLUMN "summary" JSONB;
ALTER TABLE "OrderCorrection" ADD COLUMN "feeRefund" DECIMAL(14,2);
ALTER TABLE "Payment" ALTER COLUMN "orderId" DROP NOT NULL,
  ADD COLUMN "customerId" INTEGER,
  ADD COLUMN "category" "PaymentCategory",
  ADD COLUMN "methodName" TEXT,
  ADD COLUMN "terminalId" TEXT,
  ADD COLUMN "terminalName" TEXT,
  ADD COLUMN "accountId" TEXT,
  ADD COLUMN "accountName" TEXT,
  ADD COLUMN "feePercent" DECIMAL(7,4),
  ADD COLUMN "feeFixed" DECIMAL(14,2),
  ADD COLUMN "feeRefundable" BOOLEAN,
  ADD COLUMN "fee" DECIMAL(14,2),
  ADD COLUMN "net" DECIMAL(14,2),
  ADD COLUMN "settlesOn" DATE;

-- Only what was recorded: the method. Fees, terminals and due dates of earlier payments stay unknown.
UPDATE "Payment" p SET "category" = m."category", "methodName" = m."name" FROM "PaymentMethod" m WHERE m."id" = p."method";
ALTER TABLE "Payment" ALTER COLUMN "category" SET NOT NULL, ALTER COLUMN "methodName" SET NOT NULL;

-- CreateIndex
CREATE INDEX "PaymentMethod_accountId_idx" ON "PaymentMethod"("accountId");

-- CreateIndex
CREATE INDEX "PaymentTerminal_accountId_idx" ON "PaymentTerminal"("accountId");

-- CreateIndex
CREATE INDEX "PaymentTerminalMethod_methodId_idx" ON "PaymentTerminalMethod"("methodId");

-- CreateIndex
CREATE INDEX "PaymentFee_methodId_terminalId_effectiveFrom_idx" ON "PaymentFee"("methodId", "terminalId", "effectiveFrom");

-- CreateIndex
CREATE INDEX "PaymentFee_terminalId_idx" ON "PaymentFee"("terminalId");

-- CreateIndex
CREATE INDEX "Settlement_accountId_idx" ON "Settlement"("accountId");

-- CreateIndex
CREATE INDEX "Settlement_receivedOn_idx" ON "Settlement"("receivedOn");

-- CreateIndex
CREATE INDEX "SettlementItem_paymentId_idx" ON "SettlementItem"("paymentId");

-- CreateIndex
CREATE INDEX "SettlementAdjustment_settlementId_idx" ON "SettlementAdjustment"("settlementId");

-- CreateIndex
CREATE INDEX "CreditEntry_customerId_id_idx" ON "CreditEntry"("customerId", "id");

-- CreateIndex
CREATE INDEX "CreditEntry_paymentId_idx" ON "CreditEntry"("paymentId");

-- CreateIndex
CREATE INDEX "Courtesy_orderId_idx" ON "Courtesy"("orderId");

-- CreateIndex
CREATE INDEX "Courtesy_createdAt_idx" ON "Courtesy"("createdAt");

-- CreateIndex
CREATE INDEX "Order_preferredMethod_idx" ON "Order"("preferredMethod");

-- CreateIndex
CREATE INDEX "OrderCorrection_method_idx" ON "OrderCorrection"("method");

-- CreateIndex
CREATE INDEX "Payment_method_idx" ON "Payment"("method");

-- CreateIndex
CREATE INDEX "Payment_terminalId_idx" ON "Payment"("terminalId");

-- CreateIndex
CREATE INDEX "Payment_accountId_idx" ON "Payment"("accountId");

-- CreateIndex
CREATE INDEX "Payment_customerId_idx" ON "Payment"("customerId");

-- CreateIndex
CREATE INDEX "Payment_settlesOn_idx" ON "Payment"("settlesOn");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_preferredMethod_fkey" FOREIGN KEY ("preferredMethod") REFERENCES "PaymentMethod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentMethod" ADD CONSTRAINT "PaymentMethod_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "PaymentAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTerminal" ADD CONSTRAINT "PaymentTerminal_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "PaymentAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTerminalMethod" ADD CONSTRAINT "PaymentTerminalMethod_terminalId_fkey" FOREIGN KEY ("terminalId") REFERENCES "PaymentTerminal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTerminalMethod" ADD CONSTRAINT "PaymentTerminalMethod_methodId_fkey" FOREIGN KEY ("methodId") REFERENCES "PaymentMethod"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentFee" ADD CONSTRAINT "PaymentFee_methodId_fkey" FOREIGN KEY ("methodId") REFERENCES "PaymentMethod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentFee" ADD CONSTRAINT "PaymentFee_terminalId_fkey" FOREIGN KEY ("terminalId") REFERENCES "PaymentTerminal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Settlement" ADD CONSTRAINT "Settlement_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "PaymentAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SettlementItem" ADD CONSTRAINT "SettlementItem_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "Settlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SettlementItem" ADD CONSTRAINT "SettlementItem_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SettlementAdjustment" ADD CONSTRAINT "SettlementAdjustment_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "Settlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditAccount" ADD CONSTRAINT "CreditAccount_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditEntry" ADD CONSTRAINT "CreditEntry_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "CreditAccount"("customerId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditEntry" ADD CONSTRAINT "CreditEntry_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Courtesy" ADD CONSTRAINT "Courtesy_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_method_fkey" FOREIGN KEY ("method") REFERENCES "PaymentMethod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_terminalId_fkey" FOREIGN KEY ("terminalId") REFERENCES "PaymentTerminal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "PaymentAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderCorrection" ADD CONSTRAINT "OrderCorrection_method_fkey" FOREIGN KEY ("method") REFERENCES "PaymentMethod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- One physical drawer has one cash method, and debts have one method, whatever managers create or rename.
ALTER TABLE "PaymentMethod" ADD CONSTRAINT "method_rules" CHECK (
  ("id" = 'cash') = ("category" = 'cash') AND ("id" = 'fiado') = ("category" = 'customerCredit') AND "id" <> 'prepaid'
  AND NOT ("active" AND "archivedAt" IS NOT NULL)
);
ALTER TABLE "Payment" ADD CONSTRAINT "valid_payment" CHECK (
  "amount" >= 0 AND "tendered" >= "amount" AND ("category" = 'cash' OR "tendered" = "amount")
  AND ("method" = 'cash') = ("category" = 'cash')
);
-- A Fiado repayment has a customer and no order. It can never be made with Fiado itself.
ALTER TABLE "Payment" ADD CONSTRAINT "payment_target" CHECK (
  num_nonnulls("orderId", "customerId") = 1 AND ("customerId" IS NULL OR "category" <> 'customerCredit')
);
ALTER TABLE "Payment" ADD CONSTRAINT "payment_fee" CHECK (
  num_nonnulls("fee", "net") IN (0, 2) AND ("fee" IS NULL OR ("fee" >= 0 AND "net" >= 0 AND "fee" + "net" = "amount"))
  AND ("settlesOn" IS NULL OR ("net" IS NOT NULL AND "category" NOT IN ('cash', 'customerCredit')))
);
ALTER TABLE "Delivery" ADD CONSTRAINT "delivery_amounts" CHECK (
  "fee" >= 0 AND ("tendered" IS NULL OR ("collection" = 'cash' AND "tendered" >= 0))
);
ALTER TABLE "PaymentFee" ADD CONSTRAINT "valid_fee" CHECK (
  "percent" BETWEEN 0 AND 100 AND "fixed" >= 0 AND "settlementDays" BETWEEN 0 AND 365 AND (NOT "inherits" OR "terminalId" IS NOT NULL)
);
-- The same money is never received twice from a provider.
CREATE UNIQUE INDEX "one_active_settlement" ON "SettlementItem" ("paymentId") WHERE "active";
ALTER TABLE "Settlement" ADD CONSTRAINT "valid_settlement" CHECK (
  "received" >= 0 AND num_nonnulls("canceledAt", "canceledBy", "cancelReason") IN (0, 3)
);
ALTER TABLE "SettlementAdjustment" ADD CONSTRAINT "valid_adjustment" CHECK ("amount" <> 0 AND length(btrim("reason")) BETWEEN 1 AND 240);
ALTER TABLE "CreditAccount" ADD CONSTRAINT "valid_credit" CHECK ("limit" >= 0 AND "dueDays" BETWEEN 0 AND 365);
ALTER TABLE "CreditEntry" ADD CONSTRAINT "valid_entry" CHECK (
  "amount" <> 0 AND CASE "kind" WHEN 'sale' THEN "amount" > 0 AND "paymentId" IS NOT NULL AND "dueOn" IS NOT NULL
    WHEN 'repayment' THEN "amount" < 0 AND "paymentId" IS NOT NULL
    WHEN 'refund' THEN "amount" < 0 AND "paymentId" IS NOT NULL
    WHEN 'reversal' THEN "paymentId" IS NOT NULL
    ELSE length(btrim("reason")) BETWEEN 1 AND 240 END
);
-- A payment enters the ledger once and leaves it once.
CREATE UNIQUE INDEX "one_credit_posting" ON "CreditEntry" ("paymentId") WHERE "kind" IN ('sale', 'repayment');
CREATE UNIQUE INDEX "one_credit_reversal" ON "CreditEntry" ("paymentId") WHERE "kind" = 'reversal';
ALTER TABLE "Courtesy" ADD CONSTRAINT "valid_courtesy" CHECK (
  "amount" > 0 AND length(btrim("reason")) BETWEEN 1 AND 240 AND num_nonnulls("revokedAt", "revokedBy", "revokeReason") IN (0, 3)
);
COMMIT;
