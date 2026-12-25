-- Browsers that asked to be told when an online order changes. Rows go away with the order's end.
CREATE TABLE "StorePush" (
  "id" SERIAL NOT NULL,
  "onlineId" TEXT NOT NULL,
  "endpoint" TEXT NOT NULL,
  "p256dh" TEXT NOT NULL,
  "auth" TEXT NOT NULL,
  "stage" TEXT NOT NULL DEFAULT '',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "retryAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StorePush_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StorePush_onlineId_endpoint_key" ON "StorePush"("onlineId", "endpoint");
CREATE INDEX "StorePush_endpoint_idx" ON "StorePush"("endpoint");
ALTER TABLE "StorePush" ADD CONSTRAINT "StorePush_onlineId_fkey" FOREIGN KEY ("onlineId") REFERENCES "OnlineOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
