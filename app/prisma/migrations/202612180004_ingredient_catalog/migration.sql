BEGIN;

-- Ingredient catalog: recipe portions reference ingredients by ID. Rows without an
-- opening balance are untracked catalog entries. Existing rows were all opened. Additive only.
-- AlterTable
ALTER TABLE "Ingredient" ADD COLUMN     "tracked" BOOLEAN NOT NULL DEFAULT false;

UPDATE "Ingredient" SET "tracked" = true;

COMMIT;
