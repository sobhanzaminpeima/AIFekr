-- Short-term rental host: iCal calendar import + guest contact (expand-only)
ALTER TABLE "PropertyBooking" ADD COLUMN "guestPhone" TEXT;
ALTER TABLE "PropertyBooking" ADD COLUMN "guestCount" INTEGER;
ALTER TABLE "PropertyBooking" ADD COLUMN "externalUid" TEXT;
ALTER TABLE "VoiceProperty" ADD COLUMN "icalUrl" TEXT;
ALTER TABLE "VoiceProperty" ADD COLUMN "icalLastSyncAt" DATETIME;
CREATE UNIQUE INDEX "PropertyBooking_propertyId_externalUid_key" ON "PropertyBooking"("propertyId", "externalUid");
