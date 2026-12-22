-- Unfinished orders of one employee on one screen. The id becomes the order's id when it is sent.
CREATE TABLE "OrderDraft" (
  "id" TEXT NOT NULL,
  "deviceId" TEXT NOT NULL,
  "login" TEXT NOT NULL,
  "holder" TEXT NOT NULL,
  "seq" INTEGER NOT NULL,
  "sale" JSONB NOT NULL,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OrderDraft_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OrderDraft_deviceId_login_idx" ON "OrderDraft"("deviceId", "login");
CREATE INDEX "OrderDraft_login_idx" ON "OrderDraft"("login");
CREATE INDEX "OrderDraft_updatedAt_idx" ON "OrderDraft"("updatedAt");
ALTER TABLE "OrderDraft" ADD CONSTRAINT "OrderDraft_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderDraft" ADD CONSTRAINT "OrderDraft_login_fkey" FOREIGN KEY ("login") REFERENCES "Staff"("login") ON DELETE CASCADE ON UPDATE CASCADE;
