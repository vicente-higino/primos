-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN     "consent" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "nextOutcome" TEXT NOT NULL DEFAULT 'sent',
ADD COLUMN     "noticesEnabled" TEXT[] DEFAULT ARRAY['confirmed', 'ready', 'departed', 'canceled']::TEXT[];

-- CreateTable
CREATE TABLE "ChatNotice" (
    "id" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "reason" TEXT,
    "due" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatNotice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ChatNotice_key_key" ON "ChatNotice"("key");

-- CreateIndex
CREATE INDEX "ChatNotice_due_id_idx" ON "ChatNotice"("due", "id");

-- CreateIndex
CREATE INDEX "ChatNotice_conversationId_id_idx" ON "ChatNotice"("conversationId", "id");

-- CreateIndex
CREATE INDEX "ChatNotice_orderId_idx" ON "ChatNotice"("orderId");

-- AddForeignKey
ALTER TABLE "ChatNotice" ADD CONSTRAINT "ChatNotice_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatNotice" ADD CONSTRAINT "ChatNotice_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
