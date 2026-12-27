-- Contacts the agent never answers, such as suppliers and family. Their messages are not kept.
ALTER TABLE "WaChat" ADD COLUMN "mutedAt" TIMESTAMPTZ(3);
