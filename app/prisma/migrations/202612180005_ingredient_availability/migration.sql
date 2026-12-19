BEGIN;

-- Milestone 43: ingredients can be marked unavailable, and kitchen roles may do it. Additive only.
-- AlterTable
ALTER TABLE "Ingredient" ADD COLUMN     "available" BOOLEAN NOT NULL DEFAULT true;

-- Roles that run the kitchen or edit the menu may mark ingredients unavailable.
UPDATE "Role" SET "permissions" = array_append("permissions", 'ingredients.availability')
WHERE NOT ('ingredients.availability' = ANY("permissions"))
  AND ('kitchen.advance' = ANY("permissions") OR 'menu.edit' = ANY("permissions"));

COMMIT;
