-- CreateTable
CREATE TABLE "Printer" (
    "id" SERIAL NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "name" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "target" TEXT NOT NULL DEFAULT 'virtual',
    "width" INTEGER NOT NULL DEFAULT 80,
    "copies" INTEGER NOT NULL DEFAULT 1,
    "large" BOOLEAN NOT NULL DEFAULT false,
    "spacing" INTEGER NOT NULL DEFAULT 0,
    "cut" BOOLEAN NOT NULL DEFAULT true,
    "stations" "Station"[],
    "triggers" TEXT[],
    "backupId" INTEGER,
    "simulation" TEXT NOT NULL DEFAULT 'normal',

    CONSTRAINT "Printer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PrintJob" (
    "id" SERIAL NOT NULL,
    "event" TEXT NOT NULL,
    "orderId" TEXT,
    "kind" TEXT NOT NULL,
    "station" "Station",
    "label" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "printerId" INTEGER NOT NULL,
    "target" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT NOT NULL DEFAULT '',
    "output" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "availableAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PrintJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Printer_name_key" ON "Printer"("name");

-- CreateIndex
CREATE INDEX "PrintJob_status_availableAt_idx" ON "PrintJob"("status", "availableAt");

-- CreateIndex
CREATE INDEX "PrintJob_orderId_idx" ON "PrintJob"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "PrintJob_event_printerId_key" ON "PrintJob"("event", "printerId");

-- AddForeignKey
ALTER TABLE "PrintJob" ADD CONSTRAINT "PrintJob_printerId_fkey" FOREIGN KEY ("printerId") REFERENCES "Printer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- One shared virtual route on a new or upgraded installation. No physical output until configured.
INSERT INTO "Printer" ("name", "stations", "triggers")
VALUES ('Compartilhada', enum_range(NULL::"Station"),
  ARRAY['kitchen','addition','correction','cancel','packing','receipt','delivery','closing','refund']);
