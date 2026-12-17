-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "canceledAt" TIMESTAMPTZ(3),
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "OrderLine" ADD COLUMN     "choices" JSONB;

-- AlterTable
ALTER TABLE "StationTask" ADD COLUMN     "active" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "OrderCorrection" (
    "id" SERIAL NOT NULL,
    "orderId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "before" JSONB NOT NULL,
    "beforeTotal" DECIMAL(14,2) NOT NULL,
    "afterTotal" DECIMAL(14,2) NOT NULL,
    "refund" DECIMAL(14,2) NOT NULL,
    "method" "Method",
    "paymentId" INTEGER,
    "shiftId" INTEGER,

    CONSTRAINT "OrderCorrection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderCorrection_paymentId_idx" ON "OrderCorrection"("paymentId");

-- CreateIndex
CREATE INDEX "OrderCorrection_shiftId_idx" ON "OrderCorrection"("shiftId");

-- CreateIndex
CREATE INDEX "OrderCorrection_createdAt_idx" ON "OrderCorrection"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "OrderCorrection_orderId_revision_key" ON "OrderCorrection"("orderId", "revision");

-- AddForeignKey
ALTER TABLE "OrderCorrection" ADD CONSTRAINT "OrderCorrection_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderCorrection" ADD CONSTRAINT "OrderCorrection_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderCorrection" ADD CONSTRAINT "OrderCorrection_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "CashShift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
