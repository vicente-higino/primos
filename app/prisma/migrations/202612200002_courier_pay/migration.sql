-- AlterTable
ALTER TABLE "Courier" ADD COLUMN     "payPerDelivery" DECIMAL(14,2);

-- AlterTable
ALTER TABLE "Delivery" ADD COLUMN     "changeFloat" DECIMAL(14,2),
ADD COLUMN     "courierPay" DECIMAL(14,2);
