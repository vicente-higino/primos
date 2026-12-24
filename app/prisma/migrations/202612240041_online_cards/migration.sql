-- The same charges, paid by card on the provider's own page. Nothing about the card is kept.
ALTER TABLE "PixCharge" ADD COLUMN "card" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "url" TEXT, ADD COLUMN "review" BOOLEAN NOT NULL DEFAULT false;
