-- CreateEnum
CREATE TYPE "EntranceOrigin" AS ENUM ('staff', 'order');

-- AlterTable
ALTER TABLE "DeliveryEntrance" ADD COLUMN     "origin" "EntranceOrigin" NOT NULL DEFAULT 'staff';
