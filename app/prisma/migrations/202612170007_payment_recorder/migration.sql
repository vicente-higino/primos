-- Earlier receipts could only be recorded by the shift opener.
ALTER TABLE "Payment" ADD COLUMN "recordedBy" TEXT
  REFERENCES "Staff"("login") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Payment_recordedBy_idx" ON "Payment"("recordedBy");
