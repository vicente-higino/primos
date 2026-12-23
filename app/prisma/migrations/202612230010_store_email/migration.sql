-- Sign-in by a code sent to the customer's e-mail, beside passkeys.
ALTER TABLE "StoreAccount" ADD COLUMN "email" TEXT;
CREATE UNIQUE INDEX "StoreAccount_email_key" ON "StoreAccount"("email");

CREATE TABLE "StoreEmailCode" (
    "id" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "email" TEXT,
    "about" TEXT NOT NULL,
    "visitor" TEXT NOT NULL,
    "accountId" INTEGER,
    -- An address change whose account was erased must not turn into a sign-in.
    "change" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "usedAt" TIMESTAMPTZ(3),
    "tries" INTEGER NOT NULL DEFAULT 0,
    "failed" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "StoreEmailCode_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "StoreEmailCode_createdAt_idx" ON "StoreEmailCode"("createdAt");
ALTER TABLE "StoreEmailCode" ADD CONSTRAINT "StoreEmailCode_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "StoreAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
