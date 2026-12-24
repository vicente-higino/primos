-- Pix charged through a payment provider: each code, and each refund a person approved. A payment the provider confirmed
-- belongs to no shift, so it never enters a drawer count.
-- CreateEnum
CREATE TYPE "PixChargeState" AS ENUM ('creating', 'waiting', 'confirmed', 'refused', 'canceled', 'expired', 'failed');

-- CreateEnum
CREATE TYPE "PixRefundState" AS ENUM ('pending', 'confirmed', 'refused', 'review', 'manual');

-- AlterTable
ALTER TABLE "Payment" ALTER COLUMN "shiftId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "PixCharge" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "externalId" TEXT,
    "externalPayment" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "state" "PixChargeState" NOT NULL DEFAULT 'creating',
    "payload" TEXT,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "confirmedAt" TIMESTAMPTZ(3),
    "cancelAsked" BOOLEAN NOT NULL DEFAULT false,
    "checkAt" TIMESTAMPTZ(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "paymentId" INTEGER,
    "problem" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PixCharge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PixRefund" (
    "id" SERIAL NOT NULL,
    "chargeId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "state" "PixRefundState" NOT NULL DEFAULT 'pending',
    "correctionId" INTEGER,
    "approvedBy" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "checkAt" TIMESTAMPTZ(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(3),

    CONSTRAINT "PixRefund_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PixCharge_externalId_key" ON "PixCharge"("externalId");

-- CreateIndex
CREATE UNIQUE INDEX "PixCharge_paymentId_key" ON "PixCharge"("paymentId");

-- CreateIndex
CREATE INDEX "PixCharge_orderId_idx" ON "PixCharge"("orderId");

-- CreateIndex
CREATE INDEX "PixCharge_checkAt_idx" ON "PixCharge"("checkAt");

-- CreateIndex
CREATE UNIQUE INDEX "PixRefund_key_key" ON "PixRefund"("key");

-- CreateIndex
CREATE UNIQUE INDEX "PixRefund_correctionId_key" ON "PixRefund"("correctionId");

-- CreateIndex
CREATE INDEX "PixRefund_chargeId_idx" ON "PixRefund"("chargeId");

-- CreateIndex
CREATE INDEX "PixRefund_checkAt_idx" ON "PixRefund"("checkAt");

-- AddForeignKey
ALTER TABLE "PixCharge" ADD CONSTRAINT "PixCharge_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PixCharge" ADD CONSTRAINT "PixCharge_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PixRefund" ADD CONSTRAINT "PixRefund_chargeId_fkey" FOREIGN KEY ("chargeId") REFERENCES "PixCharge"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PixRefund" ADD CONSTRAINT "PixRefund_correctionId_fkey" FOREIGN KEY ("correctionId") REFERENCES "OrderCorrection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

