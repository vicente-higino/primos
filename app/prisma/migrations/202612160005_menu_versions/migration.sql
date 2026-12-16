CREATE TABLE "MenuRevision" (
  "version" INTEGER PRIMARY KEY,
  "items" JSONB NOT NULL CHECK (jsonb_typeof("items") = 'array'),
  "publishedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deviceId" TEXT
);

ALTER TABLE "Order" ADD COLUMN "menuVersion" INTEGER REFERENCES "MenuRevision"("version");
CREATE INDEX "Order_menuVersion_idx" ON "Order"("menuVersion");
ALTER TABLE "OrderLine" ADD COLUMN "productId" TEXT;
