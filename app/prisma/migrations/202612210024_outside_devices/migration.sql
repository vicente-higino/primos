-- Phones that reach the server from outside the restaurant. NULL: never asked. Each approval is for one login.
ALTER TABLE "Device" ADD COLUMN "outside" TEXT, ADD COLUMN "outsideLogin" TEXT;
ALTER TABLE "Device" ADD CONSTRAINT "Device_outside_check"
  CHECK (("outside" IS NULL AND "outsideLogin" IS NULL) OR ("outside" IN ('pending', 'approved') AND "outsideLogin" IS NOT NULL));
