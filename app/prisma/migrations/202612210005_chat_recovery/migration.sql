-- CreateEnum
CREATE TYPE "ChatMode" AS ENUM ('manual', 'automatic', 'waiting', 'human');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "MessageOrigin" ADD VALUE 'companion';
ALTER TYPE "MessageOrigin" ADD VALUE 'web';
ALTER TYPE "MessageOrigin" ADD VALUE 'bot';

-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN     "assignee" TEXT,
ADD COLUMN     "disconnected" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "mode" "ChatMode" NOT NULL DEFAULT 'manual',
ADD COLUMN     "replyAt" TIMESTAMPTZ(3),
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ChatMessage" ADD COLUMN     "deferred" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'text';

-- CreateTable
CREATE TABLE "ChatAudit" (
    "id" SERIAL NOT NULL,
    "conversationId" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ChatAudit_conversationId_id_idx" ON "ChatAudit"("conversationId", "id");

-- AddForeignKey
ALTER TABLE "ChatAudit" ADD CONSTRAINT "ChatAudit_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
