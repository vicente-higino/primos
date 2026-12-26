-- A kitchen without screens: orders are followed on printed slips and marked ready as a whole.
ALTER TABLE "ServiceState" ADD COLUMN "paperKitchen" BOOLEAN NOT NULL DEFAULT false;
