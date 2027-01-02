-- What the model answered to each message, and the conversation that goes with an example. Only adds columns.
ALTER TABLE "WaMessage" ADD COLUMN "trace" JSONB;
ALTER TABLE "WaCorrection" ADD COLUMN "replay" JSONB;
