BEGIN;

-- Ingredients can be hidden from the Ingredientes list or merged into another one. Additive only.
-- AlterTable
ALTER TABLE "Ingredient" ADD COLUMN     "archivedAt" TIMESTAMPTZ(3),
ADD COLUMN     "mergedIntoId" INTEGER;

-- AddForeignKey
ALTER TABLE "Ingredient" ADD CONSTRAINT "Ingredient_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "Ingredient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
