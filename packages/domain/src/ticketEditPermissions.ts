// Ticket Edit Permissions
// Pure function — no framework imports.
// Determines which fields are editable based on role, ticket status, and ownership.

export type Role = 'mother' | 'father' | 'employee';
export type TicketStatus = 'open' | 'in_progress' | 'needs_review' | 'closed' | 'skipped';

export type EditableField =
  | 'title'
  | 'description'
  | 'severity'
  | 'area'
  | 'category'
  | 'assignedUserId'
  | 'dueAt'
  | 'isInspection';

export interface EditContext {
  status: TicketStatus;
  assignedUserId?: string;
  createdById: string;
  hasPhotos: boolean;
}

export class TicketEditError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TicketEditError';
  }
}

function isAuthority(role: Role): boolean {
  return role === 'mother' || role === 'father';
}

function isOwnTicket(actorId: string, ctx: EditContext): boolean {
  return ctx.assignedUserId === actorId || ctx.createdById === actorId;
}

/**
 * Returns the list of fields that can be edited given role, context, and actor.
 */
export function getEditableFields(
  role: Role,
  context: EditContext,
  actorId: string
): EditableField[] {
  const { status, hasPhotos } = context;

  // Terminal states: nothing editable
  if (status === 'closed' || status === 'skipped') {
    return [];
  }

  const fields: EditableField[] = [];

  if (isAuthority(role)) {
    // Authority can always edit title/description in non-terminal states
    fields.push('title', 'description', 'severity', 'assignedUserId', 'dueAt');

    if (status === 'open') {
      fields.push('area', 'category', 'isInspection');
    } else if (status === 'in_progress') {
      // area/category only if no photos uploaded yet
      if (!hasPhotos) {
        fields.push('area', 'category');
      }
    }
    // needs_review: title, description, severity, assignedUserId, dueAt only (already added)
  } else {
    // Employee: only title/description on own tickets
    if (isOwnTicket(actorId, context)) {
      if (status === 'open' || status === 'in_progress' || status === 'needs_review') {
        fields.push('title', 'description');
      }
    }
  }

  return fields;
}

/**
 * Validates that the given field names are editable. Throws TicketEditError if not.
 */
export function validateEdit(
  role: Role,
  context: EditContext,
  actorId: string,
  fieldNames: string[]
): void {
  if (context.status === 'closed' || context.status === 'skipped') {
    throw new TicketEditError(
      `Cannot edit ticket: status '${context.status}' is a terminal state.`
    );
  }

  const allowed = getEditableFields(role, context, actorId);

  for (const field of fieldNames) {
    if (!allowed.includes(field as EditableField)) {
      throw new TicketEditError(
        `Field '${field}' is not editable in status '${context.status}' for role '${role}'.`
      );
    }
  }
}
