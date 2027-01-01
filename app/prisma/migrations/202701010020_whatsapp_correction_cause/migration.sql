-- Which message made the agent write what the team corrected. Only adds columns.
ALTER TABLE "WaMessage" ADD COLUMN "draft" JSONB;
ALTER TABLE "WaCorrection" ADD COLUMN "causes" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
