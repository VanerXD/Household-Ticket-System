import { prisma } from '../lib/prisma';
import { validateTransition, TicketTransitionError } from '@household/domain';
import { isRepeatIssue } from '@household/domain';
import { validateEdit, getEditableFields, TicketEditError } from '@household/domain';
import type { EditContext, EditableField } from '@household/domain';
import type { Ticket, TicketStatus, Severity, Role } from '@prisma/client';

export { TicketTransitionError, TicketEditError };

export interface CreateTicketInput {
  title: string;
  description: string;
  area: string;
  category: string;
  severity: Severity;
  isInspection: boolean;
  assignedUserId?: string;
  recurringTemplateId?: string;
  dueAt?: Date;
  createdById: string;
  creatorRole: string;
  checklistItems?: string[];
}

export interface TransitionTicketInput {
  ticketId: string;
  toStatus: TicketStatus;
  actorId: string;
  actorRole: string;
  note?: string;
}

/**
 * Creates a new ticket. Checks repeat issue detection and severity role restrictions.
 */
export async function createTicket(input: CreateTicketInput): Promise<Ticket> {
  const {
    title,
    description,
    area,
    category,
    severity,
    isInspection,
    assignedUserId,
    recurringTemplateId,
    dueAt,
    createdById,
    creatorRole,
    checklistItems,
  } = input;

  // immediate_interrupt tickets can only be created by mother or father
  if (severity === 'immediate_interrupt' && creatorRole === 'employee') {
    throw new Error('Only mother or father may create immediate_interrupt tickets');
  }

  // Auto-assign based on category → specialty if no explicit assignedUserId
  let resolvedAssignedUserId = assignedUserId;
  if (!resolvedAssignedUserId) {
    const CATEGORY_SPECIALTY: Record<string, string> = {
      cleaning:    'housekeeper',
      laundry:     'housekeeper',
      gardening:   'housekeeper',
      repair:      'handyman',
      maintenance: 'handyman',
      pool_care:   'pool maintenance',
      cooking:     'cook',
    };
    const specialty = CATEGORY_SPECIALTY[category];
    if (specialty) {
      const employee = await prisma.user.findFirst({
        where: { role: 'employee', specialty },
        select: { id: true },
      });
      if (employee) resolvedAssignedUserId = employee.id;
    }
  }

  // Repeat issue detection: check for same area+category closed within 7 days
  const recentClosed = await prisma.ticket.findMany({
    where: {
      area,
      category,
      status: 'closed',
      closedAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
    },
    select: { id: true, area: true, category: true, closedAt: true },
  });

  const repeatResult = isRepeatIssue(
    { area, category, createdAt: new Date() },
    recentClosed.map((t) => ({
      id: t.id,
      area: t.area,
      category: t.category,
      closedAt: t.closedAt!,
    }))
  );

  const ticket = await prisma.ticket.create({
    data: {
      title,
      description,
      area,
      category,
      severity,
      isInspection,
      isRepeatIssue: repeatResult.isRepeat,
      previousTicketId: repeatResult.previousTicketId,
      status: 'open',
      assignedUserId: resolvedAssignedUserId,
      createdById,
      recurringTemplateId,
      dueAt,
    },
  });

  // Create checklist items for the ticket (if provided)
  if (checklistItems && checklistItems.length > 0) {
    await (prisma as any).ticketChecklistItem.createMany({
      data: checklistItems.map((text, idx) => ({
        ticketId: ticket.id,
        text,
        order: idx,
      })),
    });
  }

  // Initial audit log entry
  await prisma.ticketAuditLog.create({
    data: {
      ticketId: ticket.id,
      changedById: createdById,
      fromStatus: null,
      toStatus: 'open',
      note: 'Ticket created',
    },
  });

  return ticket;
}

/**
 * Transitions a ticket to a new status.
 * Validates the transition using the domain state machine.
 * Applies quality penalty on rejection (needs_review → in_progress).
 * Requires photos before needs_review transition.
 */
