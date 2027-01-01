-- Printers by order type, and one kitchen slip for the whole order. Only adds: every printer keeps what it prints today.
ALTER TABLE "Printer" ADD COLUMN "orderTypes" TEXT[] NOT NULL DEFAULT ARRAY['Dine in', 'Pickup', 'Delivery']::TEXT[],
  ADD COLUMN "joined" BOOLEAN NOT NULL DEFAULT false;
-- What a joined slip answers for, and the order's revision it was written from.
ALTER TABLE "PrintJob" ADD COLUMN "stations" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "revision" INTEGER;
