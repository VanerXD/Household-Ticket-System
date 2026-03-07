import { describe, it, expect } from 'vitest';
import {
  getEditableFields,
  validateEdit,
  TicketEditError,
} from '../ticketEditPermissions';
import type { EditContext } from '../ticketEditPermissions';

const baseContext: EditContext = {
  status: 'open',
  assignedUserId: 'emp-1',
  createdById: 'auth-1',
  hasPhotos: false,
};

describe('ticketEditPermissions', () => {
  // ─── Authority editable fields ──────────────────────────────────────────

  describe('authority (mother/father)', () => {
    it('open: all fields editable', () => {
      const fields = getEditableFields('mother', baseContext, 'auth-1');
      expect(fields).toContain('title');
      expect(fields).toContain('description');
      expect(fields).toContain('severity');
      expect(fields).toContain('area');
      expect(fields).toContain('category');
      expect(fields).toContain('assignedUserId');
      expect(fields).toContain('dueAt');
      expect(fields).toContain('isInspection');
    });

    it('in_progress without photos: area/category editable', () => {
      const ctx: EditContext = { ...baseContext, status: 'in_progress', hasPhotos: false };
      const fields = getEditableFields('father', ctx, 'auth-1');
      expect(fields).toContain('area');
      expect(fields).toContain('category');
      expect(fields).toContain('title');
      expect(fields).toContain('severity');
      expect(fields).not.toContain('isInspection');
    });

    it('in_progress with photos: area/category NOT editable', () => {
      const ctx: EditContext = { ...baseContext, status: 'in_progress', hasPhotos: true };
      const fields = getEditableFields('mother', ctx, 'auth-1');
      expect(fields).not.toContain('area');
      expect(fields).not.toContain('category');
      expect(fields).toContain('title');
      expect(fields).toContain('severity');
    });

    it('needs_review: title, description, severity, assignedUserId, dueAt', () => {
      const ctx: EditContext = { ...baseContext, status: 'needs_review' };
      const fields = getEditableFields('mother', ctx, 'auth-1');
      expect(fields).toContain('title');
      expect(fields).toContain('description');
      expect(fields).toContain('severity');
      expect(fields).toContain('assignedUserId');
      expect(fields).toContain('dueAt');
      expect(fields).not.toContain('area');
      expect(fields).not.toContain('category');
      expect(fields).not.toContain('isInspection');
    });

    it('closed: nothing editable', () => {
      const ctx: EditContext = { ...baseContext, status: 'closed' };
      const fields = getEditableFields('mother', ctx, 'auth-1');
      expect(fields).toEqual([]);
    });

    it('skipped: nothing editable', () => {
      const ctx: EditContext = { ...baseContext, status: 'skipped' };
      const fields = getEditableFields('father', ctx, 'auth-1');
      expect(fields).toEqual([]);
    });
  });

  // ─── Employee editable fields ──────────────────────────────────────────

  describe('employee', () => {
    it('open, own ticket: title and description only', () => {
      const fields = getEditableFields('employee', baseContext, 'emp-1');
      expect(fields).toContain('title');
      expect(fields).toContain('description');
      expect(fields).not.toContain('severity');
      expect(fields).not.toContain('area');
      expect(fields).not.toContain('assignedUserId');
    });

    it('open, not own ticket: nothing editable', () => {
      const fields = getEditableFields('employee', baseContext, 'other-emp');
      expect(fields).toEqual([]);
    });

    it('in_progress, own ticket (assigned): title and description', () => {
      const ctx: EditContext = { ...baseContext, status: 'in_progress' };
      const fields = getEditableFields('employee', ctx, 'emp-1');
      expect(fields).toContain('title');
      expect(fields).toContain('description');
    });

    it('in_progress, own ticket (creator): title and description', () => {
      const ctx: EditContext = { ...baseContext, status: 'in_progress', assignedUserId: 'other' };
      const fields = getEditableFields('employee', ctx, 'auth-1');
      expect(fields).toContain('title');
      expect(fields).toContain('description');
    });

    it('needs_review, own ticket: title and description', () => {
      const ctx: EditContext = { ...baseContext, status: 'needs_review' };
      const fields = getEditableFields('employee', ctx, 'emp-1');
      expect(fields).toContain('title');
      expect(fields).toContain('description');
    });

    it('closed: nothing editable', () => {
      const ctx: EditContext = { ...baseContext, status: 'closed' };
      const fields = getEditableFields('employee', ctx, 'emp-1');
      expect(fields).toEqual([]);
    });
  });

  // ─── validateEdit ──────────────────────────────────────────────────────

  describe('validateEdit', () => {
    it('does not throw for valid edits', () => {
      expect(() =>
        validateEdit('mother', baseContext, 'auth-1', ['title', 'severity'])
      ).not.toThrow();
    });

    it('throws TicketEditError for unauthorized field', () => {
      expect(() =>
        validateEdit('employee', baseContext, 'emp-1', ['severity'])
      ).toThrow(TicketEditError);
    });

    it('throws for terminal state', () => {
      const ctx: EditContext = { ...baseContext, status: 'closed' };
      expect(() =>
        validateEdit('mother', ctx, 'auth-1', ['title'])
      ).toThrow(TicketEditError);
    });

    it('throws for employee editing non-own ticket', () => {
      expect(() =>
        validateEdit('employee', baseContext, 'other-emp', ['title'])
      ).toThrow(TicketEditError);
    });

    it('error message mentions field name', () => {
      try {
        validateEdit('employee', baseContext, 'emp-1', ['severity']);
      } catch (e) {
        expect(e).toBeInstanceOf(TicketEditError);
        expect((e as Error).message).toContain('severity');
      }
    });

    it('error message mentions terminal state', () => {
      const ctx: EditContext = { ...baseContext, status: 'skipped' };
      try {
        validateEdit('mother', ctx, 'auth-1', ['title']);
      } catch (e) {
        expect(e).toBeInstanceOf(TicketEditError);
        expect((e as Error).message).toContain('skipped');
      }
    });
  });
});