export async function transitionTicket(input: TransitionTicketInput): Promise<Ticket> {
  const { ticketId, toStatus, actorId, actorRole, note } = input;

  const db = prisma as any;
  const ticket = await db.ticket.findUnique({
    where: { id: ticketId },
    include: {
      photos: true,
      checklistItems: { orderBy: { order: 'asc' } },
    },
  });

  if (!ticket) {
    throw new Error(`Ticket ${ticketId} not found`);
  }

  // Validate via domain state machine
  const result = validateTransition(
    ticket.status as import('@household/domain').TicketStatus,
    toStatus as import('@household/domain').TicketStatus,
    actorRole as import('@household/domain').Role,
    {
      id: ticket.id,
      status: ticket.status as import('@household/domain').TicketStatus,
      isRecurring: !!ticket.recurringTemplateId,
      severity: ticket.severity as import('@household/domain').Severity,
    }
  );

  // Photo requirement: needs_review requires at least one photo
  if (toStatus === 'needs_review') {
    const hasPhoto = ticket.photos.length > 0;
    if (!hasPhoto) {
      throw new Error(
        'Cannot transition to needs_review: at least one photo is required before submitting for review'
      );
    }

    // Inspection tickets require both before AND after photos
    if (ticket.isInspection) {
      const hasBefore = ticket.photos.some((p: { photoType: string }) => p.photoType === 'before');
      const hasAfter = ticket.photos.some((p: { photoType: string }) => p.photoType === 'after');
      if (!hasBefore || !hasAfter) {
        throw new Error(
          'Inspection tickets require both a before photo and an after photo before submission'
        );
      }
    }

    // Checklist items must all be checked before submitting for review
    const items: Array<{ checked: boolean }> = ticket.checklistItems ?? [];
    if (items.length > 0 && items.some((item) => !item.checked)) {
      throw new Error(
        'All checklist items must be completed before submitting for review'
      );
    }
  }

  // Apply rejection penalty if this is a rejection
  if (result.isRejection && ticket.assignedUserId) {
    // Note: quality score is recomputed by scoringService on demand — just log it
    await prisma.ticketAuditLog.create({
      data: {
        ticketId: ticket.id,
        changedById: actorId,
        fromStatus: ticket.status,
        toStatus,
        note: note ?? 'rejected',
      },
    });
  } else {
    await prisma.ticketAuditLog.create({
      data: {
        ticketId: ticket.id,
        changedById: actorId,
        fromStatus: ticket.status,
        toStatus,
        note,
      },
    });
  }

  const updated = await (prisma as any).ticket.update({
    where: { id: ticketId },
    data: {
      status: toStatus,
      submittedAt: toStatus === 'needs_review' ? new Date() : undefined,
      closedAt: toStatus === 'closed' ? new Date() : undefined,
    },
  });

  return updated;
}

export async function getTickets(filters: {
  status?: TicketStatus;
  assignedUserId?: string;
  area?: string;
  requestorId: string;
  requestorRole: string;
}) {
  const { status, assignedUserId, area, requestorId, requestorRole } = filters;

  const where: Record<string, unknown> = {};
  if (status) where.status = status;
  if (area) where.area = area;

  // Employees can only see their own tickets
  if (requestorRole === 'employee') {
    where.assignedUserId = requestorId;
  } else if (assignedUserId) {
    where.assignedUserId = assignedUserId;
  }

  const dbAny = prisma as any;
  return dbAny.ticket.findMany({
    where,
    include: {
      assignedUser: { select: { id: true, name: true, role: true, specialty: true } },
      createdBy: { select: { id: true, name: true, role: true } },
      photos: true,
      recurringTemplate: { select: { frequency: true } },
      checklistItems: { orderBy: { order: 'asc' } },
    },
    orderBy: [
      { severity: 'desc' },
      { createdAt: 'desc' },
    ],
  });
}

export async function getTicketById(ticketId: string, requestorId: string, requestorRole: string) {
  const dbAny = prisma as any;
  const ticket = await dbAny.ticket.findUnique({
    where: { id: ticketId },
    include: {
      assignedUser: { select: { id: true, name: true, role: true, specialty: true } },
      createdBy: { select: { id: true, name: true, role: true } },
      photos: true,
      checklistItems: { orderBy: { order: 'asc' } },
      auditLogs: {
        include: { changedBy: { select: { id: true, name: true, role: true } } },
        orderBy: { createdAt: 'asc' },
      },
    },
  });

  if (!ticket) return null;

  // Employees can only see their own tickets
  if (requestorRole === 'employee' && ticket.assignedUserId !== requestorId) {
    return null;
  }

  // Compute editable fields for this ticket/actor
  const editContext: EditContext = {
    status: ticket.status as import('@household/domain').TicketStatus,
    assignedUserId: ticket.assignedUserId ?? undefined,
    createdById: ticket.createdById,
    hasPhotos: ticket.photos.length > 0,
  };
  const editableFields = getEditableFields(
    requestorRole as import('@household/domain').Role,
    editContext,
    requestorId
  );

  return { ...ticket, editableFields };
}

