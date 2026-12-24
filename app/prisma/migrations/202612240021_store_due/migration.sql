-- A publication of the online store waiting for its time.
ALTER TABLE "StoreState" ADD COLUMN "due" JSONB, ADD COLUMN "dueAt" TIMESTAMPTZ(3), ADD COLUMN "dueNote" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "dueActor" TEXT NOT NULL DEFAULT '', ADD COLUMN "dueProblem" TEXT NOT NULL DEFAULT '';
