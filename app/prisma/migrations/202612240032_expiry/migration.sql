-- Optional: until when what entered in this movement is good. Null means nobody said, which is the usual case.
ALTER TABLE "StockMovement" ADD COLUMN "expiresOn" DATE;
CREATE INDEX "StockMovement_expiresOn_idx" ON "StockMovement"("expiresOn");
