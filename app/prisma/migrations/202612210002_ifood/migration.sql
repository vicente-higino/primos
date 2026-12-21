-- CreateEnum
CREATE TYPE "MarketplaceState" AS ENUM ('placed', 'accepted', 'canceling', 'canceled', 'unreadable');

-- CreateEnum
CREATE TYPE "MarketplaceUpdateKind" AS ENUM ('confirm', 'ready', 'dispatch', 'cancel');

-- CreateEnum
CREATE TYPE "MarketplaceUpdateStatus" AS ENUM ('pending', 'sent', 'failed');

-- AlterTable
ALTER TABLE "Delivery" ADD COLUMN     "localizer" TEXT;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "onlinePaid" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "MarketplaceOrder" (
    "id" TEXT NOT NULL,
    "displayId" TEXT NOT NULL,
    "state" "MarketplaceState" NOT NULL DEFAULT 'placed',
    "details" JSONB,
    "deadline" TIMESTAMPTZ(3) NOT NULL,
    "issue" TEXT,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "orderId" TEXT,

    CONSTRAINT "MarketplaceOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketplaceEvent" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketplaceEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketplaceUpdate" (
    "id" SERIAL NOT NULL,
    "externalId" TEXT NOT NULL,
    "kind" "MarketplaceUpdateKind" NOT NULL,
    "reason" TEXT,
    "status" "MarketplaceUpdateStatus" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMPTZ(3),

    CONSTRAINT "MarketplaceUpdate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketplaceLink" (
    "code" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketplaceLink_pkey" PRIMARY KEY ("code")
);

-- CreateIndex
CREATE UNIQUE INDEX "MarketplaceOrder_orderId_key" ON "MarketplaceOrder"("orderId");

-- CreateIndex
CREATE INDEX "MarketplaceOrder_state_deadline_idx" ON "MarketplaceOrder"("state", "deadline");

-- CreateIndex
CREATE INDEX "MarketplaceOrder_receivedAt_idx" ON "MarketplaceOrder"("receivedAt");

-- CreateIndex
CREATE INDEX "MarketplaceUpdate_status_availableAt_idx" ON "MarketplaceUpdate"("status", "availableAt");

-- CreateIndex
CREATE UNIQUE INDEX "MarketplaceUpdate_externalId_kind_key" ON "MarketplaceUpdate"("externalId", "kind");

-- AddForeignKey
ALTER TABLE "MarketplaceOrder" ADD CONSTRAINT "MarketplaceOrder_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplaceUpdate" ADD CONSTRAINT "MarketplaceUpdate_externalId_fkey" FOREIGN KEY ("externalId") REFERENCES "MarketplaceOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

