-- What the WhatsApp agent did each day, kept after the conversations are gone. No name, phone, address or text.
CREATE TABLE "WaDay" (
    "day" TEXT NOT NULL,
    "figures" JSONB NOT NULL,

    CONSTRAINT "WaDay_pkey" PRIMARY KEY ("day")
);

-- What the team changed in an order the agent took down. Items, delivery or pickup and the way to pay, and nothing about who.
CREATE TABLE "WaCorrection" (
    "id" SERIAL NOT NULL,
    "chatId" INTEGER,
    "actor" TEXT NOT NULL,
    "before" JSONB NOT NULL,
    "after" JSONB NOT NULL,
    "changed" TEXT[],
    "sent" TEXT NOT NULL DEFAULT '',
    "sentAt" TIMESTAMPTZ(3),
    "verdict" TEXT NOT NULL DEFAULT '',
    "reviewedBy" TEXT NOT NULL DEFAULT '',
    "example" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaCorrection_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "WaCorrection_chatId_idx" ON "WaCorrection"("chatId");
CREATE INDEX "WaCorrection_sentAt_idx" ON "WaCorrection"("sentAt");
ALTER TABLE "WaCorrection" ADD CONSTRAINT "WaCorrection_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "WaChat"("id") ON DELETE SET NULL ON UPDATE CASCADE;
