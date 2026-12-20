-- One free-text note for the whole order, shown on every station ticket.
ALTER TABLE "Order" ADD COLUMN "notes" TEXT;
