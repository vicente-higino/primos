-- Putting an order together in the online store from a WhatsApp chat. Only adds: nothing uses it yet.
ALTER TABLE "OnlineOrder" ADD COLUMN "startedInWhatsApp" BOOLEAN NOT NULL DEFAULT false;
-- `whatsapp` is a payment made inside the chat, and `totem` one kept out of the store. This is an order of the store like any other.
ALTER TABLE "OnlineOrder" ADD CONSTRAINT "started_in_whatsapp_is_online" CHECK (NOT ("startedInWhatsApp" AND ("whatsapp" OR "totem")));

CREATE TYPE "WaStoreSessionState" AS ENUM ('invited', 'claimed', 'returned', 'submitted', 'expired', 'revoked');
CREATE TABLE "WaStoreSession" (
  "id" TEXT NOT NULL,
  "chatId" INTEGER NOT NULL,
  "state" "WaStoreSessionState" NOT NULL DEFAULT 'invited',
  "tokenHash" TEXT NOT NULL,
  "browserHash" TEXT,
  "cart" JSONB,
  "cartRevision" TEXT NOT NULL,
  "returned" JSONB,
  "returnKey" TEXT,
  "returnDigest" TEXT,
  "continueAt" TIMESTAMPTZ(3),
  "onlineId" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "claimedAt" TIMESTAMPTZ(3),
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "finishedAt" TIMESTAMPTZ(3),
  CONSTRAINT "WaStoreSession_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WaStoreSession_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "WaChat"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WaStoreSession_onlineId_fkey" FOREIGN KEY ("onlineId") REFERENCES "OnlineOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "store_session_life" CHECK ("expiresAt" > "createdAt" AND "expiresAt" <= "createdAt" + INTERVAL '2 hours'),
  CONSTRAINT "store_session_browser" CHECK (("state" <> 'invited' OR "browserHash" IS NULL) AND ("state" <> 'claimed' OR ("browserHash" IS NOT NULL AND "claimedAt" IS NOT NULL))),
  CONSTRAINT "store_session_returned" CHECK (("state" = 'returned') = ("returned" IS NOT NULL AND "returnKey" IS NOT NULL AND "returnDigest" IS NOT NULL) AND ("continueAt" IS NULL OR "state" = 'returned')),
  -- What ended without a result opens nothing and says nothing.
  CONSTRAINT "store_session_ended" CHECK ("state" NOT IN ('expired', 'revoked') OR ("browserHash" IS NULL AND "cart" IS NULL AND "onlineId" IS NULL))
);
CREATE UNIQUE INDEX "WaStoreSession_tokenHash_key" ON "WaStoreSession"("tokenHash");
CREATE UNIQUE INDEX "WaStoreSession_onlineId_key" ON "WaStoreSession"("onlineId");
CREATE INDEX "WaStoreSession_chatId_idx" ON "WaStoreSession"("chatId");
CREATE INDEX "WaStoreSession_browserHash_idx" ON "WaStoreSession"("browserHash");
CREATE INDEX "WaStoreSession_continueAt_idx" ON "WaStoreSession"("continueAt");
CREATE INDEX "WaStoreSession_state_expiresAt_idx" ON "WaStoreSession"("state", "expiresAt");
-- One invitation open for each chat, whatever two requests do at once.
CREATE UNIQUE INDEX "one_open_store_session" ON "WaStoreSession"("chatId") WHERE "state" IN ('invited', 'claimed');
