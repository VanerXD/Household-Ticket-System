import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';
import {
  getTemplates,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  generateDueInstances,
  toggleChecklistItem,
} from '../services/recurringService';

const router = Router();

const createTemplateSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().default(''),
  frequency: z.enum(['daily', 'weekly', 'monthly', 'custom']).default('daily'),
  assignedRoles: z.array(z.enum(['mother', 'father', 'employee'])).default([]),
  assignedUserId: z.string().optional(),
  isInspection: z.boolean().default(false),
  severityDefault: z.enum(['minor', 'needs_fix_today', 'immediate_interrupt']).default('minor'),
  area: z.string().min(1),
  category: z.string().min(1),
  checklistItems: z.array(z.string().min(1)).default([]),
});

// GET /api/recurring/templates
router.get('/templates', authenticate, async (_req: Request, res: Response): Promise<void> => {
  const templates = await getTemplates();
  res.json({ success: true, data: { templates } });
});

// POST /api/recurring/templates — authority only
router.post(
  '/templates',
  authenticate,
  requireRole('mother', 'father'),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = createTemplateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: { code: 4001, message: 'Validation failed', details: parsed.error.flatten() } });
      return;
    }

    const template = await createTemplate({
      ...parsed.data,
      createdById: req.user.sub,
    });

    res.status(201).json({ success: true, data: { template } });
  }
);

// PATCH /api/recurring/templates/:id — authority only
router.patch(
  '/templates/:id',
  authenticate,
  requireRole('mother', 'father'),
  async (req: Request, res: Response): Promise<void> => {
    const { checklistItems, ...rest } = req.body;
    const template = await updateTemplate(req.params.id, {
      ...rest,
      checklistItems: Array.isArray(checklistItems) ? checklistItems : undefined,
    });
    res.json({ success: true, data: { template } });
  }
);

// PATCH /api/recurring/checklist/:itemId — toggle a ticket checklist item
router.patch(
  '/checklist/:itemId',
  authenticate,
  async (req: Request, res: Response): Promise<void> => {
    const { checked } = req.body;
    if (typeof checked !== 'boolean') {
      res.status(400).json({ success: false, error: { code: 4001, message: 'checked must be boolean' } });
      return;
    }
    const item = await toggleChecklistItem(req.params.itemId, checked);
    res.json({ success: true, data: { item } });
  }
);

// DELETE /api/recurring/templates/:id — authority only (soft-delete: marks inactive)
router.delete(
  '/templates/:id',
  authenticate,
  requireRole('mother', 'father'),
  async (req: Request, res: Response): Promise<void> => {
    await deleteTemplate(req.params.id);
    res.json({ success: true });
  }
);

// POST /api/recurring/instances/generate — authority only, manual trigger
router.post(
  '/instances/generate',
  authenticate,
  requireRole('mother', 'father'),
  async (_req: Request, res: Response): Promise<void> => {
    const count = await generateDueInstances();
    res.json({ success: true, data: { generated: count } });
  }
);

export default router;
