-- Cooks record the batches they make (owner decision, 2026-12-23), without the rest of Estoque.
UPDATE "Role" SET "permissions" = array_append("permissions", 'stock.produce'), "version" = "version" + 1
WHERE NOT ('stock.produce' = ANY("permissions"))
  AND ('stock.manage' = ANY("permissions") OR ('kitchen.advance' = ANY("permissions") AND NOT 'orders.view' = ANY("permissions")));
