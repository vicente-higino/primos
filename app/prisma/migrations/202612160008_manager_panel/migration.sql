BEGIN;

-- AlterTable
ALTER TABLE "StaffSession" ADD COLUMN     "id" SERIAL NOT NULL;

-- CreateTable
CREATE TABLE "ManagementEvent" (
    "id" SERIAL NOT NULL,
    "actor" TEXT NOT NULL,
    "deviceId" TEXT,
    "action" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ManagementEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StaffSession_id_key" ON "StaffSession"("id");

-- CreateIndex
CREATE INDEX "Payment_paidAt_idx" ON "Payment"("paidAt");

COMMIT;
