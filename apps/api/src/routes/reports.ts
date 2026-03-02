import { Router, Request, Response } from 'express';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';
import { prisma } from '../lib/prisma';
import { computeScore } from '@household/domain';
import type { TicketHistory, TicketEventType, Severity } from '@household/domain';

const router = Router();

// GET /api/reports/weekly?weekOffset=0
router.get(
  '/weekly',
  authenticate,
  requireRole('mother', 'father'),
  async (req: Request, res: Response): Promise<void> => {
    const weekOffset = parseInt((req.query.weekOffset as string) ?? '0', 10);

    const now = new Date();
    const weekStart = new Date(now);
    weekStart.setDate(now.getDate() - now.getDay() - weekOffset * 7);
    weekStart.setHours(0, 0, 0, 0);
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekStart.getDate() + 7);

    const periodFilter = { createdAt: { gte: weekStart, lt: weekEnd } };

    // --- Summary counts ---
    const [openCount, inProgressCount, closedCount, skippedCount, rejectionLogs] = await Promise.all([
      prisma.ticket.count({ where: { ...periodFilter, status: 'open' } }),
      prisma.ticket.count({ where: { ...periodFilter, status: 'in_progress' } }),
      prisma.ticket.count({ where: { ...periodFilter, status: 'closed' } }),
      prisma.ticket.count({ where: { ...periodFilter, status: 'skipped' } }),
      prisma.ticketAuditLog.count({
        where: { fromStatus: 'needs_review', toStatus: 'in_progress', createdAt: { gte: weekStart, lt: weekEnd } },
      }),
    ]);

    // --- Per-employee stats via domain computeScore() (single source of truth) ---
    const employees = await prisma.user.findMany({
      where: { role: 'employee' },
      select: { id: true, name: true, specialty: true },
    });

    const employeeStats = await Promise.all(
      employees.map(async (emp) => {
        // Fetch all tickets for this employee this period, with audit logs
        const tickets = await prisma.ticket.findMany({
          where: { assignedUserId: emp.id, createdAt: { gte: weekStart, lt: weekEnd } },
          include: { auditLogs: { orderBy: { createdAt: 'asc' } } },
        });

        // Build TicketHistory[] — same shape as scoringService.ts
        const history: TicketHistory[] = tickets.map((ticket) => {
          const events: TicketEventType[] = [];
          for (const log of ticket.auditLogs) {
            if (log.fromStatus === 'needs_review' && log.toStatus === 'in_progress') {
              events.push('rejection');
            }
          }
          if (ticket.status === 'closed' || ticket.status === 'needs_review') {
            events.push('completed');
          }
          if (ticket.status === 'skipped') {
            events.push('skipped');
          }
          const submittedLog = ticket.auditLogs.find((l) => l.toStatus === 'needs_review');
          return {
            id: ticket.id,
            severity: ticket.severity as Severity,
            isRecurring: !!ticket.recurringTemplateId,
            isInspection: ticket.isInspection,
            openedAt: ticket.createdAt,
            submittedAt: submittedLog?.createdAt,
            dueAt: ticket.dueAt ?? undefined,
            events,
            wasSkipped: ticket.status === 'skipped',
          };
        });

        // Single call to the canonical scoring engine
        const breakdown = computeScore({
          tickets: history,
          period: { start: weekStart, end: weekEnd },
          completedCount: 0,
          maxCompletedByAnyUser: 0,
        });

        // Derive display counts from the history
        const rejected = history.reduce((n, t) => n + t.events.filter((e) => e === 'rejection').length, 0);
        const skipped  = history.filter((t) => t.wasSkipped).length;
        const closed   = tickets.filter((t) => t.status === 'closed').length;
        const open     = tickets.filter((t) => t.status === 'open').length;

        const qualityPenalty     = Math.abs(breakdown.quality);
        const consistencyPenalty = Math.abs(breakdown.consistency);
        const latePenalty        = Math.abs(breakdown.speed);
        const totalPenalty       = qualityPenalty + consistencyPenalty + latePenalty;

        return {
          user: emp,
          open,
          closed,
          skipped,
          rejected,
          daysLate: breakdown.daysLate,
          qualityPenalty,
          consistencyPenalty,
          latePenalty,
          totalPenalty,
          bonus: breakdown.volume,
          scoreImpact: breakdown.total - 100,
        };
      })
    );

    // --- Repeat issues ---
    const repeatIssues = await prisma.ticket.findMany({
      where: { ...periodFilter, isRepeatIssue: true },
      select: {
        id: true, title: true, area: true, category: true,
        previousTicketId: true, createdAt: true, severity: true,
        assignedUser: { select: { name: true } },
      },
    });

    // --- Trends & patterns ---
    const ticketsThisWeek = await prisma.ticket.findMany({
      where: periodFilter,
      select: { area: true, category: true, status: true, severity: true, dueAt: true },
    });

    const areaMap: Record<string, { total: number; skipped: number; rejected: number }> = {};
    for (const t of ticketsThisWeek) {
      const key = `${t.area} › ${t.category}`;
      if (!areaMap[key]) areaMap[key] = { total: 0, skipped: 0, rejected: 0 };
      areaMap[key].total++;
      if (t.status === 'skipped') areaMap[key].skipped++;
    }
    const areaRejections = await prisma.ticketAuditLog.findMany({
      where: { fromStatus: 'needs_review', toStatus: 'in_progress', createdAt: { gte: weekStart, lt: weekEnd } },
      include: { ticket: { select: { area: true, category: true } } },
    });
    for (const log of areaRejections) {
      const key = `${log.ticket.area} › ${log.ticket.category}`;
      if (areaMap[key]) areaMap[key].rejected++;
    }
    const hotSpots = Object.entries(areaMap)
      .map(([area, stats]) => ({ area, ...stats, issueScore: stats.skipped + stats.rejected }))
      .filter((a) => a.issueScore > 0)
      .sort((a, b) => b.issueScore - a.issueScore)
      .slice(0, 3);

    const overdueCount = await prisma.ticket.count({
      where: { dueAt: { lt: now }, status: { notIn: ['closed', 'skipped'] } },
    });

    const noCompletions = employeeStats
      .filter((s) => s.closed === 0 && (s.open > 0 || s.skipped > 0))
      .map((s) => s.user.name);

    const mostPenalized = [...employeeStats].sort((a, b) => b.totalPenalty - a.totalPenalty)[0];

    res.json({
      success: true,
      data: {
        period: { start: weekStart, end: weekEnd },
        summary: {
          open: openCount,
          inProgress: inProgressCount,
          closed: closedCount,
          skipped: skippedCount,
          reopened: rejectionLogs,
        },
        employeeStats,
        repeatIssues,
        trends: {
          hotSpots,
          overdueCount,
          noCompletions,
          mostPenalized: mostPenalized?.totalPenalty > 0 ? mostPenalized : null,
        },
      },
    });
  }
);

export default router;
