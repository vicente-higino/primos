-- The secret of a private link, encrypted with this computer's key. The text of the message never has it. Only adds a column.
ALTER TABLE "WaOutbound" ADD COLUMN "sealed" TEXT;
