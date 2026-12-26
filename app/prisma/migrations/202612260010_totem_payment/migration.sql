-- Requests paid on the Totem by a QR code. They are never shown as orders of the online store.
ALTER TABLE "OnlineOrder" ADD COLUMN "totem" BOOLEAN NOT NULL DEFAULT false;
