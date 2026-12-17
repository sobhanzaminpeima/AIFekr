-- Booking money fields for short-term rental accounting (expand-only).
ALTER TABLE "PropertyBooking" ADD COLUMN "grossAmount" REAL;
ALTER TABLE "PropertyBooking" ADD COLUMN "platformFee" REAL;
ALTER TABLE "PropertyBooking" ADD COLUMN "cleaningFee" REAL;
ALTER TABLE "PropertyBooking" ADD COLUMN "taxAmount" REAL;
ALTER TABLE "PropertyBooking" ADD COLUMN "securityDeposit" REAL;
ALTER TABLE "PropertyBooking" ADD COLUMN "payoutAmount" REAL;
ALTER TABLE "PropertyBooking" ADD COLUMN "currency" TEXT;
ALTER TABLE "PropertyBooking" ADD COLUMN "externalRef" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "PropertyBooking_propertyId_externalRef_key" ON "PropertyBooking"("propertyId", "externalRef");
