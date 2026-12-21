-- CreateEnum
CREATE TYPE "MarketplaceDisputeState" AS ENUM ('open', 'accepting', 'rejecting', 'accepted', 'rejected');

-- AlterEnum
ALTER TYPE "MarketplaceState" ADD VALUE 'reopened';

-- AlterEnum
ALTER TYPE "MarketplaceUpdateKind" ADD VALUE 'acceptDispute';
ALTER TYPE "MarketplaceUpdateKind" ADD VALUE 'rejectDispute';

-- DropIndex
DROP INDEX "MarketplaceUpdate_externalId_kind_key";

-- AlterTable
ALTER TABLE "MarketplaceOrder" ADD COLUMN     "changed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "MarketplaceUpdate" ADD COLUMN     "ref" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "heldUntil" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "MarketplaceDispute" (
    "id" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "deadline" TIMESTAMPTZ(3) NOT NULL,
    "cancelsOnTimeout" BOOLEAN NOT NULL,
    "state" "MarketplaceDisputeState" NOT NULL DEFAULT 'open',
    "actor" TEXT,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketplaceDispute_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MarketplaceDispute_externalId_idx" ON "MarketplaceDispute"("externalId");

-- CreateIndex
CREATE INDEX "MarketplaceDispute_state_deadline_idx" ON "MarketplaceDispute"("state", "deadline");

-- CreateIndex
CREATE UNIQUE INDEX "MarketplaceUpdate_externalId_kind_ref_key" ON "MarketplaceUpdate"("externalId", "kind", "ref");

-- CreateIndex
CREATE INDEX "Order_heldUntil_idx" ON "Order"("heldUntil");

-- AddForeignKey
ALTER TABLE "MarketplaceDispute" ADD CONSTRAINT "MarketplaceDispute_externalId_fkey" FOREIGN KEY ("externalId") REFERENCES "MarketplaceOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
