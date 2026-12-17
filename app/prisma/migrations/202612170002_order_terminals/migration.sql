CREATE TYPE "Terminal" AS ENUM ('Cashier', 'Delivery', 'Kiosk');

ALTER TABLE "Device"
  ADD COLUMN "terminal" "Terminal",
  ADD CONSTRAINT "Device_single_assignment" CHECK ("terminal" IS NULL OR "station" IS NULL);
