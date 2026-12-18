BEGIN;

-- Milestone 39: manager-defined roles. Permission names come from app/src/permissions.ts.
-- CreateTable
CREATE TABLE "Role" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "system" BOOLEAN NOT NULL DEFAULT false,
    "archivedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Role_nameKey_key" ON "Role"("nameKey");

-- The four former roles, with exactly the access they had before this migration.
-- Gerente is the locked system role; the server treats it as holding every permission.
INSERT INTO "Role" ("name", "nameKey", "system", "permissions") VALUES
  ('Gerente', 'gerente', true, ARRAY['orders.view', 'orders.create', 'orders.editOpen', 'orders.editAny', 'orders.cancel',
    'orders.refund', 'kitchen.view', 'kitchen.advance', 'delivery.dispatch', 'delivery.couriers', 'delivery.areas',
    'cash.operate', 'cash.allShifts', 'cash.correct', 'menu.edit', 'stock.manage', 'reports.view', 'staff.manage',
    'devices.manage', 'audit.view']),
  ('Caixa', 'caixa', false, ARRAY['orders.view', 'orders.create', 'orders.editOpen', 'delivery.dispatch', 'cash.operate']),
  ('Atendente', 'atendente', false, ARRAY['orders.view', 'orders.create', 'orders.editOpen', 'delivery.dispatch']),
  ('Cozinha', 'cozinha', false, ARRAY['kitchen.view', 'kitchen.advance']);

-- AlterTable: backfill before requiring a role. The enum column stays, unread, for rollback.
ALTER TABLE "Staff" ADD COLUMN "roleId" INTEGER;
UPDATE "Staff" AS s SET "roleId" = r."id" FROM "Role" AS r
  WHERE r."nameKey" = CASE s."role"
    WHEN 'manager' THEN 'gerente' WHEN 'cashier' THEN 'caixa'
    WHEN 'attendant' THEN 'atendente' WHEN 'kitchen' THEN 'cozinha' END;
ALTER TABLE "Staff" ALTER COLUMN "roleId" SET NOT NULL,
ALTER COLUMN "role" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "Staff_roleId_idx" ON "Staff"("roleId");

-- AddForeignKey
ALTER TABLE "Staff" ADD CONSTRAINT "Staff_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
