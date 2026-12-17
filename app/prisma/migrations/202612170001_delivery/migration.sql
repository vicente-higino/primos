BEGIN;

-- CreateEnum
CREATE TYPE "DispatchState" AS ENUM ('waiting', 'assigned', 'dispatched', 'failed', 'returned', 'delivered');

-- CreateEnum
CREATE TYPE "Collection" AS ENUM ('prepaid', 'cash', 'pix', 'card');

-- CreateTable
CREATE TABLE "Courier" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Courier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Delivery" (
    "orderId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "fee" DECIMAL(14,2) NOT NULL,
    "arrival" TIMESTAMPTZ(3) NOT NULL,
    "collection" "Collection" NOT NULL,
    "tendered" DECIMAL(14,2),
    "state" "DispatchState" NOT NULL DEFAULT 'waiting',
    "version" INTEGER NOT NULL DEFAULT 0,
    "courierId" INTEGER,

    CONSTRAINT "Delivery_pkey" PRIMARY KEY ("orderId")
);

-- CreateTable
CREATE TABLE "DeliveryEvent" (
    "id" SERIAL NOT NULL,
    "orderId" TEXT NOT NULL,
    "courierId" INTEGER,
    "state" "DispatchState" NOT NULL,
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeliveryEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Courier_name_key" ON "Courier"("name");

-- CreateIndex
CREATE INDEX "Delivery_courierId_state_idx" ON "Delivery"("courierId", "state");

-- CreateIndex
CREATE INDEX "DeliveryEvent_orderId_id_idx" ON "DeliveryEvent"("orderId", "id");

-- CreateIndex
CREATE INDEX "DeliveryEvent_courierId_idx" ON "DeliveryEvent"("courierId");

-- AddForeignKey
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_courierId_fkey" FOREIGN KEY ("courierId") REFERENCES "Courier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryEvent" ADD CONSTRAINT "DeliveryEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Delivery"("orderId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryEvent" ADD CONSTRAINT "DeliveryEvent_courierId_fkey" FOREIGN KEY ("courierId") REFERENCES "Courier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Delivery" ADD CONSTRAINT "delivery_amounts" CHECK (
  "fee" >= 0 AND ("tendered" IS NULL OR ("collection" = 'cash' AND "tendered" >= 0))
);
ALTER TABLE "Delivery" ADD CONSTRAINT "delivery_assignment" CHECK (
  ("state" = 'waiting') = ("courierId" IS NULL)
);

COMMIT;
