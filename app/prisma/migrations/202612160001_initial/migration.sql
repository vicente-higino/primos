-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('new', 'preparing', 'ready', 'completed');

-- CreateEnum
CREATE TYPE "Source" AS ENUM ('Counter', 'WhatsApp', 'iFood', 'Kiosk', 'Phone');

-- CreateEnum
CREATE TYPE "Station" AS ENUM ('Grill', 'Fryer', 'Drinks', 'Packing');

-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('pending', 'preparing', 'ready');

-- CreateTable
CREATE TABLE "Device" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceState" (
    "id" INTEGER NOT NULL,
    "lastNumber" INTEGER NOT NULL,
    "origin" TEXT NOT NULL,

    CONSTRAINT "ServiceState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Order" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "source" "Source" NOT NULL,
    "customer" TEXT NOT NULL,
    "orderType" TEXT NOT NULL,
    "status" "OrderStatus" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,
    "promisedAt" TIMESTAMPTZ(3) NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderLine" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "notes" TEXT,
    "stations" "Station"[],

    CONSTRAINT "OrderLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderEvent" (
    "id" SERIAL NOT NULL,
    "orderId" TEXT NOT NULL,
    "fromStatus" "OrderStatus",
    "toStatus" "OrderStatus" NOT NULL,
    "changedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StationTask" (
    "orderId" TEXT NOT NULL,
    "station" "Station" NOT NULL,
    "status" "TaskStatus" NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "StationTask_pkey" PRIMARY KEY ("orderId","station")
);

-- CreateTable
CREATE TABLE "StationTaskEvent" (
    "id" SERIAL NOT NULL,
    "orderId" TEXT NOT NULL,
    "station" "Station" NOT NULL,
    "fromStatus" "TaskStatus",
    "toStatus" "TaskStatus" NOT NULL,
    "changedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StationTaskEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Device_tokenHash_key" ON "Device"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "Order_number_key" ON "Order"("number");

-- CreateIndex
CREATE INDEX "Order_createdAt_idx" ON "Order"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "OrderLine_orderId_position_key" ON "OrderLine"("orderId", "position");

-- CreateIndex
CREATE INDEX "OrderEvent_orderId_id_idx" ON "OrderEvent"("orderId", "id");

-- CreateIndex
CREATE INDEX "StationTask_station_status_updatedAt_idx" ON "StationTask"("station", "status", "updatedAt");

-- CreateIndex
CREATE INDEX "StationTaskEvent_orderId_station_id_idx" ON "StationTaskEvent"("orderId", "station", "id");

-- AddForeignKey
ALTER TABLE "OrderLine" ADD CONSTRAINT "OrderLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderEvent" ADD CONSTRAINT "OrderEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StationTask" ADD CONSTRAINT "StationTask_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StationTaskEvent" ADD CONSTRAINT "StationTaskEvent_orderId_station_fkey" FOREIGN KEY ("orderId", "station") REFERENCES "StationTask"("orderId", "station") ON DELETE CASCADE ON UPDATE CASCADE;
-- Preserve the prototype's quantity and amount constraints.
ALTER TABLE "Order" ADD CONSTRAINT positive_total CHECK ("total" >= 0);
ALTER TABLE "OrderLine" ADD CONSTRAINT positive_quantity CHECK ("quantity" > 0);
