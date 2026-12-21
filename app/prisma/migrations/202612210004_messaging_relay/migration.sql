-- CreateTable
CREATE TABLE "RelayPacket" (
    "sequence" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "receipt" TEXT NOT NULL,
    "payload" BYTEA NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "RelayPacket_pkey" PRIMARY KEY ("sequence")
);

-- CreateTable
CREATE TABLE "MessagingReceipt" (
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "detail" TEXT,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MessagingReceipt_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "RelayPacket_key_key" ON "RelayPacket"("key");

-- CreateIndex
CREATE UNIQUE INDEX "RelayPacket_receipt_key" ON "RelayPacket"("receipt");

-- CreateIndex
CREATE INDEX "RelayPacket_createdAt_idx" ON "RelayPacket"("createdAt");

-- CreateIndex
CREATE INDEX "MessagingReceipt_occurredAt_idx" ON "MessagingReceipt"("occurredAt");
