-- A dedicated kitchen screen may show more than one station. "station" stays as its first one.
ALTER TABLE "Device" ADD COLUMN "otherStations" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
