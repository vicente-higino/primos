-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN     "aiAfter" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "aiPause" TEXT;
