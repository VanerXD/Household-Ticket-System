-- Add assignedUserId and isInspection to RecurringTemplate
ALTER TABLE "RecurringTemplate" ADD COLUMN "assignedUserId" TEXT;
ALTER TABLE "RecurringTemplate" ADD COLUMN "isInspection" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "RecurringTemplate" ADD CONSTRAINT "RecurringTemplate_assignedUserId_fkey"
  FOREIGN KEY ("assignedUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
