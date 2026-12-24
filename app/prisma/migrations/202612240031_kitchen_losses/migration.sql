-- The kitchen records its own losses, without the rest of Estoque. Same roles that record batches.
UPDATE "Role" SET "permissions" = array_append("permissions", 'stock.waste'), "version" = "version" + 1
WHERE NOT ('stock.waste' = ANY("permissions")) AND ('stock.manage' = ANY("permissions") OR 'stock.produce' = ANY("permissions"));
