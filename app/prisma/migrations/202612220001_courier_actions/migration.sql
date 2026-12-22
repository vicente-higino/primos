-- One row per delivery step a courier's phone sent with its own id, written in the same transaction as the step.
-- A phone that lost the answer sends the same id again and gets this result instead of a second step.
CREATE TABLE "CourierAction" (
  "id" UUID NOT NULL,
  "orderId" TEXT NOT NULL,
  "login" TEXT NOT NULL,
  "deviceId" TEXT NOT NULL,
  "request" TEXT NOT NULL,
  "state" "DispatchState" NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CourierAction_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CourierAction_orderId_idx" ON "CourierAction"("orderId");
ALTER TABLE "CourierAction" ADD CONSTRAINT "CourierAction_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Delivery"("orderId") ON DELETE CASCADE ON UPDATE CASCADE;
