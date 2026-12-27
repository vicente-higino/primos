-- WhatsApp with real customers: conversations, summaries, what is sent and what the model costs. Off by default.
-- CreateEnum
CREATE TYPE "WaChatState" AS ENUM ('agent', 'waiting', 'human');

-- CreateTable
CREATE TABLE "WaState" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "stopped" BOOLEAN NOT NULL DEFAULT false,
    "stoppedBy" TEXT NOT NULL DEFAULT '',
    "stoppedAt" TIMESTAMPTZ(3),
    "pulledAt" TIMESTAMPTZ(3),
    "pullProblem" TEXT NOT NULL DEFAULT '',
    "sendProblem" TEXT NOT NULL DEFAULT '',
    "sendProblemAt" TIMESTAMPTZ(3),
    "aiProblem" TEXT NOT NULL DEFAULT '',
    "aiProblemAt" TIMESTAMPTZ(3),
    "account" TEXT NOT NULL DEFAULT '',
    "quality" TEXT NOT NULL DEFAULT '',
    "pending" INTEGER NOT NULL DEFAULT 0,
    "stalled" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "WaState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaChat" (
    "id" SERIAL NOT NULL,
    "account" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "state" "WaChatState" NOT NULL DEFAULT 'agent',
    "reason" TEXT NOT NULL DEFAULT '',
    "assignee" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "consentAt" TIMESTAMPTZ(3),
    "withdrawnAt" TIMESTAMPTZ(3),
    "cart" JSONB,
    "misses" INTEGER NOT NULL DEFAULT 0,
    "leaseId" TEXT,
    "leaseUntil" TIMESTAMPTZ(3),
    "inboundAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaChat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaMessage" (
    "id" SERIAL NOT NULL,
    "chatId" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'text',
    "body" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "handledAt" TIMESTAMPTZ(3),

    CONSTRAINT "WaMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaQuote" (
    "id" TEXT NOT NULL,
    "chatId" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "cart" JSONB NOT NULL,
    "summary" TEXT NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'open',
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "orderId" TEXT,

    CONSTRAINT "WaQuote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaOutbound" (
    "id" SERIAL NOT NULL,
    "chatId" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'queued',
    "actor" TEXT NOT NULL DEFAULT '',
    "providerId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "problem" TEXT NOT NULL DEFAULT '',
    "due" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "firstTryAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "WaOutbound_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaUsage" (
    "id" SERIAL NOT NULL,
    "month" TEXT NOT NULL,
    "chatId" INTEGER,
    "microUsd" INTEGER NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'reserved',
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaReceipt" (
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaReceipt_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "WaAudit" (
    "id" SERIAL NOT NULL,
    "chatId" INTEGER NOT NULL,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WaChat_state_inboundAt_idx" ON "WaChat"("state", "inboundAt");

-- CreateIndex
CREATE UNIQUE INDEX "WaChat_account_phone_key" ON "WaChat"("account", "phone");

-- CreateIndex
CREATE UNIQUE INDEX "WaMessage_key_key" ON "WaMessage"("key");

-- CreateIndex
CREATE INDEX "WaMessage_chatId_id_idx" ON "WaMessage"("chatId", "id");

-- CreateIndex
CREATE INDEX "WaMessage_handledAt_chatId_idx" ON "WaMessage"("handledAt", "chatId");

-- CreateIndex
CREATE INDEX "WaMessage_createdAt_idx" ON "WaMessage"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "WaQuote_orderId_key" ON "WaQuote"("orderId");

-- CreateIndex
CREATE INDEX "WaQuote_chatId_state_idx" ON "WaQuote"("chatId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "WaOutbound_key_key" ON "WaOutbound"("key");

-- CreateIndex
CREATE UNIQUE INDEX "WaOutbound_providerId_key" ON "WaOutbound"("providerId");

-- CreateIndex
CREATE INDEX "WaOutbound_state_due_idx" ON "WaOutbound"("state", "due");

-- CreateIndex
CREATE INDEX "WaOutbound_chatId_id_idx" ON "WaOutbound"("chatId", "id");

-- CreateIndex
CREATE INDEX "WaOutbound_createdAt_idx" ON "WaOutbound"("createdAt");

-- CreateIndex
CREATE INDEX "WaUsage_month_idx" ON "WaUsage"("month");

-- CreateIndex
CREATE INDEX "WaUsage_chatId_createdAt_idx" ON "WaUsage"("chatId", "createdAt");

-- CreateIndex
CREATE INDEX "WaReceipt_createdAt_idx" ON "WaReceipt"("createdAt");

-- CreateIndex
CREATE INDEX "WaAudit_chatId_id_idx" ON "WaAudit"("chatId", "id");

-- AddForeignKey
ALTER TABLE "WaMessage" ADD CONSTRAINT "WaMessage_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "WaChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaQuote" ADD CONSTRAINT "WaQuote_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "WaChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaQuote" ADD CONSTRAINT "WaQuote_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaOutbound" ADD CONSTRAINT "WaOutbound_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "WaChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaAudit" ADD CONSTRAINT "WaAudit_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "WaChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;
INSERT INTO "WaState" ("id") VALUES (1);
