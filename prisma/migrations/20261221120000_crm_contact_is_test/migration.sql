-- Test/demo flag on CRM contacts; nothing is deleted.
ALTER TABLE "CrmContact" ADD COLUMN "isTest" BOOLEAN NOT NULL DEFAULT false;
