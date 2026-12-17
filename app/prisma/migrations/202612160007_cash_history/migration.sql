BEGIN;

-- CreateEnum
CREATE TYPE "MovementKind" AS ENUM ('withdrawal', 'deposit');

-- AlterTable
ALTER TABLE "Payment" DROP CONSTRAINT "Payment_pkey",
ADD COLUMN     "id" SERIAL NOT NULL,
ADD COLUMN     "reversalDevice" TEXT,
ADD COLUMN     "reversalReason" TEXT,
ADD COLUMN     "reversedAt" TIMESTAMPTZ(3),
ADD COLUMN     "reversedBy" TEXT,
ADD CONSTRAINT "Payment_pkey" PRIMARY KEY ("id");

-- CreateTable
CREATE TABLE "CashMovement" (
    "id" SERIAL NOT NULL,
    "shiftId" INTEGER NOT NULL,
    "kind" "MovementKind" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CashMovement_actor_idx" ON "CashMovement"("actor");

-- CreateIndex
CREATE INDEX "CashMovement_shiftId_idx" ON "CashMovement"("shiftId");

-- CreateIndex
CREATE INDEX "Payment_reversedBy_idx" ON "Payment"("reversedBy");

-- CreateIndex
CREATE INDEX "Payment_orderId_idx" ON "Payment"("orderId");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_reversedBy_fkey" FOREIGN KEY ("reversedBy") REFERENCES "Staff"("login") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "CashShift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_actor_fkey" FOREIGN KEY ("actor") REFERENCES "Staff"("login") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Keep every receipt while enforcing a single effective payment per order.
CREATE UNIQUE INDEX "one_active_payment" ON "Payment" ("orderId") WHERE "reversedAt" IS NULL;
ALTER TABLE "Payment" ADD CONSTRAINT "complete_reversal" CHECK (
    num_nonnulls("reversedAt", "reversedBy", "reversalReason", "reversalDevice") IN (0, 4)
    AND length(btrim("reversalReason")) BETWEEN 1 AND 240
);
ALTER TABLE "CashMovement" ADD CONSTRAINT "valid_movement" CHECK (
    "amount" > 0 AND length(btrim("reason")) BETWEEN 1 AND 240
);
COMMIT;
