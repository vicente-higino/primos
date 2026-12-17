-- AlterTable
ALTER TABLE "Delivery" ADD COLUMN     "areaId" TEXT,
ADD COLUMN     "areaName" TEXT,
ADD COLUMN     "areaVersion" INTEGER,
ADD COLUMN     "estimatedMinutes" INTEGER,
ADD COLUMN     "latitude" DOUBLE PRECISION,
ADD COLUMN     "longitude" DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "DeliveryPlan" (
    "version" INTEGER NOT NULL,
    "feeCents" INTEGER NOT NULL,
    "minutes" INTEGER NOT NULL,
    "areas" JSONB NOT NULL,
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeliveryPlan_pkey" PRIMARY KEY ("version")
);
