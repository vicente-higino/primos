BEGIN;
-- CreateEnum
CREATE TYPE "AccountKind" AS ENUM ('drawer', 'safe', 'checking', 'savings', 'digital', 'pix', 'provider', 'reserve', 'other');

-- CreateEnum
CREATE TYPE "ResultLine" AS ENUM ('otherRevenue', 'deductions', 'directCost', 'variable', 'personnel', 'fixed', 'financialIncome', 'financialExpense', 'stock', 'outside');

-- CreateEnum
CREATE TYPE "CashClass" AS ENUM ('operating', 'investing', 'financing');

-- CreateEnum
CREATE TYPE "EntryKind" AS ENUM ('transfer', 'adjustment', 'bill', 'refund', 'loan', 'owner', 'courier');

-- CreateEnum
CREATE TYPE "Frequency" AS ENUM ('day', 'week', 'month', 'year');

-- CreateEnum
CREATE TYPE "DayAdjust" AS ENUM ('none', 'next', 'previous');

-- CreateEnum
CREATE TYPE "PurchaseStatus" AS ENUM ('request', 'draft', 'ordered', 'closed', 'canceled');

-- CreateEnum
CREATE TYPE "TargetKind" AS ENUM ('revenue', 'result', 'cmvPercent', 'purchases', 'reserve', 'ticket', 'category', 'costCenter');

-- AlterTable
ALTER TABLE "Ingredient" ADD COLUMN     "categoryId" TEXT;

