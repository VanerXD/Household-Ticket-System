import { prisma } from '../lib/prisma';
import type { Frequency } from '@prisma/client';

const db = prisma as any; // cast until Prisma client is regenerated with new schema

/**
 * Generate ticket instances for all active recurring templates
 * based on their frequency. Called by the daily cron job.
 */
export async function generateDueInstances(): Promise<number> {
  const templates = await db.recurringTemplate.findMany({
    where: { isActive: true },
    include: { checklistItems: { orderBy: { order: 'asc' } } },
  });

  let generated = 0;

  for (const template of templates) {
    const isDue = await isTemplateDueToday(template);
    if (!isDue) continue;

    await generateTicketForTemplate(template, template.checklistItems ?? []);
    generated++;
  }

  return generated;
}

/** Shared ticket + audit + instance creation logic. */
async function generateTicketForTemplate(
  template: {
    id: string;
    name: string;
    description: string;
    area: string;
    category: string;
    severityDefault: string;
    isInspection: boolean;
    assignedUserId: string | null;
    createdById: string;
  },
  checklistItems: Array<{ text: string; order: number }>
): Promise<void> {
  const ticket = await prisma.ticket.create({
    data: {
      title: template.name,
      description: template.description,
      area: template.area,
      category: template.category,
      severity: template.severityDefault as any,
      isInspection: template.isInspection ?? false,
      status: 'open',
      createdById: template.createdById,
      assignedUserId: template.assignedUserId ?? undefined,
      recurringTemplateId: template.id,
    },
  });

  // Copy checklist items from template to the ticket
  if (checklistItems.length > 0) {
    await db.ticketChecklistItem.createMany({
      data: checklistItems.map((item) => ({
        ticketId: ticket.id,
        text: item.text,
        order: item.order,
      })),
    });
  }

  await prisma.ticketAuditLog.create({
    data: {
      ticketId: ticket.id,
      changedById: template.createdById,
      fromStatus: null,
      toStatus: 'open',
      note: `Auto-generated from recurring template: ${template.name}`,
    },
  });

  await prisma.recurringInstance.create({
    data: {
      templateId: template.id,
      ticketId: ticket.id,
      scheduledFor: new Date(),
    },
  });
}

async function isTemplateDueToday(template: { id: string; frequency: string }): Promise<boolean> {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  // Check if an instance was already generated today
  const existingToday = await prisma.recurringInstance.findFirst({
    where: {
      templateId: template.id,
      generatedAt: { gte: todayStart },
    },
  });

  if (existingToday) return false;

  switch (template.frequency as Frequency) {
    case 'daily':
      return true;
    case 'weekly':
      return now.getDay() === 1; // Mondays
    case 'monthly':
      return now.getDate() === 1; // 1st of month
    case 'custom':
      return true;
    default:
      return false;
  }
}

export async function getTemplates() {
  return db.recurringTemplate.findMany({
    where: { isActive: true },
    include: {
      createdBy: { select: { id: true, name: true, role: true } },
      assignedUser: { select: { id: true, name: true } },
      checklistItems: { orderBy: { order: 'asc' } },
    },
    orderBy: { createdAt: 'desc' },
  });
}

export async function createTemplate(data: {
  name: string;
  description: string;
  frequency: Frequency;
  assignedRoles: string[];
  assignedUserId?: string;
  isInspection?: boolean;
  severityDefault: string;
  area: string;
  category: string;
  checklistItems?: string[];
  createdById: string;
}) {
  const { checklistItems = [], ...rest } = data;
  const template = await db.recurringTemplate.create({
    data: {
      name: rest.name,
      description: rest.description,
      frequency: rest.frequency,
      assignedRoles: rest.assignedRoles as any,
      assignedUserId: rest.assignedUserId ?? null,
      isInspection: rest.isInspection ?? false,
      severityDefault: rest.severityDefault as any,
      area: rest.area,
      category: rest.category,
      createdById: rest.createdById,
    },
  });

  const checklistData = checklistItems.map((text, order) => ({ text, order }));

  if (checklistData.length > 0) {
    await db.checklistItem.createMany({
      data: checklistData.map((item) => ({
        templateId: template.id,
        text: item.text,
        order: item.order,
      })),
    });
  }

  // Immediately generate the first ticket instance — pass data directly to avoid
  // re-fetching with new Prisma relations that may not be in the deployed client yet.
  await generateTicketForTemplate(
    {
      id: template.id,
      name: template.name,
      description: template.description,
      area: template.area,
      category: template.category,
      severityDefault: template.severityDefault,
      isInspection: template.isInspection ?? false,
      assignedUserId: template.assignedUserId ?? null,
      createdById: template.createdById,
    },
    checklistData
  );

  return db.recurringTemplate.findUnique({
    where: { id: template.id },
    include: {
      createdBy: { select: { id: true, name: true } },
      assignedUser: { select: { id: true, name: true } },
      checklistItems: { orderBy: { order: 'asc' } },
    },
  });
}

export async function updateTemplate(
  id: string,
  data: Partial<{
    name: string;
    description: string;
    frequency: Frequency;
    assignedRoles: string[];
    assignedUserId: string | null;
    isInspection: boolean;
    severityDefault: string;
    area: string;
    category: string;
    isActive: boolean;
    checklistItems: string[];
  }>
) {
  const { checklistItems, ...rest } = data;

  const template = await db.recurringTemplate.update({
    where: { id },
    data: rest as any,
  });

  // If checklistItems provided, replace them entirely
  if (checklistItems !== undefined) {
    await db.checklistItem.deleteMany({ where: { templateId: id } });
    if (checklistItems.length > 0) {
      await db.checklistItem.createMany({
        data: checklistItems.map((text: string, order: number) => ({
          templateId: id,
          text,
          order,
        })),
      });
    }
  }

  return db.recurringTemplate.findUnique({
    where: { id },
    include: {
      createdBy: { select: { id: true, name: true } },
      assignedUser: { select: { id: true, name: true } },
      checklistItems: { orderBy: { order: 'asc' } },
    },
  });
}

export async function deleteTemplate(id: string): Promise<void> {
  // Soft-delete by deactivating rather than hard-delete, to preserve audit trail
  await db.recurringTemplate.update({
    where: { id },
    data: { isActive: false },
  });
}

/** Toggle a single checklist item's checked state. Returns the updated item. */
export async function toggleChecklistItem(itemId: string, checked: boolean) {
  return db.ticketChecklistItem.update({
    where: { id: itemId },
    data: { checked },
  });
}
