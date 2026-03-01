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

    // Create a ticket instance for this template
    const ticket = await prisma.ticket.create({
      data: {
        title: template.name,
        description: template.description,
        area: template.area,
        category: template.category,
        severity: template.severityDefault,
        isInspection: template.isInspection ?? false,
        status: 'open',
        createdById: template.createdById,
        assignedUserId: template.assignedUserId ?? undefined,
        recurringTemplateId: template.id,
      },
    });

    // Copy checklist items from template to the ticket
    if (template.checklistItems?.length > 0) {
      await db.ticketChecklistItem.createMany({
        data: template.checklistItems.map((item: { text: string; order: number }) => ({
          ticketId: ticket.id,
          text: item.text,
          order: item.order,
        })),
      });
    }

    // Initial audit log
    await prisma.ticketAuditLog.create({
      data: {
        ticketId: ticket.id,
        changedById: template.createdById,
        fromStatus: null,
        toStatus: 'open',
        note: `Auto-generated from recurring template: ${template.name}`,
      },
    });

    // Record the instance
    await prisma.recurringInstance.create({
      data: {
        templateId: template.id,
        ticketId: ticket.id,
        scheduledFor: new Date(),
      },
    });

    generated++;
  }

  return generated;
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

  if (checklistItems.length > 0) {
    await db.checklistItem.createMany({
      data: checklistItems.map((text: string, order: number) => ({
        templateId: template.id,
        text,
        order,
      })),
    });
  }

  // Immediately generate the first ticket instance so it appears today
  await generateFirstInstance(template.id, template.createdById);

  return db.recurringTemplate.findUnique({
    where: { id: template.id },
    include: {
      createdBy: { select: { id: true, name: true } },
      assignedUser: { select: { id: true, name: true } },
      checklistItems: { orderBy: { order: 'asc' } },
    },
  });
}

/** Create the first ticket instance for a newly-created template right away. */
async function generateFirstInstance(templateId: string, createdById: string): Promise<void> {
  const template = await db.recurringTemplate.findUnique({
    where: { id: templateId },
    include: { checklistItems: { orderBy: { order: 'asc' } } },
  });
  if (!template) return;

  const ticket = await prisma.ticket.create({
    data: {
      title: template.name,
      description: template.description,
      area: template.area,
      category: template.category,
      severity: template.severityDefault,
      isInspection: template.isInspection ?? false,
      status: 'open',
      createdById,
      assignedUserId: template.assignedUserId ?? undefined,
      recurringTemplateId: template.id,
    },
  });

  if (template.checklistItems?.length > 0) {
    await db.ticketChecklistItem.createMany({
      data: template.checklistItems.map((item: { text: string; order: number }) => ({
        ticketId: ticket.id,
        text: item.text,
        order: item.order,
      })),
    });
  }

  await prisma.ticketAuditLog.create({
    data: {
      ticketId: ticket.id,
      changedById: createdById,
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

  return template;
}

/** Toggle a single checklist item's checked state. Returns the updated item. */
export async function toggleChecklistItem(itemId: string, checked: boolean) {
  return db.ticketChecklistItem.update({
    where: { id: itemId },
    data: { checked },
  });
}
