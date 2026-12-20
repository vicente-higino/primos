-- AlterTable
ALTER TABLE "Courier" ADD COLUMN     "login" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Courier_login_key" ON "Courier"("login");

-- AddForeignKey
ALTER TABLE "Courier" ADD CONSTRAINT "Courier_login_fkey" FOREIGN KEY ("login") REFERENCES "Staff"("login") ON DELETE SET NULL ON UPDATE CASCADE;
