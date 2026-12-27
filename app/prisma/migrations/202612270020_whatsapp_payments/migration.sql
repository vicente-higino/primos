-- Requests paid by Pix or card in a WhatsApp chat. False for every request saved before.
ALTER TABLE "OnlineOrder" ADD COLUMN "whatsapp" BOOLEAN NOT NULL DEFAULT false;
