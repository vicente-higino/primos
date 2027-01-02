-- When an example was downloaded, so the next download brings only what is new. Only adds a column.
ALTER TABLE "WaCorrection" ADD COLUMN "takenAt" TIMESTAMPTZ(3);
