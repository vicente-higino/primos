BEGIN;

-- Milestone 40: personal approval PINs and the approver recorded on corrections. Additive only.
-- AlterTable
ALTER TABLE "Staff" ADD COLUMN     "approvalPinHash" TEXT,
ADD COLUMN     "pinFailures" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "pinLockedUntil" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "OrderCorrection" ADD COLUMN     "approvedBy" TEXT;

COMMIT;
