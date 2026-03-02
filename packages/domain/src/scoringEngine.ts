// Scoring Engine
// Pure function — no framework imports.
// Rules (plain English):
//   Base score: 100 pts
//   Each rejection:    −10 pts × severity multiplier
//   Each skipped recurring task: −5 pts × severity multiplier
//   Each day late per task:      −3 pts × severity multiplier
//   Perfect period bonus:        +5 pts (if at least 1 ticket and no violations)
//
// Severity multipliers (from spec):
//   minor:               1×
//   needs_fix_today:     2×
//   immediate_interrupt: 4×

export type Severity = 'minor' | 'needs_fix_today' | 'immediate_interrupt';
export type TicketStatus = 'open' | 'in_progress' | 'needs_review' | 'closed' | 'skipped';

export interface Period {
  start: Date;
  end: Date;
}

export type TicketEventType =
  | 'rejection'           // needs_review → in_progress by authority
  | 'failed_inspection'   // authority closed with rejectedInspection=true
  | 'completed'           // reached needs_review (submitted for review)
  | 'skipped';            // recurring instance skipped

export interface TicketHistory {
  id: string;
  severity: Severity;
  isRecurring: boolean;
  isInspection: boolean;

  openedAt: Date;
  submittedAt?: Date;
  /** If set, used as the lateness deadline instead of openedAt + DEADLINE_MS[severity] */
  dueAt?: Date;

  events: TicketEventType[];
  wasSkipped: boolean;
  rejectedInspection?: boolean;
}

export interface ScoreBreakdown {
  quality: number;     // rejection deductions (0 or negative)
  consistency: number; // skip deductions (0 or negative)
  speed: number;       // lateness deductions (0 or negative)
  volume: number;      // perfect-period bonus (0 or +5)
  total: number;       // 100 + quality + consistency + speed + volume
  daysLate: number;    // total calendar days late across all tickets (for display)
}

// Deadline for each severity (ms) — used for speed penalty
const DEADLINE_MS: Record<Severity, number> = {
  immediate_interrupt: 2  * 60 * 60 * 1000,  // 2 hours
  needs_fix_today:     8  * 60 * 60 * 1000,  // 8 hours
  minor:               48 * 60 * 60 * 1000,  // 48 hours
};

// Severity multipliers — more severe = heavier penalty
const SEVERITY_MULT: Record<Severity, number> = {
  minor:               1,
  needs_fix_today:     2,
  immediate_interrupt: 4,
};

export interface ScoringInput {
  tickets: TicketHistory[];
  period: Period;
  /** Kept for interface compatibility — not used in simplified model */
  completedCount: number;
  /** Kept for interface compatibility — not used in simplified model */
  maxCompletedByAnyUser: number;
}

/**
 * Compute a score for a user in a period.
 * Penalties are weighted by severity so more urgent failures cost more.
 * Pure function — no side effects.
 */
export function computeScore(input: ScoringInput): ScoreBreakdown {
  const { tickets } = input;

  // Quality: -10 per rejection × severity multiplier
  const qualityLoss = tickets.reduce((sum, t) => {
    const count = t.events.filter((e) => e === 'rejection').length;
    return sum + count * 10 * SEVERITY_MULT[t.severity];
  }, 0);
  const quality = qualityLoss > 0 ? -qualityLoss : 0;

  // Consistency: -5 per skipped recurring task × severity multiplier
  const consistencyLoss = tickets.reduce((sum, t) => {
    if (!t.isRecurring || !t.wasSkipped) return sum;
    return sum + 5 * SEVERITY_MULT[t.severity];
  }, 0);
  const consistency = consistencyLoss > 0 ? -consistencyLoss : 0;

  // Speed: -3 per calendar day over the severity deadline × severity multiplier
  // If a ticket has an explicit dueAt, use that as the deadline; otherwise openedAt + DEADLINE_MS[severity]
  let totalLatePenalty = 0;
  let totalDaysLate = 0;
  for (const ticket of tickets) {
    if (!ticket.submittedAt) continue;
    const deadlineAt = ticket.dueAt
      ? ticket.dueAt
      : new Date(ticket.openedAt.getTime() + DEADLINE_MS[ticket.severity]);
    const overMs = ticket.submittedAt.getTime() - deadlineAt.getTime();
    if (overMs > 0) {
      const daysLate = Math.ceil(overMs / (24 * 60 * 60 * 1000));
      totalDaysLate += daysLate;
      totalLatePenalty += daysLate * 3 * SEVERITY_MULT[ticket.severity];
    }
  }
  const speed = totalLatePenalty > 0 ? -totalLatePenalty : 0;

  // Bonus: +5 if there was work to do and zero violations this period
  const perfect =
    tickets.length > 0 &&
    quality === 0 &&
    consistency === 0 &&
    totalDaysLate === 0;
  const volume = perfect ? 5 : 0;

  const total = 100 + quality + consistency + speed + volume;

  return { quality, consistency, speed, volume, total, daysLate: totalDaysLate };
}
