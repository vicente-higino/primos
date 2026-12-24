-- A card is paid before the restaurant sees the request, so a charge belongs to the request and gets its order on acceptance.
ALTER TYPE "OnlineState" ADD VALUE IF NOT EXISTS 'paying';
ALTER TABLE "PixCharge" ADD COLUMN "onlineId" TEXT, ALTER COLUMN "orderId" DROP NOT NULL;
UPDATE "PixCharge" c SET "onlineId" = o.id FROM "OnlineOrder" o WHERE o."orderId" = c."orderId";
ALTER TABLE "PixCharge" ALTER COLUMN "onlineId" SET NOT NULL;
CREATE INDEX "PixCharge_onlineId_idx" ON "PixCharge"("onlineId");
ALTER TABLE "PixCharge" ADD CONSTRAINT "PixCharge_onlineId_fkey" FOREIGN KEY ("onlineId") REFERENCES "OnlineOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
