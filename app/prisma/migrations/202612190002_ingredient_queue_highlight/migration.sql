BEGIN;

-- Stations that show this ingredient's queue total in the "Ingredientes da fila" summary. Additive only.
-- AlterTable
ALTER TABLE "Ingredient" ADD COLUMN     "highlightStations" "Station"[] DEFAULT ARRAY[]::"Station"[];

-- Keep the earlier fixed patty count on the Grill screen.
UPDATE "Ingredient" SET "highlightStations" = ARRAY['Grill']::"Station"[]
WHERE "name" = 'Hambúrguer' AND "unit" = 'un' AND "mergedIntoId" IS NULL;

COMMIT;