-- AlterTable
ALTER TABLE "PaymentAccount" ADD COLUMN     "inFunds" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "kind" "AccountKind" NOT NULL DEFAULT 'other',
ADD COLUMN     "opening" DECIMAL(14,2),
ADD COLUMN     "openingOn" DATE,
ADD COLUMN     "reference" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Purchase" ADD COLUMN     "billed" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Supplier" ADD COLUMN     "address" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "document" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "email" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "leadDays" INTEGER,
ADD COLUMN     "legalName" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "minimumOrder" DECIMAL(14,2),
ADD COLUMN     "notes" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "phone" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "termDays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN     "whatsapp" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "FinanceCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parentId" TEXT,
    "income" BOOLEAN NOT NULL DEFAULT false,
    "line" "ResultLine" NOT NULL,
    "cashClass" "CashClass" NOT NULL DEFAULT 'operating',
    "fixed" BOOLEAN NOT NULL DEFAULT true,
    "direct" BOOLEAN NOT NULL DEFAULT false,
    "operating" BOOLEAN NOT NULL DEFAULT true,
    "recurring" BOOLEAN NOT NULL DEFAULT false,
    "restricted" BOOLEAN NOT NULL DEFAULT false,
    "automatic" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL,
    "archivedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "FinanceCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CostCenter" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "archivedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CostCenter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceEntry" (
    "id" SERIAL NOT NULL,
    "kind" "EntryKind" NOT NULL,
    "on" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "fromId" TEXT,
    "toId" TEXT,
    "description" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "restricted" BOOLEAN NOT NULL DEFAULT false,
    "ownerKind" TEXT,
    "courierId" INTEGER,
    "cashMovementId" INTEGER,
    "afterShiftId" INTEGER,
    "classified" BOOLEAN NOT NULL DEFAULT false,
    "releasedAt" TIMESTAMPTZ(3),
    "releasedBy" TEXT,
    "releaseReason" TEXT,
    "releasedMovementId" INTEGER,
    "reversesId" INTEGER,
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinanceEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bill" (
    "id" SERIAL NOT NULL,
    "receivable" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT NOT NULL,
    "supplierId" INTEGER,
    "customerId" INTEGER,
    "courierId" INTEGER,
    "party" TEXT NOT NULL DEFAULT '',
    "issuedOn" DATE NOT NULL,
    "competenceOn" DATE NOT NULL,
    "document" TEXT NOT NULL DEFAULT '',
    "invoice" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "total" DECIMAL(14,2) NOT NULL,
    "estimated" BOOLEAN NOT NULL DEFAULT false,
    "restricted" BOOLEAN NOT NULL DEFAULT false,
    "seriesId" INTEGER,
    "occurrence" INTEGER,
    "customized" BOOLEAN NOT NULL DEFAULT false,
    "loanId" INTEGER,
    "loanNumber" INTEGER,
    "receiptId" INTEGER,
    "canceledAt" TIMESTAMPTZ(3),
    "canceledBy" TEXT,
    "cancelReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Bill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillSplit" (
    "id" SERIAL NOT NULL,
    "billId" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "categoryId" TEXT NOT NULL,
    "costCenterId" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "categoryName" TEXT NOT NULL,
    "line" "ResultLine" NOT NULL,
    "cashClass" "CashClass" NOT NULL,
    "fixed" BOOLEAN NOT NULL,

    CONSTRAINT "BillSplit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillInstallment" (
    "id" SERIAL NOT NULL,
    "billId" INTEGER NOT NULL,
    "number" INTEGER NOT NULL,
    "dueOn" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "scheduledOn" DATE,
    "scheduledId" TEXT,

    CONSTRAINT "BillInstallment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillPayment" (
    "id" SERIAL NOT NULL,
    "installmentId" INTEGER NOT NULL,
    "on" DATE NOT NULL,
    "settled" DECIMAL(14,2) NOT NULL,
    "discount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "interest" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "fine" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "method" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "entryId" INTEGER,
    "reversesId" INTEGER,
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillRefund" (
    "id" SERIAL NOT NULL,
    "billId" INTEGER NOT NULL,
    "on" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "entryId" INTEGER NOT NULL,
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillRefund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillSeries" (
    "id" SERIAL NOT NULL,
    "template" JSONB NOT NULL,
    "frequency" "Frequency" NOT NULL,
    "interval" INTEGER NOT NULL,
    "startsOn" DATE NOT NULL,
    "firstNumber" INTEGER NOT NULL DEFAULT 1,
    "endsOn" DATE,
    "count" INTEGER,
    "adjust" "DayAdjust" NOT NULL DEFAULT 'none',
    "estimated" BOOLEAN NOT NULL DEFAULT false,
    "restricted" BOOLEAN NOT NULL DEFAULT false,
    "competenceBack" INTEGER NOT NULL DEFAULT 0,
    "endedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillSeries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierItem" (
    "supplierId" INTEGER NOT NULL,
    "ingredientId" INTEGER NOT NULL,
    "reference" TEXT NOT NULL DEFAULT '',
    "unit" TEXT NOT NULL,
    "perPack" DECIMAL(18,3) NOT NULL,

    CONSTRAINT "SupplierItem_pkey" PRIMARY KEY ("supplierId","ingredientId")
);

-- CreateTable
CREATE TABLE "PurchaseOrder" (
    "id" SERIAL NOT NULL,
    "supplierId" INTEGER,
    "status" "PurchaseStatus" NOT NULL,
    "expectedOn" DATE,
    "freight" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "other" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "discount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "invoice" TEXT NOT NULL DEFAULT '',
    "termDays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "notes" TEXT NOT NULL DEFAULT '',
    "reason" TEXT NOT NULL DEFAULT '',
    "orderedOn" DATE,
    "version" INTEGER NOT NULL DEFAULT 0,
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseOrderLine" (
    "id" SERIAL NOT NULL,
    "orderId" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "ingredientId" INTEGER,
    "categoryId" TEXT,
    "description" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "packs" DECIMAL(18,3) NOT NULL,
    "perPack" DECIMAL(18,3) NOT NULL,
    "price" DECIMAL(14,2) NOT NULL,
    "landed" DECIMAL(14,2),
    "purchaseId" INTEGER,
    "received" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "closed" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "PurchaseOrderLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseReceipt" (
    "id" SERIAL NOT NULL,
    "orderId" INTEGER NOT NULL,
    "receivedOn" DATE NOT NULL,
    "invoice" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "value" DECIMAL(14,2) NOT NULL,
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseReceiptItem" (
    "receiptId" INTEGER NOT NULL,
    "lineId" INTEGER NOT NULL,
    "quantity" DECIMAL(18,3) NOT NULL,
    "refused" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "reason" TEXT NOT NULL DEFAULT '',
    "value" DECIMAL(14,2) NOT NULL,
    "movementId" INTEGER,

    CONSTRAINT "PurchaseReceiptItem_pkey" PRIMARY KEY ("receiptId","lineId")
);

-- CreateTable
CREATE TABLE "SupplierReturn" (
    "id" SERIAL NOT NULL,
    "purchaseId" INTEGER NOT NULL,
    "on" DATE NOT NULL,
    "quantity" DECIMAL(18,3) NOT NULL,
    "value" DECIMAL(14,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "movementId" INTEGER NOT NULL,
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierReturn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierCredit" (
    "id" SERIAL NOT NULL,
    "supplierId" INTEGER NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "on" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "returnId" INTEGER,
    "paymentId" INTEGER,
    "entryId" INTEGER,
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierCredit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Loan" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "lender" TEXT NOT NULL,
    "financing" BOOLEAN NOT NULL DEFAULT false,
    "principal" DECIMAL(14,2) NOT NULL,
    "startedOn" DATE NOT NULL,
    "accountId" TEXT,
    "entryId" INTEGER,
    "notes" TEXT NOT NULL DEFAULT '',
    "canceledAt" TIMESTAMPTZ(3),
    "canceledBy" TEXT,
    "cancelReason" TEXT,
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Loan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankStatement" (
    "id" SERIAL NOT NULL,
    "accountId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fromOn" DATE NOT NULL,
    "toOn" DATE NOT NULL,
    "closing" DECIMAL(14,2),
    "repeated" INTEGER NOT NULL DEFAULT 0,
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankStatement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StatementLine" (
    "id" SERIAL NOT NULL,
    "statementId" INTEGER NOT NULL,
    "accountId" TEXT NOT NULL,
    "on" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "description" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "ignoredAt" TIMESTAMPTZ(3),
    "ignoredBy" TEXT,
    "ignoreReason" TEXT,

    CONSTRAINT "StatementLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reconciliation" (
    "id" SERIAL NOT NULL,
    "accountId" TEXT NOT NULL,
    "difference" DECIMAL(14,2) NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undoneAt" TIMESTAMPTZ(3),
    "undoneBy" TEXT,
    "undoReason" TEXT,

    CONSTRAINT "Reconciliation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReconciliationItem" (
    "id" SERIAL NOT NULL,
    "reconciliationId" INTEGER NOT NULL,
    "accountId" TEXT NOT NULL,
    "lineId" INTEGER,
    "ref" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ReconciliationItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BudgetTarget" (
    "month" DATE NOT NULL,
    "kind" "TargetKind" NOT NULL,
    "ref" TEXT NOT NULL DEFAULT '',
    "amount" DECIMAL(14,2) NOT NULL,
    "actor" TEXT NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "BudgetTarget_pkey" PRIMARY KEY ("month","kind","ref")
);

-- CreateTable
CREATE TABLE "FinanceClosing" (
    "id" SERIAL NOT NULL,
    "month" DATE NOT NULL,
    "totals" JSONB NOT NULL,
    "warnings" JSONB NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reopenedAt" TIMESTAMPTZ(3),
    "reopenedBy" TEXT,
    "reopenReason" TEXT,

    CONSTRAINT "FinanceClosing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceSettings" (
    "id" INTEGER NOT NULL,
    "values" JSONB NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "FinanceSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceEvent" (
    "id" SERIAL NOT NULL,
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "restricted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinanceEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceFile" (
    "id" UUID NOT NULL,
    "billId" INTEGER,
    "orderId" INTEGER,
    "loanId" INTEGER,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "digest" TEXT NOT NULL,
    "data" BYTEA,
    "actor" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMPTZ(3),
    "removedBy" TEXT,

    CONSTRAINT "FinanceFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FinanceCategory_parentId_idx" ON "FinanceCategory"("parentId");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceEntry_cashMovementId_key" ON "FinanceEntry"("cashMovementId");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceEntry_reversesId_key" ON "FinanceEntry"("reversesId");

-- CreateIndex
CREATE INDEX "FinanceEntry_on_idx" ON "FinanceEntry"("on");

-- CreateIndex
CREATE INDEX "FinanceEntry_fromId_on_idx" ON "FinanceEntry"("fromId", "on");

-- CreateIndex
CREATE INDEX "FinanceEntry_toId_on_idx" ON "FinanceEntry"("toId", "on");

-- CreateIndex
CREATE INDEX "FinanceEntry_courierId_idx" ON "FinanceEntry"("courierId");

-- CreateIndex
CREATE INDEX "FinanceEntry_afterShiftId_idx" ON "FinanceEntry"("afterShiftId");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_receiptId_key" ON "Bill"("receiptId");

-- CreateIndex
CREATE INDEX "Bill_competenceOn_idx" ON "Bill"("competenceOn");

-- CreateIndex
CREATE INDEX "Bill_supplierId_issuedOn_idx" ON "Bill"("supplierId", "issuedOn");

-- CreateIndex
CREATE INDEX "Bill_customerId_idx" ON "Bill"("customerId");

-- CreateIndex
CREATE INDEX "Bill_courierId_idx" ON "Bill"("courierId");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_seriesId_occurrence_key" ON "Bill"("seriesId", "occurrence");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_loanId_loanNumber_key" ON "Bill"("loanId", "loanNumber");

-- CreateIndex
CREATE INDEX "BillSplit_categoryId_idx" ON "BillSplit"("categoryId");

-- CreateIndex
CREATE INDEX "BillSplit_costCenterId_idx" ON "BillSplit"("costCenterId");

-- CreateIndex
CREATE UNIQUE INDEX "BillSplit_billId_position_key" ON "BillSplit"("billId", "position");

-- CreateIndex
CREATE INDEX "BillInstallment_dueOn_idx" ON "BillInstallment"("dueOn");

-- CreateIndex
CREATE INDEX "BillInstallment_scheduledId_idx" ON "BillInstallment"("scheduledId");

-- CreateIndex
CREATE UNIQUE INDEX "BillInstallment_billId_number_key" ON "BillInstallment"("billId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "BillPayment_entryId_key" ON "BillPayment"("entryId");

-- CreateIndex
CREATE UNIQUE INDEX "BillPayment_reversesId_key" ON "BillPayment"("reversesId");

-- CreateIndex
CREATE INDEX "BillPayment_installmentId_idx" ON "BillPayment"("installmentId");

-- CreateIndex
CREATE INDEX "BillPayment_on_idx" ON "BillPayment"("on");

-- CreateIndex
CREATE UNIQUE INDEX "BillRefund_entryId_key" ON "BillRefund"("entryId");

-- CreateIndex
CREATE INDEX "BillRefund_billId_idx" ON "BillRefund"("billId");

-- CreateIndex
CREATE INDEX "BillRefund_on_idx" ON "BillRefund"("on");

-- CreateIndex
CREATE INDEX "SupplierItem_ingredientId_idx" ON "SupplierItem"("ingredientId");

-- CreateIndex
CREATE INDEX "PurchaseOrder_supplierId_idx" ON "PurchaseOrder"("supplierId");

-- CreateIndex
CREATE INDEX "PurchaseOrder_status_idx" ON "PurchaseOrder"("status");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrderLine_purchaseId_key" ON "PurchaseOrderLine"("purchaseId");

-- CreateIndex
CREATE INDEX "PurchaseOrderLine_ingredientId_idx" ON "PurchaseOrderLine"("ingredientId");

-- CreateIndex
CREATE INDEX "PurchaseOrderLine_categoryId_idx" ON "PurchaseOrderLine"("categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrderLine_orderId_position_key" ON "PurchaseOrderLine"("orderId", "position");

-- CreateIndex
CREATE INDEX "PurchaseReceipt_orderId_idx" ON "PurchaseReceipt"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReceiptItem_movementId_key" ON "PurchaseReceiptItem"("movementId");

-- CreateIndex
CREATE INDEX "PurchaseReceiptItem_lineId_idx" ON "PurchaseReceiptItem"("lineId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierReturn_movementId_key" ON "SupplierReturn"("movementId");

-- CreateIndex
CREATE INDEX "SupplierReturn_purchaseId_idx" ON "SupplierReturn"("purchaseId");

-- CreateIndex
CREATE INDEX "SupplierReturn_on_idx" ON "SupplierReturn"("on");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierCredit_returnId_key" ON "SupplierCredit"("returnId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierCredit_paymentId_key" ON "SupplierCredit"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierCredit_entryId_key" ON "SupplierCredit"("entryId");

-- CreateIndex
CREATE INDEX "SupplierCredit_supplierId_idx" ON "SupplierCredit"("supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "Loan_entryId_key" ON "Loan"("entryId");

-- CreateIndex
CREATE INDEX "Loan_accountId_idx" ON "Loan"("accountId");

-- CreateIndex
CREATE INDEX "BankStatement_accountId_idx" ON "BankStatement"("accountId");

-- CreateIndex
CREATE INDEX "StatementLine_statementId_idx" ON "StatementLine"("statementId");

-- CreateIndex
CREATE INDEX "StatementLine_accountId_on_idx" ON "StatementLine"("accountId", "on");

-- CreateIndex
CREATE UNIQUE INDEX "StatementLine_accountId_fingerprint_key" ON "StatementLine"("accountId", "fingerprint");

-- CreateIndex
CREATE INDEX "Reconciliation_accountId_idx" ON "Reconciliation"("accountId");

-- CreateIndex
CREATE INDEX "ReconciliationItem_reconciliationId_idx" ON "ReconciliationItem"("reconciliationId");

-- CreateIndex
CREATE INDEX "ReconciliationItem_lineId_idx" ON "ReconciliationItem"("lineId");

-- CreateIndex
CREATE INDEX "FinanceClosing_month_idx" ON "FinanceClosing"("month");

-- CreateIndex
CREATE INDEX "FinanceFile_billId_idx" ON "FinanceFile"("billId");

-- CreateIndex
CREATE INDEX "FinanceFile_orderId_idx" ON "FinanceFile"("orderId");

-- CreateIndex
CREATE INDEX "FinanceFile_loanId_idx" ON "FinanceFile"("loanId");

-- CreateIndex
CREATE INDEX "Ingredient_categoryId_idx" ON "Ingredient"("categoryId");

-- AddForeignKey
ALTER TABLE "Ingredient" ADD CONSTRAINT "Ingredient_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "FinanceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceCategory" ADD CONSTRAINT "FinanceCategory_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "FinanceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceEntry" ADD CONSTRAINT "FinanceEntry_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "PaymentAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceEntry" ADD CONSTRAINT "FinanceEntry_toId_fkey" FOREIGN KEY ("toId") REFERENCES "PaymentAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceEntry" ADD CONSTRAINT "FinanceEntry_courierId_fkey" FOREIGN KEY ("courierId") REFERENCES "Courier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceEntry" ADD CONSTRAINT "FinanceEntry_cashMovementId_fkey" FOREIGN KEY ("cashMovementId") REFERENCES "CashMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceEntry" ADD CONSTRAINT "FinanceEntry_afterShiftId_fkey" FOREIGN KEY ("afterShiftId") REFERENCES "CashShift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceEntry" ADD CONSTRAINT "FinanceEntry_reversesId_fkey" FOREIGN KEY ("reversesId") REFERENCES "FinanceEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_courierId_fkey" FOREIGN KEY ("courierId") REFERENCES "Courier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "BillSeries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_loanId_fkey" FOREIGN KEY ("loanId") REFERENCES "Loan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "PurchaseReceipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillSplit" ADD CONSTRAINT "BillSplit_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillSplit" ADD CONSTRAINT "BillSplit_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "FinanceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillSplit" ADD CONSTRAINT "BillSplit_costCenterId_fkey" FOREIGN KEY ("costCenterId") REFERENCES "CostCenter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillInstallment" ADD CONSTRAINT "BillInstallment_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillInstallment" ADD CONSTRAINT "BillInstallment_scheduledId_fkey" FOREIGN KEY ("scheduledId") REFERENCES "PaymentAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillPayment" ADD CONSTRAINT "BillPayment_installmentId_fkey" FOREIGN KEY ("installmentId") REFERENCES "BillInstallment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillPayment" ADD CONSTRAINT "BillPayment_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "FinanceEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillPayment" ADD CONSTRAINT "BillPayment_reversesId_fkey" FOREIGN KEY ("reversesId") REFERENCES "BillPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillRefund" ADD CONSTRAINT "BillRefund_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillRefund" ADD CONSTRAINT "BillRefund_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "FinanceEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierItem" ADD CONSTRAINT "SupplierItem_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierItem" ADD CONSTRAINT "SupplierItem_ingredientId_fkey" FOREIGN KEY ("ingredientId") REFERENCES "Ingredient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "PurchaseOrderLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "PurchaseOrderLine_ingredientId_fkey" FOREIGN KEY ("ingredientId") REFERENCES "Ingredient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "PurchaseOrderLine_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "FinanceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "PurchaseOrderLine_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReceipt" ADD CONSTRAINT "PurchaseReceipt_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "PurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReceiptItem" ADD CONSTRAINT "PurchaseReceiptItem_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "PurchaseReceipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReceiptItem" ADD CONSTRAINT "PurchaseReceiptItem_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "PurchaseOrderLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReceiptItem" ADD CONSTRAINT "PurchaseReceiptItem_movementId_fkey" FOREIGN KEY ("movementId") REFERENCES "StockMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierReturn" ADD CONSTRAINT "SupplierReturn_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierReturn" ADD CONSTRAINT "SupplierReturn_movementId_fkey" FOREIGN KEY ("movementId") REFERENCES "StockMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierCredit" ADD CONSTRAINT "SupplierCredit_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierCredit" ADD CONSTRAINT "SupplierCredit_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "SupplierReturn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierCredit" ADD CONSTRAINT "SupplierCredit_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "BillPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierCredit" ADD CONSTRAINT "SupplierCredit_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "FinanceEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Loan" ADD CONSTRAINT "Loan_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "PaymentAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Loan" ADD CONSTRAINT "Loan_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "FinanceEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatement" ADD CONSTRAINT "BankStatement_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "PaymentAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatementLine" ADD CONSTRAINT "StatementLine_statementId_fkey" FOREIGN KEY ("statementId") REFERENCES "BankStatement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatementLine" ADD CONSTRAINT "StatementLine_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "PaymentAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reconciliation" ADD CONSTRAINT "Reconciliation_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "PaymentAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconciliationItem" ADD CONSTRAINT "ReconciliationItem_reconciliationId_fkey" FOREIGN KEY ("reconciliationId") REFERENCES "Reconciliation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconciliationItem" ADD CONSTRAINT "ReconciliationItem_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "StatementLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceFile" ADD CONSTRAINT "FinanceFile_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceFile" ADD CONSTRAINT "FinanceFile_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "PurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceFile" ADD CONSTRAINT "FinanceFile_loanId_fkey" FOREIGN KEY ("loanId") REFERENCES "Loan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The drawer is one row, and the shifts keep its balance. It counts from today: what happened to cash between
-- earlier shifts was never recorded, and is not guessed. A manager can change the day.
INSERT INTO "PaymentAccount" ("id", "name", "kind", "position", "openingOn") VALUES
  ('drawer', 'Caixa físico', 'drawer', 0, (CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::date);
INSERT INTO "FinanceSettings" ("id") VALUES (1);

INSERT INTO "FinanceCategory" ("id", "name", "parentId", "income", "line", "cashClass", "fixed", "direct", "operating", "recurring", "restricted", "automatic", "position") VALUES
  ('receitas', 'Receitas', NULL, true, 'otherRevenue', 'operating', false, false, true, false, false, false, 1),
  ('vendas-balcao', 'Vendas no balcão', 'receitas', true, 'otherRevenue', 'operating', false, false, true, false, false, true, 2),
  ('vendas-entrega', 'Entregas', 'receitas', true, 'otherRevenue', 'operating', false, false, true, false, false, true, 3),
  ('vendas-local', 'Consumo no local', 'receitas', true, 'otherRevenue', 'operating', false, false, true, false, false, true, 4),
  ('vendas-retirada', 'Retirada', 'receitas', true, 'otherRevenue', 'operating', false, false, true, false, false, true, 5),
  ('taxas-entrega', 'Taxas de entrega', 'receitas', true, 'otherRevenue', 'operating', false, false, true, false, false, true, 6),
  ('outras-receitas', 'Outras receitas', 'receitas', true, 'otherRevenue', 'operating', false, false, true, false, false, false, 7),
  ('rendimentos', 'Rendimentos financeiros', 'receitas', true, 'financialIncome', 'operating', false, false, false, false, false, false, 8),
  ('mercadorias', 'Custo das mercadorias', NULL, false, 'directCost', 'operating', false, true, true, false, false, false, 9),
  ('carnes', 'Carnes', 'mercadorias', false, 'directCost', 'operating', false, true, true, false, false, false, 10),
  ('paes', 'Pães', 'mercadorias', false, 'directCost', 'operating', false, true, true, false, false, false, 11),
  ('queijos', 'Queijos', 'mercadorias', false, 'directCost', 'operating', false, true, true, false, false, false, 12),
  ('bebidas', 'Bebidas', 'mercadorias', false, 'directCost', 'operating', false, true, true, false, false, false, 13),
  ('hortifruti', 'Hortifruti', 'mercadorias', false, 'directCost', 'operating', false, true, true, false, false, false, 14),
  ('ingredientes', 'Ingredientes', 'mercadorias', false, 'directCost', 'operating', false, true, true, false, false, false, 15),
  ('embalagens', 'Embalagens', 'mercadorias', false, 'directCost', 'operating', false, true, true, false, false, false, 16),
  ('condimentos', 'Condimentos', 'mercadorias', false, 'directCost', 'operating', false, true, true, false, false, false, 17),
  ('operacionais', 'Despesas operacionais', NULL, false, 'fixed', 'operating', true, false, true, false, false, false, 18),
  ('aluguel', 'Aluguel', 'operacionais', false, 'fixed', 'operating', true, false, true, true, false, false, 19),
  ('energia', 'Energia elétrica', 'operacionais', false, 'fixed', 'operating', true, false, true, true, false, false, 20),
  ('agua', 'Água', 'operacionais', false, 'fixed', 'operating', true, false, true, true, false, false, 21),
  ('gas', 'Gás', 'operacionais', false, 'fixed', 'operating', true, false, true, true, false, false, 22),
  ('internet', 'Internet', 'operacionais', false, 'fixed', 'operating', true, false, true, true, false, false, 23),
  ('telefone', 'Telefone', 'operacionais', false, 'fixed', 'operating', true, false, true, true, false, false, 24),
  ('limpeza', 'Limpeza', 'operacionais', false, 'fixed', 'operating', true, false, true, false, false, false, 25),
  ('manutencao', 'Manutenção', 'operacionais', false, 'fixed', 'operating', true, false, true, false, false, false, 26),
  ('equipamentos', 'Equipamentos', 'operacionais', false, 'fixed', 'operating', true, false, true, false, false, false, 27),
  ('software', 'Software', 'operacionais', false, 'fixed', 'operating', true, false, true, true, false, false, 28),
  ('marketing', 'Marketing', 'operacionais', false, 'fixed', 'operating', true, false, true, false, false, false, 29),
  ('transporte', 'Transporte', 'operacionais', false, 'variable', 'operating', false, false, true, false, false, false, 30),
  ('contabilidade', 'Contabilidade', 'operacionais', false, 'fixed', 'operating', true, false, true, true, false, false, 31),
  ('seguros', 'Seguros', 'operacionais', false, 'fixed', 'operating', true, false, true, true, false, false, 32),
  ('escritorio', 'Material de escritório', 'operacionais', false, 'fixed', 'operating', true, false, true, false, false, false, 33),
  ('pessoal', 'Pessoal', NULL, false, 'personnel', 'operating', true, false, true, false, true, false, 34),
  ('salarios', 'Salários', 'pessoal', false, 'personnel', 'operating', true, false, true, true, true, false, 35),
  ('adiantamentos', 'Adiantamentos', 'pessoal', false, 'personnel', 'operating', true, false, true, false, true, false, 36),
  ('beneficios', 'Benefícios', 'pessoal', false, 'personnel', 'operating', true, false, true, true, true, false, 37),
  ('bonus', 'Bônus e comissões', 'pessoal', false, 'personnel', 'operating', true, false, true, false, true, false, 38),
  ('encargos', 'Encargos', 'pessoal', false, 'personnel', 'operating', true, false, true, true, true, false, 39),
  ('motoboys', 'Motoboys · diárias e extras', 'pessoal', false, 'personnel', 'operating', false, false, true, false, true, false, 40),
  ('terceirizados', 'Serviços terceirizados', 'pessoal', false, 'personnel', 'operating', true, false, true, false, true, false, 41),
  ('reembolsos', 'Reembolsos', 'pessoal', false, 'personnel', 'operating', true, false, true, false, true, false, 42),
  ('pro-labore', 'Pró-labore', 'pessoal', false, 'personnel', 'operating', true, false, true, true, true, false, 43),
  ('financeiras', 'Despesas financeiras', NULL, false, 'financialExpense', 'operating', false, false, false, false, false, false, 44),
  ('taxas-cartao', 'Taxas de cartão', 'financeiras', false, 'variable', 'operating', false, false, true, false, false, true, 45),
  ('taxas-bancarias', 'Taxas bancárias', 'financeiras', false, 'financialExpense', 'operating', false, false, false, true, false, false, 46),
  ('juros', 'Juros', 'financeiras', false, 'financialExpense', 'operating', false, false, false, false, false, false, 47),
  ('multas', 'Multas', 'financeiras', false, 'financialExpense', 'operating', false, false, false, false, false, false, 48),
  ('antecipacao', 'Antecipação de recebíveis', 'financeiras', false, 'financialExpense', 'operating', false, false, false, false, false, false, 49),
  ('comissoes', 'Outras despesas variáveis', NULL, false, 'variable', 'operating', false, false, true, false, false, false, 50),
  ('comissao-aplicativos', 'Comissão de aplicativos', 'comissoes', false, 'variable', 'operating', false, false, true, false, false, false, 51),
  ('outras-variaveis', 'Outras variáveis', 'comissoes', false, 'variable', 'operating', false, false, true, false, false, false, 52),
  ('impostos', 'Impostos', NULL, false, 'deductions', 'operating', false, false, true, false, false, false, 53),
  ('impostos-vendas', 'Impostos sobre vendas', 'impostos', false, 'deductions', 'operating', false, false, true, false, false, false, 54),
  ('outros-impostos', 'Outros impostos e taxas', 'impostos', false, 'fixed', 'operating', true, false, true, false, false, false, 55),
  ('fora', 'Fora do resultado', NULL, false, 'outside', 'operating', false, false, false, false, false, false, 56),
  ('estoque', 'Compras para o estoque', 'fora', false, 'stock', 'operating', false, false, true, false, false, true, 57),
  ('investimentos', 'Investimentos', 'fora', false, 'outside', 'investing', false, false, false, false, false, false, 58),
  ('emprestimos', 'Empréstimos · principal', 'fora', false, 'outside', 'financing', false, false, false, false, false, false, 59);
INSERT INTO "CostCenter" ("id", "name", "position") VALUES
  ('cozinha', 'Cozinha', 1),
  ('pizzaria', 'Pizzaria', 2),
  ('hamburgueria', 'Hamburgueria', 3),
  ('entregas', 'Entregas', 4),
  ('salao', 'Salão', 5),
  ('administracao', 'Administração', 6);

-- Purchases from before bills existed were settled outside Primos. Nothing says when or how, so none becomes a debt.
UPDATE "Purchase" SET "billed" = true;

ALTER TABLE "PaymentAccount" ADD CONSTRAINT "account_opening" CHECK (
  CASE WHEN "kind" = 'drawer' THEN "opening" IS NULL AND "openingOn" IS NOT NULL ELSE num_nonnulls("opening", "openingOn") IN (0, 2) END
  AND ("kind" = 'drawer') = ("id" = 'drawer')
);
-- Balanced by construction: a transfer has two sides, everything else one.
ALTER TABLE "FinanceEntry" ADD CONSTRAINT "valid_entry_sides" CHECK (
  "amount" > 0 AND "id" IS DISTINCT FROM "reversesId"
  AND CASE WHEN "kind" = 'transfer' THEN num_nonnulls("fromId", "toId") = 2 AND "fromId" <> "toId" ELSE num_nonnulls("fromId", "toId") = 1 END
  AND ("kind" = 'owner') = ("ownerKind" IS NOT NULL) AND ("ownerKind" IS NULL OR "ownerKind" IN ('contribution', 'withdrawal', 'profit'))
  AND ("kind" = 'courier') = ("courierId" IS NOT NULL)
  AND num_nonnulls("cashMovementId", "afterShiftId") <= 1
  AND ('drawer' IN (coalesce("fromId", ''), coalesce("toId", ''))) = (num_nonnulls("cashMovementId", "afterShiftId", "releasedMovementId") = 1)
  AND num_nonnulls("releasedAt", "releasedBy", "releaseReason", "releasedMovementId") IN (0, 4)
  AND ("kind" <> 'adjustment' OR length(btrim("note")) > 0)
);
ALTER TABLE "Bill" ADD CONSTRAINT "valid_bill" CHECK (
  "total" > 0 AND length(btrim("description")) > 0 AND num_nonnulls("canceledAt", "canceledBy", "cancelReason") IN (0, 3)
  AND ("seriesId" IS NULL) = ("occurrence" IS NULL) AND ("loanId" IS NULL) = ("loanNumber" IS NULL)
);
ALTER TABLE "BillSplit" ADD CONSTRAINT "valid_split" CHECK ("amount" > 0);
ALTER TABLE "BillInstallment" ADD CONSTRAINT "valid_installment" CHECK (
  "amount" > 0 AND "number" > 0 AND ("scheduledId" IS NULL OR "scheduledOn" IS NOT NULL)
);
ALTER TABLE "BillPayment" ADD CONSTRAINT "valid_bill_payment" CHECK (
  CASE WHEN "reversesId" IS NULL THEN "settled" > 0 AND "discount" BETWEEN 0 AND "settled" AND "interest" >= 0 AND "fine" >= 0
    ELSE "settled" < 0 AND "discount" BETWEEN "settled" AND 0 AND "interest" <= 0 AND "fine" <= 0 END
);
ALTER TABLE "BillRefund" ADD CONSTRAINT "valid_bill_refund" CHECK ("amount" > 0 AND length(btrim("reason")) > 0);
ALTER TABLE "BillSeries" ADD CONSTRAINT "valid_series" CHECK (
  "interval" BETWEEN 1 AND 366 AND ("count" IS NULL OR "count" BETWEEN 1 AND 600) AND ("endsOn" IS NULL OR "endsOn" >= "startsOn") AND "competenceBack" BETWEEN 0 AND 3
);
ALTER TABLE "SupplierItem" ADD CONSTRAINT "valid_supplier_item" CHECK ("perPack" > 0);
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "valid_order" CHECK (
  "freight" >= 0 AND "other" >= 0 AND "discount" >= 0 AND ("status" IN ('request', 'canceled') OR "supplierId" IS NOT NULL)
);
ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "valid_order_line" CHECK (
  num_nonnulls("ingredientId", "categoryId") = 1 AND "packs" > 0 AND "perPack" > 0 AND "price" >= 0 AND ("landed" IS NULL OR "landed" >= 0)
  AND "received" >= 0 AND "received" <= "packs" * "perPack" AND ("purchaseId" IS NULL OR "ingredientId" IS NOT NULL)
);
ALTER TABLE "PurchaseReceipt" ADD CONSTRAINT "valid_receipt" CHECK ("value" >= 0);
ALTER TABLE "PurchaseReceiptItem" ADD CONSTRAINT "valid_receipt_item" CHECK ("quantity" >= 0 AND "refused" >= 0 AND "quantity" + "refused" > 0 AND "value" >= 0);
ALTER TABLE "SupplierReturn" ADD CONSTRAINT "valid_return" CHECK ("quantity" > 0 AND "value" >= 0);
ALTER TABLE "SupplierCredit" ADD CONSTRAINT "valid_supplier_credit" CHECK ("amount" <> 0);
ALTER TABLE "Loan" ADD CONSTRAINT "valid_loan" CHECK ("principal" > 0 AND "financing" = ("accountId" IS NULL) AND "financing" = ("entryId" IS NULL) AND num_nonnulls("canceledAt", "canceledBy", "cancelReason") IN (0, 3));
ALTER TABLE "StatementLine" ADD CONSTRAINT "valid_statement_line" CHECK ("amount" <> 0 AND num_nonnulls("ignoredAt", "ignoredBy", "ignoreReason") IN (0, 3));
ALTER TABLE "Reconciliation" ADD CONSTRAINT "valid_reconciliation" CHECK (
  num_nonnulls("undoneAt", "undoneBy", "undoReason") IN (0, 3) AND ("difference" = 0 OR length(btrim("note")) > 0)
);
ALTER TABLE "ReconciliationItem" ADD CONSTRAINT "valid_reconciliation_item" CHECK (num_nonnulls("lineId", "ref") = 1);
-- The same money is matched once.
CREATE UNIQUE INDEX "one_match_per_line" ON "ReconciliationItem" ("lineId") WHERE "active";
CREATE UNIQUE INDEX "one_match_per_movement" ON "ReconciliationItem" ("accountId", "ref") WHERE "active";
CREATE UNIQUE INDEX "one_open_closing" ON "FinanceClosing" ("month") WHERE "reopenedAt" IS NULL;
ALTER TABLE "BudgetTarget" ADD CONSTRAINT "valid_target" CHECK ("amount" >= 0 AND ("ref" <> '') = ("kind" IN ('category', 'costCenter')));
ALTER TABLE "FinanceFile" ADD CONSTRAINT "valid_file" CHECK (
  "size" > 0 AND ("removedAt" IS NULL) = ("data" IS NOT NULL) AND num_nonnulls("billId", "orderId", "loanId") = 1
);
COMMIT;
