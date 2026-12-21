-- Stations become rows managed in Gestão. The former enum values stay as the identities, so tickets,
-- recipes, screens, printers and slips keep pointing at the same stations.
ALTER TABLE "StationTaskEvent" DROP CONSTRAINT "StationTaskEvent_orderId_station_fkey";
ALTER TABLE "Ingredient" ALTER COLUMN "highlightStations" DROP DEFAULT;

ALTER TABLE "Device" ALTER COLUMN "station" TYPE TEXT USING "station"::TEXT;
ALTER TABLE "OrderLine" ALTER COLUMN "stations" TYPE TEXT[] USING "stations"::TEXT[];
ALTER TABLE "StationTask" ALTER COLUMN "station" TYPE TEXT USING "station"::TEXT;
ALTER TABLE "StationTaskEvent" ALTER COLUMN "station" TYPE TEXT USING "station"::TEXT;
ALTER TABLE "Ingredient" ALTER COLUMN "highlightStations" TYPE TEXT[] USING "highlightStations"::TEXT[];
ALTER TABLE "Printer" ALTER COLUMN "stations" TYPE TEXT[] USING "stations"::TEXT[];
ALTER TABLE "PrintJob" ALTER COLUMN "station" TYPE TEXT USING "station"::TEXT;

ALTER TABLE "Ingredient" ALTER COLUMN "highlightStations" SET DEFAULT ARRAY[]::TEXT[];
DROP TYPE "Station";

CREATE TABLE "Station" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "archivedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Station_pkey" PRIMARY KEY ("id")
);

-- Embalagem gathers the finished order, so it always sorts last.
INSERT INTO "Station" ("id", "name", "position") VALUES
  ('Grill', 'Chapa', 1), ('Fryer', 'Fritura', 2), ('Drinks', 'Bebidas', 3),
  ('HotDog', 'Cachorro-quente', 4), ('Pizza', 'Pizza', 5), ('Packing', 'Embalagem', 1000);

ALTER TABLE "StationTaskEvent" ADD CONSTRAINT "StationTaskEvent_orderId_station_fkey" FOREIGN KEY ("orderId", "station") REFERENCES "StationTask"("orderId", "station") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StationTask" ADD CONSTRAINT "StationTask_station_fkey" FOREIGN KEY ("station") REFERENCES "Station"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Device" ADD CONSTRAINT "Device_station_fkey" FOREIGN KEY ("station") REFERENCES "Station"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
