-- AlterTable
ALTER TABLE "CrmInvoice" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'invoice';
ALTER TABLE "CrmInvoice" ADD COLUMN "amountPaid" REAL NOT NULL DEFAULT 0;
ALTER TABLE "CrmInvoice" ADD COLUMN "shareToken" TEXT;
ALTER TABLE "CrmInvoice" ADD COLUMN "paymentInstructions" TEXT;
ALTER TABLE "CrmInvoice" ADD COLUMN "convertedFromId" TEXT;
ALTER TABLE "CrmInvoice" ADD COLUMN "lastReminderAt" DATETIME;

-- CreateIndex
CREATE UNIQUE INDEX "CrmInvoice_shareToken_key" ON "CrmInvoice"("shareToken");

-- CreateTable
CREATE TABLE "CrmInvoicePayment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "invoiceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "businessId" TEXT,
    "amount" REAL NOT NULL,
    "paidAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "method" TEXT NOT NULL DEFAULT 'bank',
    "reference" TEXT,
    "note" TEXT,
    "createdBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CrmInvoicePayment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "CrmInvoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "CrmInvoicePayment_invoiceId_idx" ON "CrmInvoicePayment"("invoiceId");
CREATE INDEX "CrmInvoicePayment_userId_idx" ON "CrmInvoicePayment"("userId");

-- Invoice numbers are per account (INV-YYYY-0001 for everyone), so the site-wide unique index blocked every account after the first.
DROP INDEX "CrmInvoice_invoiceNumber_key";
CREATE UNIQUE INDEX "CrmInvoice_userId_invoiceNumber_key" ON "CrmInvoice"("userId", "invoiceNumber");

-- Invoices already marked paid before payments were tracked: they were paid in full.
UPDATE "CrmInvoice" SET "amountPaid" = "total" WHERE "status" = 'paid';
