import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import multer from 'multer';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';
import {
  createTicket,
  transitionTicket,
  editTicket,
  getTickets,
  getTicketById,
  getFieldChanges,
  TicketTransitionError,
  TicketEditError,
} from '../services/ticketService';
import { AppError, ErrorCode } from '../errors/AppError';
import { prisma } from '../lib/prisma';
import type { TicketStatus, Severity } from '@prisma/client';

const router = Router();

const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('audio/')) {
      cb(null, true);
    } else {
      cb(new Error('Only audio files are allowed'));
    }
  },
});

const createTicketSchema = z.object({
  title: z.string().min(1).max(255),
  description: z.string().default(''),
  area: z.string().min(1),
  category: z.string().min(1),
  severity: z.enum(['minor', 'needs_fix_today', 'immediate_interrupt']),
  isInspection: z.boolean().default(false),
  assignedUserId: z.string().optional(),
  dueAt: z.string().datetime().optional(),
});

const transitionSchema = z.object({
  status: z.enum(['open', 'in_progress', 'needs_review', 'closed', 'skipped']),
  note: z.string().optional(),
});

// GET /api/tickets
router.get('/', authenticate, async (req: Request, res: Response): Promise<void> => {
  const { status, assignedUserId, area } = req.query;

  const tickets = await getTickets({
    status: status as TicketStatus | undefined,
    assignedUserId: assignedUserId as string | undefined,
    area: area as string | undefined,
    requestorId: req.user.sub,
    requestorRole: req.user.role,
  });

  res.json({ success: true, data: { tickets } });
});

// GET /api/tickets/:id
router.get('/:id', authenticate, async (req: Request, res: Response): Promise<void> => {
  const ticket = await getTicketById(req.params.id, req.user.sub, req.user.role);

  if (!ticket) {
    res.status(404).json({ success: false, error: { code: 4004, message: 'Ticket not found' } });
    return;
  }

  res.json({ success: true, data: { ticket } });
});

// GET /api/tickets/:id/audit — authority only
router.get(
  '/:id/audit',
  authenticate,
  requireRole('mother', 'father'),
  async (req: Request, res: Response): Promise<void> => {
    const logs = await prisma.ticketAuditLog.findMany({
      where: { ticketId: req.params.id },
      include: { changedBy: { select: { id: true, name: true, role: true } } },
      orderBy: { createdAt: 'asc' },
    });

    res.json({ success: true, data: { auditLogs: logs } });
  }
);

// GET /api/tickets/:id/changes — authority only, field change history
router.get(
  '/:id/changes',
  authenticate,
  requireRole('mother', 'father'),
  async (req: Request, res: Response): Promise<void> => {
    const changes = await getFieldChanges(req.params.id);
    res.json({ success: true, data: { changes } });
  }
);

// POST /api/tickets
router.post('/', authenticate, async (req: Request, res: Response): Promise<void> => {
  const parsed = createTicketSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: { code: 4001, message: 'Validation failed', details: parsed.error.flatten() } });
    return;
  }

  try {
    const ticket = await createTicket({
      ...parsed.data,
      dueAt: parsed.data.dueAt ? new Date(parsed.data.dueAt) : undefined,
      createdById: req.user.sub,
      creatorRole: req.user.role,
    });

    res.status(201).json({ success: true, data: { ticket } });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create ticket';
    res.status(400).json({ success: false, error: { code: 4001, message } });
  }
});

// DELETE /api/tickets/:id — mother only, any state
router.delete(
  '/:id',
  authenticate,
  requireRole('mother'),
  async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const ticket = await prisma.ticket.findUnique({ where: { id } });
    if (!ticket) {
      res.status(404).json({ success: false, error: { code: 4004, message: 'Ticket not found' } });
      return;
    }
    // Delete dependents first (no cascade on audit log by design)
    await prisma.ticketPhoto.deleteMany({ where: { ticketId: id } });
    await prisma.ticketAuditLog.deleteMany({ where: { ticketId: id } });
    await (prisma as any).ticketFieldChangeLog.deleteMany({ where: { ticketId: id } });
    await prisma.recurringInstance.deleteMany({ where: { ticketId: id } });
    await prisma.ticket.delete({ where: { id } });

    // If this was a recurring instance, deactivate the template so no new instances
    // are generated and it disappears from the Recurring tab
    if (ticket.recurringTemplateId) {
      await (prisma as any).recurringTemplate.update({
        where: { id: ticket.recurringTemplateId },
        data: { isActive: false },
      });
    }

    res.json({ success: true, data: { message: 'Ticket deleted' } });
  }
);

// PATCH /api/tickets/:id — edit ticket fields
const editTicketSchema = z.object({
  title: z.string().min(1).max(255).optional(),
  description: z.string().optional(),
  severity: z.enum(['minor', 'needs_fix_today', 'immediate_interrupt']).optional(),
  area: z.string().min(1).optional(),
  category: z.string().min(1).optional(),
  assignedUserId: z.string().nullable().optional(),
  dueAt: z.string().datetime().nullable().optional(),
  isInspection: z.boolean().optional(),
});

router.patch('/:id', authenticate, async (req: Request, res: Response): Promise<void> => {
  const parsed = editTicketSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: { code: 4001, message: 'Validation failed', details: parsed.error.flatten() } });
    return;
  }

  const changes: Record<string, unknown> = { ...parsed.data };
  if (changes.dueAt !== undefined) {
    changes.dueAt = changes.dueAt ? new Date(changes.dueAt as string) : null;
  }

  try {
    const ticket = await editTicket({
      ticketId: req.params.id,
      actorId: req.user.sub,
      actorRole: req.user.role,
      changes: changes as any,
    });

    res.json({ success: true, data: { ticket } });
  } catch (err) {
    if (err instanceof TicketEditError) {
      res.status(403).json({ success: false, error: { code: 4003, message: err.message } });
      return;
    }
    const message = err instanceof Error ? err.message : 'Edit failed';
    res.status(400).json({ success: false, error: { code: 4001, message } });
  }
});

// PATCH /api/tickets/:id/status
router.patch('/:id/status', authenticate, async (req: Request, res: Response): Promise<void> => {
  const parsed = transitionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: { code: 4001, message: 'Validation failed', details: parsed.error.flatten() } });
    return;
  }

  try {
    const ticket = await transitionTicket({
      ticketId: req.params.id,
      toStatus: parsed.data.status,
      actorId: req.user.sub,
      actorRole: req.user.role,
      note: parsed.data.note,
    });

    res.json({ success: true, data: { ticket } });
  } catch (err) {
    if (err instanceof TicketTransitionError) {
      res.status(422).json({ success: false, error: { code: 4221, message: err.message } });
      return;
    }
    const message = err instanceof Error ? err.message : 'Transition failed';
    res.status(400).json({ success: false, error: { code: 4001, message } });
  }
});

// POST /api/tickets/:id/voice — attach a voice memo (base64 audio) to a ticket
router.post(
  '/:id/voice',
  authenticate,
  audioUpload.single('audio'),
  async (req: Request, res: Response): Promise<void> => {
    if (!req.file) {
      res.status(400).json({ success: false, error: { code: 4001, message: 'No audio file provided' } });
      return;
    }

    const ticket = await prisma.ticket.findUnique({ where: { id: req.params.id } });
    if (!ticket) {
      res.status(404).json({ success: false, error: { code: 4004, message: 'Ticket not found' } });
      return;
    }

    const voiceMemoUrl = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;

    await prisma.ticket.update({
      where: { id: req.params.id },
      data: { voiceMemoUrl },
    });

    res.json({ success: true, data: { voiceMemoUrl } });
  }
);

export default router;