export interface EditTicketInput {
  ticketId: string;
  actorId: string;
  actorRole: string;
  changes: Partial<{
    title: string;
    description: string;
    severity: Severity;
    area: string;
    category: string;
    assignedUserId: string | null;
    dueAt: Date | null;
    isInspection: boolean;
  }>;
}

/**
 * Edits ticket fields with permission checks and change logging.
 */
export async function editTicket(input: EditTicketInput): Promise<Ticket> {
  const { ticketId, actorId, actorRole, changes } = input;

  const dbAny = prisma as any;
  const ticket = await dbAny.ticket.findUnique({
    where: { id: ticketId },
    include: { photos: { select: { id: true } } },
  });

  if (!ticket) {
    throw new Error(`Ticket ${ticketId} not found`);
  }

  const editContext: EditContext = {
    status: ticket.status as import('@household/domain').TicketStatus,
    assignedUserId: ticket.assignedUserId ?? undefined,
    createdById: ticket.createdById,
    hasPhotos: ticket.photos.length > 0,
  };

  const fieldNames = Object.keys(changes);
  validateEdit(
    actorRole as import('@household/domain').Role,
    editContext,
    actorId,
    fieldNames
  );

  // Build change log entries by comparing old vs new
  const changeLogs: Array<{ fieldName: string; oldValue: string | null; newValue: string | null }> = [];
  const updateData: Record<string, unknown> = {};

  for (const field of fieldNames) {
    const newVal = (changes as Record<string, unknown>)[field];
    const oldVal = ticket[field];

    // Only log if actually changed
    const oldStr = oldVal == null ? null : String(oldVal instanceof Date ? oldVal.toISOString() : oldVal);
    const newStr = newVal == null ? null : String(newVal instanceof Date ? (newVal as Date).toISOString() : newVal);

    if (oldStr !== newStr) {
      changeLogs.push({ fieldName: field, oldValue: oldStr, newValue: newStr });
      updateData[field] = newVal;
    }
  }

  if (changeLogs.length === 0) {
    return ticket;
  }

  // If area/category changed, re-run repeat issue detection
  if (updateData.area || updateData.category) {
    const newArea = (updateData.area as string) ?? ticket.area;
    const newCategory = (updateData.category as string) ?? ticket.category;

    const recentClosed = await prisma.ticket.findMany({
      where: {
        area: newArea,
        category: newCategory,
        status: 'closed',
        closedAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
        id: { not: ticketId },
      },
      select: { id: true, area: true, category: true, closedAt: true },
    });

    const repeatResult = isRepeatIssue(
      { area: newArea, category: newCategory, createdAt: new Date() },
      recentClosed.map((t) => ({
        id: t.id,
        area: t.area,
        category: t.category,
        closedAt: t.closedAt!,
      }))
    );

    updateData.isRepeatIssue = repeatResult.isRepeat;
    updateData.previousTicketId = repeatResult.previousTicketId ?? null;
  }

  // Persist everything in a transaction
  const editedFields = changeLogs.map((c) => c.fieldName).join(', ');

  const [updated] = await (prisma as any).$transaction([
    (prisma as any).ticket.update({
      where: { id: ticketId },
      data: updateData,
    }),
    ...(changeLogs.map((log) =>
      (prisma as any).ticketFieldChangeLog.create({
        data: {
          ticketId,
          changedById: actorId,
          fieldName: log.fieldName,
          oldValue: log.oldValue,
          newValue: log.newValue,
        },
      })
    )),
    prisma.ticketAuditLog.create({
      data: {
        ticketId,
        changedById: actorId,
        fromStatus: ticket.status,
        toStatus: ticket.status,
        note: `edited: ${editedFields}`,
      },
    }),
  ]);

  return updated;
}

export async function getFieldChanges(ticketId: string) {
  return (prisma as any).ticketFieldChangeLog.findMany({
    where: { ticketId },
    include: { changedBy: { select: { id: true, name: true, role: true } } },
    orderBy: { createdAt: 'desc' },
  });
}
