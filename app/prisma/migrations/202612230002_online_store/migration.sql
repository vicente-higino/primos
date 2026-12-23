-- CreateEnum
CREATE TYPE "OnlineState" AS ENUM ('submitted', 'accepted', 'rejected', 'expired', 'canceled');

-- CreateTable
CREATE TABLE "StoreState" (
    "id" INTEGER NOT NULL,
    "draft" JSONB NOT NULL,
    "draftVersion" INTEGER NOT NULL DEFAULT 0,
    "published" INTEGER,
    "accepting" BOOLEAN NOT NULL DEFAULT false,
    "pause" TEXT,
    "pausedUntil" TIMESTAMPTZ(3),
    "extraPrep" INTEGER NOT NULL DEFAULT 0,
    "extraTravel" INTEGER NOT NULL DEFAULT 0,
    "manualUntil" TIMESTAMPTZ(3),
    "revision" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "StoreState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoreVersion" (
    "version" INTEGER NOT NULL,
    "config" JSONB NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoreVersion_pkey" PRIMARY KEY ("version")
);

-- CreateTable
CREATE TABLE "StoreImage" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "size" INTEGER NOT NULL,
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "StoreImage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoreImageFile" (
    "imageId" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "data" BYTEA NOT NULL,

    CONSTRAINT "StoreImageFile_pkey" PRIMARY KEY ("imageId","width")
);

-- CreateTable
CREATE TABLE "OnlineOrder" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "state" "OnlineState" NOT NULL DEFAULT 'submitted',
    "orderType" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "menuVersion" INTEGER NOT NULL,
    "storeVersion" INTEGER NOT NULL,
    "areaVersion" INTEGER NOT NULL DEFAULT 0,
    "slot" TIMESTAMPTZ(3),
    "promisedAt" TIMESTAMPTZ(3) NOT NULL,
    "deadline" TIMESTAMPTZ(3) NOT NULL,
    "issue" TEXT,
    "reason" TEXT,
    "message" TEXT,
    "note" TEXT,
    "cancelAskedAt" TIMESTAMPTZ(3),
    "orderId" TEXT,
    "accountId" INTEGER,
    "visitId" TEXT,
    "link" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMPTZ(3),
    "decidedBy" TEXT,

    CONSTRAINT "OnlineOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnlineEvent" (
    "id" SERIAL NOT NULL,
    "onlineId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "actor" TEXT NOT NULL,
    "deviceId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OnlineEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoreAccount" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "addresses" JSONB NOT NULL DEFAULT '[]',
    "favorites" JSONB NOT NULL DEFAULT '[]',
    "customerId" INTEGER,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMPTZ(3),

    CONSTRAINT "StoreAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StorePasskey" (
    "id" TEXT NOT NULL,
    "accountId" INTEGER NOT NULL,
    "publicKey" BYTEA NOT NULL,
    "counter" INTEGER NOT NULL,
    "transports" TEXT[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usedAt" TIMESTAMPTZ(3),

    CONSTRAINT "StorePasskey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoreSession" (
    "hash" TEXT NOT NULL,
    "accountId" INTEGER NOT NULL,
    "agent" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "StoreSession_pkey" PRIMARY KEY ("hash")
);

-- CreateTable
CREATE TABLE "StoreLinkCode" (
    "hash" TEXT NOT NULL,
    "customerId" INTEGER NOT NULL,
    "actor" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "usedAt" TIMESTAMPTZ(3),

    CONSTRAINT "StoreLinkCode_pkey" PRIMARY KEY ("hash")
);

-- CreateTable
CREATE TABLE "StoreTable" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "StoreTable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TableVisit" (
    "id" TEXT NOT NULL,
    "tableId" INTEGER NOT NULL,
    "pin" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "openedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "closedAt" TIMESTAMPTZ(3),
    "misses" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "TableVisit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TableCall" (
    "id" SERIAL NOT NULL,
    "visitId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "doneAt" TIMESTAMPTZ(3),
    "doneBy" TEXT,

    CONSTRAINT "TableCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoreLink" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "path" TEXT NOT NULL DEFAULT '/',
    "campaignId" INTEGER,
    "archivedAt" TIMESTAMPTZ(3),
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoreLink_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "StoreCount" (
    "day" DATE NOT NULL,
    "hour" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL DEFAULT '',
    "link" TEXT NOT NULL DEFAULT '',
    "count" INTEGER NOT NULL,

    CONSTRAINT "StoreCount_pkey" PRIMARY KEY ("day","hour","kind","key","link")
);

-- CreateTable
CREATE TABLE "OrderFeedback" (
    "onlineId" TEXT NOT NULL,
    "overall" INTEGER NOT NULL,
    "food" INTEGER,
    "delivery" INTEGER,
    "packaging" INTEGER,
    "service" INTEGER,
    "comment" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMPTZ(3),
    "reviewedBy" TEXT,

    CONSTRAINT "OrderFeedback_pkey" PRIMARY KEY ("onlineId")
);

-- CreateIndex
CREATE UNIQUE INDEX "OnlineOrder_tokenHash_key" ON "OnlineOrder"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "OnlineOrder_orderId_key" ON "OnlineOrder"("orderId");

-- CreateIndex
CREATE INDEX "OnlineOrder_state_deadline_idx" ON "OnlineOrder"("state", "deadline");

-- CreateIndex
CREATE INDEX "OnlineOrder_slot_idx" ON "OnlineOrder"("slot");

-- CreateIndex
CREATE INDEX "OnlineOrder_createdAt_idx" ON "OnlineOrder"("createdAt");

-- CreateIndex
CREATE INDEX "OnlineOrder_accountId_idx" ON "OnlineOrder"("accountId");

-- CreateIndex
CREATE INDEX "OnlineOrder_visitId_idx" ON "OnlineOrder"("visitId");

-- CreateIndex
CREATE INDEX "OnlineEvent_onlineId_idx" ON "OnlineEvent"("onlineId");

-- CreateIndex
CREATE UNIQUE INDEX "StoreAccount_customerId_key" ON "StoreAccount"("customerId");

-- CreateIndex
CREATE INDEX "StorePasskey_accountId_idx" ON "StorePasskey"("accountId");

-- CreateIndex
CREATE INDEX "StoreSession_accountId_idx" ON "StoreSession"("accountId");

-- CreateIndex
CREATE INDEX "StoreLinkCode_customerId_idx" ON "StoreLinkCode"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "StoreTable_name_key" ON "StoreTable"("name");

-- CreateIndex
CREATE UNIQUE INDEX "StoreTable_code_key" ON "StoreTable"("code");

-- CreateIndex
CREATE INDEX "TableVisit_tableId_closedAt_idx" ON "TableVisit"("tableId", "closedAt");

-- CreateIndex
CREATE INDEX "TableCall_visitId_idx" ON "TableCall"("visitId");

-- CreateIndex
CREATE INDEX "TableCall_doneAt_idx" ON "TableCall"("doneAt");

-- CreateIndex
CREATE INDEX "OrderFeedback_createdAt_idx" ON "OrderFeedback"("createdAt");

-- AddForeignKey
ALTER TABLE "StoreImageFile" ADD CONSTRAINT "StoreImageFile_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES "StoreImage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineOrder" ADD CONSTRAINT "OnlineOrder_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineOrder" ADD CONSTRAINT "OnlineOrder_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "StoreAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineOrder" ADD CONSTRAINT "OnlineOrder_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "TableVisit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineEvent" ADD CONSTRAINT "OnlineEvent_onlineId_fkey" FOREIGN KEY ("onlineId") REFERENCES "OnlineOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreAccount" ADD CONSTRAINT "StoreAccount_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorePasskey" ADD CONSTRAINT "StorePasskey_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "StoreAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreSession" ADD CONSTRAINT "StoreSession_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "StoreAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreLinkCode" ADD CONSTRAINT "StoreLinkCode_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TableVisit" ADD CONSTRAINT "TableVisit_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "StoreTable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TableCall" ADD CONSTRAINT "TableCall_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "TableVisit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderFeedback" ADD CONSTRAINT "OrderFeedback_onlineId_fkey" FOREIGN KEY ("onlineId") REFERENCES "OnlineOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- One row, empty and closed. The server fills the draft from what the restaurant already has.
INSERT INTO "StoreState" ("id", "draft") VALUES (1, '{}');
