-- Last time each screen or print computer communicated, saved in batches. NULL: not seen since this was added.
ALTER TABLE "Device" ADD COLUMN "lastSeenAt" TIMESTAMPTZ(3);
ALTER TABLE "PrintAgent" ADD COLUMN "lastSeenAt" TIMESTAMPTZ(3);
