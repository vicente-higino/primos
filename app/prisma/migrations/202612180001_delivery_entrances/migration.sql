-- AlterTable
ALTER TABLE "Delivery" ADD COLUMN     "addressParts" JSONB;

-- CreateTable
CREATE TABLE "DeliveryEntrance" (
    "id" SERIAL NOT NULL,
    "addressKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeliveryEntrance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DeliveryEntrance_addressKey_label_id_idx" ON "DeliveryEntrance"("addressKey", "label", "id");
