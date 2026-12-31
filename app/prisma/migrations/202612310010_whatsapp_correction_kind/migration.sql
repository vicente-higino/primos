-- What kind of mistake a manager said it was. Only adds a column.
ALTER TABLE "WaCorrection" ADD COLUMN "kind" TEXT NOT NULL DEFAULT '';
