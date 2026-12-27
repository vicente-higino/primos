-- Customers of the WhatsApp answer with buttons instead of typing a code. The code was never in use.
ALTER TABLE "WaQuote" DROP COLUMN "code";
ALTER TABLE "WaOutbound" ADD COLUMN "choices" JSONB;
ALTER TABLE "WaMessage" ADD COLUMN "choice" TEXT;
