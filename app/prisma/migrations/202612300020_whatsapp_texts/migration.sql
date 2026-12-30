-- What the team wrote in place of the WhatsApp agent's own sentences. Rows are only added.
CREATE TABLE "WaText" (
    "id" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaText_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "WaText_key_id_idx" ON "WaText"("key", "id");
