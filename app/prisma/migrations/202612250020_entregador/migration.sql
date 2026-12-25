-- The screens say entregador since 2026-12-25. Only the seeded name changes: one the owner typed stays.
-- Entries, audit events and other records keep the text they were saved with.
UPDATE "FinanceCategory" SET "name" = 'Entregadores · diárias e extras' WHERE "id" = 'motoboys' AND "name" = 'Motoboys · diárias e extras';
