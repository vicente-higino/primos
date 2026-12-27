-- Charges sent to a card machine of a payment provider. Every machine starts without one, recorded by hand as before.
CREATE TYPE "MachineChargeState" AS ENUM ('creating', 'waiting', 'check', 'paid', 'refused', 'canceled', 'expired', 'failed');
ALTER TABLE "PaymentTerminal" ADD COLUMN "machineId" TEXT;
CREATE UNIQUE INDEX "PaymentTerminal_machineId_key" ON "PaymentTerminal"("machineId");
CREATE TABLE "MachineCharge" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "shiftId" INTEGER NOT NULL,
  "terminalId" TEXT NOT NULL,
  "machineId" TEXT NOT NULL,
  "method" TEXT NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "request" JSONB NOT NULL,
  "actor" TEXT NOT NULL,
  "deviceId" TEXT NOT NULL,
  "state" "MachineChargeState" NOT NULL DEFAULT 'creating',
  "externalId" TEXT,
  "cancelAsked" BOOLEAN NOT NULL DEFAULT false,
  "problem" TEXT,
  "resolvedBy" TEXT,
  "paymentId" INTEGER,
  "checkAt" TIMESTAMPTZ(3),
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMPTZ(3),
  CONSTRAINT "MachineCharge_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "machine_charge_amount" CHECK ("amount" > 0),
  CONSTRAINT "MachineCharge_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "MachineCharge_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "CashShift"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MachineCharge_terminalId_fkey" FOREIGN KEY ("terminalId") REFERENCES "PaymentTerminal"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MachineCharge_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MachineCharge_externalId_key" ON "MachineCharge"("externalId");
CREATE UNIQUE INDEX "MachineCharge_paymentId_key" ON "MachineCharge"("paymentId");
CREATE INDEX "MachineCharge_orderId_idx" ON "MachineCharge"("orderId");
CREATE INDEX "MachineCharge_shiftId_idx" ON "MachineCharge"("shiftId");
CREATE INDEX "MachineCharge_terminalId_idx" ON "MachineCharge"("terminalId");
CREATE INDEX "MachineCharge_checkAt_idx" ON "MachineCharge"("checkAt");
-- One open charge for each order and each machine, whatever two screens do at once.
CREATE UNIQUE INDEX "one_open_charge_per_order" ON "MachineCharge"("orderId") WHERE "state" IN ('creating', 'waiting', 'check');
CREATE UNIQUE INDEX "one_open_charge_per_machine" ON "MachineCharge"("machineId") WHERE "state" IN ('creating', 'waiting', 'check');
