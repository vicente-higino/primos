-- Earlier Prisma connections used the database session zone. The pg adapter
-- encoded UTC clock components without an offset and decoded them as UTC.
-- Keep the instants displayed by Primos when switching the connection to UTC.
-- Run with the same database default timezone as the previous application.
BEGIN;

UPDATE "Device" SET "createdAt" = "createdAt"::timestamp AT TIME ZONE 'UTC';
UPDATE "MenuRevision" SET "publishedAt" = "publishedAt"::timestamp AT TIME ZONE 'UTC';
UPDATE "Order" SET
    "createdAt" = "createdAt"::timestamp AT TIME ZONE 'UTC',
    "promisedAt" = "promisedAt"::timestamp AT TIME ZONE 'UTC',
    "updatedAt" = "updatedAt"::timestamp AT TIME ZONE 'UTC';
UPDATE "OrderEvent" SET "changedAt" = "changedAt"::timestamp AT TIME ZONE 'UTC';
UPDATE "StationTask" SET "updatedAt" = "updatedAt"::timestamp AT TIME ZONE 'UTC';
UPDATE "StationTaskEvent" SET "changedAt" = "changedAt"::timestamp AT TIME ZONE 'UTC';
UPDATE "StaffSession" SET "expiresAt" = "expiresAt"::timestamp AT TIME ZONE 'UTC';
UPDATE "CashShift" SET
    "openedAt" = "openedAt"::timestamp AT TIME ZONE 'UTC',
    "closedAt" = "closedAt"::timestamp AT TIME ZONE 'UTC';
UPDATE "Payment" SET
    "paidAt" = "paidAt"::timestamp AT TIME ZONE 'UTC',
    "reversedAt" = "reversedAt"::timestamp AT TIME ZONE 'UTC';
UPDATE "CashMovement" SET "createdAt" = "createdAt"::timestamp AT TIME ZONE 'UTC';

COMMIT;
