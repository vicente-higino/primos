BEGIN;

-- CreateEnum
CREATE TYPE "StaffRole" AS ENUM ('manager', 'cashier', 'attendant', 'kitchen');

-- CreateEnum
CREATE TYPE "Method" AS ENUM ('cash', 'pix', 'card');

-- AlterTable
ALTER TABLE "OrderEvent" ADD COLUMN     "actor" TEXT,
ADD COLUMN     "deviceId" TEXT;

-- AlterTable
ALTER TABLE "StationTaskEvent" ADD COLUMN     "actor" TEXT,
ADD COLUMN     "deviceId" TEXT;

-- CreateTable
CREATE TABLE "Staff" (
    "login" TEXT NOT NULL,
    "role" "StaffRole" NOT NULL,
    "secretHash" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Staff_pkey" PRIMARY KEY ("login")
);

-- CreateTable
CREATE TABLE "StaffSession" (
    "hash" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "login" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "StaffSession_pkey" PRIMARY KEY ("hash")
);

-- CreateTable
CREATE TABLE "CashShift" (
    "id" SERIAL NOT NULL,
    "openedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "openedBy" TEXT NOT NULL,
    "opening" DECIMAL(14,2) NOT NULL,
    "closedAt" TIMESTAMPTZ(3),
    "closedBy" TEXT,
    "counted" DECIMAL(14,2),
    "expected" DECIMAL(16,2),

    CONSTRAINT "CashShift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "orderId" TEXT NOT NULL,
    "shiftId" INTEGER NOT NULL,
    "method" "Method" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "tendered" DECIMAL(14,2) NOT NULL,
    "paidAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deviceId" TEXT NOT NULL,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("orderId")
);

-- CreateIndex
CREATE INDEX "StaffSession_deviceId_idx" ON "StaffSession"("deviceId");

-- CreateIndex
CREATE INDEX "StaffSession_login_idx" ON "StaffSession"("login");

-- CreateIndex
CREATE INDEX "StaffSession_expiresAt_idx" ON "StaffSession"("expiresAt");

-- CreateIndex
CREATE INDEX "CashShift_openedBy_idx" ON "CashShift"("openedBy");

-- CreateIndex
CREATE INDEX "CashShift_closedBy_idx" ON "CashShift"("closedBy");

-- CreateIndex
CREATE INDEX "Payment_shiftId_idx" ON "Payment"("shiftId");

-- AddForeignKey
ALTER TABLE "StaffSession" ADD CONSTRAINT "StaffSession_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffSession" ADD CONSTRAINT "StaffSession_login_fkey" FOREIGN KEY ("login") REFERENCES "Staff"("login") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashShift" ADD CONSTRAINT "CashShift_openedBy_fkey" FOREIGN KEY ("openedBy") REFERENCES "Staff"("login") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashShift" ADD CONSTRAINT "CashShift_closedBy_fkey" FOREIGN KEY ("closedBy") REFERENCES "Staff"("login") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "CashShift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A single physical drawer, including simultaneous opens on separate devices.
CREATE UNIQUE INDEX "single_open_shift" ON "CashShift" ((1)) WHERE "closedAt" IS NULL;
ALTER TABLE "CashShift" ADD CONSTRAINT "valid_shift" CHECK (
    "opening" >= 0 AND (
      ("closedAt" IS NULL AND "closedBy" IS NULL AND "counted" IS NULL AND "expected" IS NULL)
      OR ("closedAt" IS NOT NULL AND "closedBy" IS NOT NULL AND "counted" IS NOT NULL
        AND "counted" >= 0 AND "expected" IS NOT NULL AND "expected" >= 0)
    )
);
ALTER TABLE "Payment" ADD CONSTRAINT "valid_payment" CHECK (
    "amount" >= 0 AND "tendered" >= "amount" AND ("method" = 'cash' OR "tendered" = "amount")
);

COMMIT;
