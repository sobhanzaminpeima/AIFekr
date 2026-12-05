-- Short-term rental host accounting: real booking amounts + iCal import
ALTER TABLE "PropertyBooking" ADD COLUMN "totalAmount" REAL;
ALTER TABLE "PropertyBooking" ADD COLUMN "platformFee" REAL;
ALTER TABLE "PropertyBooking" ADD COLUMN "cleaningFee" REAL;
ALTER TABLE "PropertyBooking" ADD COLUMN "guestPhone" TEXT;
ALTER TABLE "PropertyBooking" ADD COLUMN "guestCount" INTEGER;
ALTER TABLE "PropertyBooking" ADD COLUMN "externalUid" TEXT;
ALTER TABLE "VoiceProperty" ADD COLUMN "icalUrl" TEXT;
ALTER TABLE "VoiceProperty" ADD COLUMN "icalLastSyncAt" DATETIME;
CREATE UNIQUE INDEX "PropertyBooking_propertyId_externalUid_key" ON "PropertyBooking"("propertyId", "externalUid");
