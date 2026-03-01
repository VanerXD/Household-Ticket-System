-- ChecklistItem: stored on the RecurringTemplate, copied to every ticket instance
CREATE TABLE "ChecklistItem" (
  "id"         TEXT NOT NULL,
  "templateId" TEXT NOT NULL,
  "text"       TEXT NOT NULL,
  "order"      INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "ChecklistItem_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "ChecklistItem" ADD CONSTRAINT "ChecklistItem_templateId_fkey"
  FOREIGN KEY ("templateId") REFERENCES "RecurringTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- TicketChecklistItem: one row per checklist item per ticket instance
CREATE TABLE "TicketChecklistItem" (
  "id"       TEXT NOT NULL,
  "ticketId" TEXT NOT NULL,
  "text"     TEXT NOT NULL,
  "order"    INTEGER NOT NULL DEFAULT 0,
  "checked"  BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "TicketChecklistItem_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "TicketChecklistItem" ADD CONSTRAINT "TicketChecklistItem_ticketId_fkey"
  FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE CASCADE ON UPDATE CASCADE;
