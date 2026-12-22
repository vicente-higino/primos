CREATE TABLE "CashRequest" (
  "id" TEXT NOT NULL,
  "actor" TEXT NOT NULL,
  "deviceId" TEXT NOT NULL,
  "request" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CashRequest_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Payment" ADD COLUMN "replacesId" INTEGER;
CREATE UNIQUE INDEX "Payment_replacesId_key" ON "Payment"("replacesId");
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_replacesId_fkey" FOREIGN KEY ("replacesId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
