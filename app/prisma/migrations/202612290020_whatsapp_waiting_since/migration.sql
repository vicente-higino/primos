-- Since when the customer waits for somebody of the team. Later messages never move it.
ALTER TABLE "WaChat" ADD COLUMN "waitingSince" TIMESTAMPTZ(3);
-- For whoever already waits: the first pause after the last thing the team or the customer decided, or their last message.
UPDATE "WaChat" c SET "waitingSince" = COALESCE(
  (SELECT min(a."createdAt") FROM "WaAudit" a WHERE a."chatId" = c.id AND a.action LIKE 'Pausado%'
    AND a.id > COALESCE((SELECT max(b.id) FROM "WaAudit" b WHERE b."chatId" = c.id AND b.action NOT LIKE 'Pausado%'), 0)),
  c."inboundAt", c."createdAt")
WHERE c.state = 'waiting' AND c."mutedAt" IS NULL;
