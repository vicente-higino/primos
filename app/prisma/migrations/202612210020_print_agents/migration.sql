-- Computers that print on their own USB printers for the restaurant server.
-- Only hashes of the single-use installer code and of the agent credential are stored.
CREATE TABLE "PrintAgent" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "codeHash" TEXT,
    "codeExpiresAt" TIMESTAMPTZ(3),
    "tokenHash" TEXT,
    "queues" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PrintAgent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PrintAgent_name_key" ON "PrintAgent"("name");
CREATE UNIQUE INDEX "PrintAgent_codeHash_key" ON "PrintAgent"("codeHash");
CREATE UNIQUE INDEX "PrintAgent_tokenHash_key" ON "PrintAgent"("tokenHash");
