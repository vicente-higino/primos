-- Pix paid before preparation. The order stays out of the kitchen until the Caixa records the money.
ALTER TABLE "Order" ADD COLUMN "awaitingPix" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "OnlineOrder" ADD COLUMN "payBy" TIMESTAMPTZ(3), ADD COLUMN "pixSaidAt" TIMESTAMPTZ(3);
