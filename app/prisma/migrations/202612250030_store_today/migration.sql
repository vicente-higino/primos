-- Opening or closing at another time, only today. Empty while the published hours apply.
ALTER TABLE "StoreState" ADD COLUMN "today" JSONB;
