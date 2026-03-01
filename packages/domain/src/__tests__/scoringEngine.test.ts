import { describe, it, expect } from 'vitest';
import { computeScore } from '../scoringEngine';
import type { TicketHistory, ScoringInput } from '../scoringEngine';

const period = {
  start: new Date('2024-01-08T00:00:00Z'),
  end:   new Date('2024-01-15T23:59:59Z'),
};

function makeTicket(overrides: Partial<TicketHistory> = {}): TicketHistory {
  return {
    id: 'ticket-1',
    severity: 'minor',
    isRecurring: false,
    isInspection: false,
    openedAt:    new Date('2024-01-10T08:00:00Z'),
    submittedAt: new Date('2024-01-10T10:00:00Z'), // 2h, well within 48h minor deadline
    events: ['completed'],
    wasSkipped: false,
    ...overrides,
  };
}

function makeInput(overrides: Partial<ScoringInput> = {}): ScoringInput {
  return {
    tickets: [],
    period,
    completedCount: 0,
    maxCompletedByAnyUser: 0,
    ...overrides,
  };
}

describe('scoringEngine (severity-weighted)', () => {

  // ─── No tickets ─────────────────────────────────────────────────────────────

  describe('no tickets', () => {
    it('returns zero deductions and no bonus with no tickets', () => {
      const result = computeScore(makeInput());
      expect(result.quality).toBe(0);
      expect(result.consistency).toBe(0);
      expect(result.speed).toBe(0);
      expect(result.volume).toBe(0);
    });

    it('total = 100 with no tickets (base score, no penalty, no bonus)', () => {
      const result = computeScore(makeInput());
      expect(result.total).toBe(100);
    });
  });

  // ─── Quality (rejections) ────────────────────────────────────────────────────

  describe('quality — rejection penalties with severity multipliers', () => {
    it('one minor rejection → quality = -10 (1×), total = 90', () => {
      const ticket = makeTicket({ severity: 'minor', events: ['rejection'] });
      const result = computeScore(makeInput({ tickets: [ticket] }));
      expect(result.quality).toBe(-10);
      expect(result.total).toBe(90);
    });

    it('one needs_fix_today rejection → quality = -20 (2×), total = 80', () => {
      const ticket = makeTicket({ severity: 'needs_fix_today', events: ['rejection'] });
      const result = computeScore(makeInput({ tickets: [ticket] }));
      expect(result.quality).toBe(-20);
      expect(result.total).toBe(80);
    });

    it('one immediate_interrupt rejection → quality = -40 (4×), total = 60', () => {
      const ticket = makeTicket({ severity: 'immediate_interrupt', events: ['rejection'] });
      const result = computeScore(makeInput({ tickets: [ticket] }));
      expect(result.quality).toBe(-40);
      expect(result.total).toBe(60);
    });

    it('two minor rejections → quality = -20', () => {
      const tickets = [
        makeTicket({ id: 't1', severity: 'minor', events: ['rejection'] }),
        makeTicket({ id: 't2', severity: 'minor', events: ['rejection'] }),
      ];
      const result = computeScore(makeInput({ tickets }));
      expect(result.quality).toBe(-20);
      expect(result.total).toBe(80);
    });

    it('mixed severity rejections are summed correctly', () => {
      const minor     = makeTicket({ id: 't1', severity: 'minor',               events: ['rejection'] }); // -10
      const urgent    = makeTicket({ id: 't2', severity: 'needs_fix_today',     events: ['rejection'] }); // -20
      const interrupt = makeTicket({ id: 't3', severity: 'immediate_interrupt', events: ['rejection'] }); // -40
      const result = computeScore(makeInput({ tickets: [minor, urgent, interrupt] }));
      expect(result.quality).toBe(-70); // -10 -20 -40
    });

    it('failed_inspection does NOT affect score (not a rejection event)', () => {
      const ticket = makeTicket({ events: ['failed_inspection'] });
      const result = computeScore(makeInput({ tickets: [ticket] }));
      expect(result.quality).toBe(0);
    });

    it('quality can go deeply negative with many rejections', () => {
      const tickets = Array.from({ length: 5 }, (_, i) =>
        makeTicket({ id: `t${i}`, severity: 'minor', events: ['rejection', 'rejection'] })
      );
      const result = computeScore(makeInput({ tickets }));
      expect(result.quality).toBe(-100); // 10 × -10 = -100
      expect(result.total).toBe(0);
    });
  });

  // ─── Consistency (skips) ─────────────────────────────────────────────────────

  describe('consistency — skip penalties with severity multipliers', () => {
    it('no skipped recurring tasks → consistency = 0', () => {
      const ticket = makeTicket({ isRecurring: true, wasSkipped: false });
      const result = computeScore(makeInput({ tickets: [ticket] }));
      expect(result.consistency).toBe(0);
    });

    it('one minor skipped recurring → consistency = -5 (1×)', () => {
      const ticket = makeTicket({ severity: 'minor', isRecurring: true, wasSkipped: true });
      const result = computeScore(makeInput({ tickets: [ticket] }));
      expect(result.consistency).toBe(-5);
      expect(result.total).toBe(95);
    });

    it('one needs_fix_today skipped recurring → consistency = -10 (2×)', () => {
      const ticket = makeTicket({ severity: 'needs_fix_today', isRecurring: true, wasSkipped: true });
      const result = computeScore(makeInput({ tickets: [ticket] }));
      expect(result.consistency).toBe(-10);
    });

    it('one immediate_interrupt skipped recurring → consistency = -20 (4×)', () => {
      const ticket = makeTicket({ severity: 'immediate_interrupt', isRecurring: true, wasSkipped: true });
      const result = computeScore(makeInput({ tickets: [ticket] }));
      expect(result.consistency).toBe(-20);
    });

    it('two minor skipped recurring tasks → consistency = -10', () => {
      const tickets = [
        makeTicket({ id: 't1', severity: 'minor', isRecurring: true, wasSkipped: true }),
        makeTicket({ id: 't2', severity: 'minor', isRecurring: true, wasSkipped: true }),
      ];
      const result = computeScore(makeInput({ tickets }));
      expect(result.consistency).toBe(-10);
    });

    it('skipped non-recurring task does NOT affect consistency', () => {
      const ticket = makeTicket({ isRecurring: false, wasSkipped: true });
      const result = computeScore(makeInput({ tickets: [ticket] }));
      expect(result.consistency).toBe(0);
    });
  });

  // ─── Speed (lateness) ────────────────────────────────────────────────────────

  describe('speed — lateness penalties with severity multipliers', () => {
    it('submitted within deadline → speed = 0 (no penalty)', () => {
      const ticket = makeTicket({
        severity: 'minor',
        openedAt:    new Date('2024-01-10T08:00:00Z'),
        submittedAt: new Date('2024-01-10T10:00:00Z'), // 2h, within 48h
      });
      const result = computeScore(makeInput({ tickets: [ticket] }));
      expect(result.speed).toBe(0);
    });

    it('minor ticket 1 day late → speed = -3 (1×)', () => {
      const ticket = makeTicket({
        severity: 'minor',
        openedAt:    new Date('2024-01-10T08:00:00Z'),
        submittedAt: new Date('2024-01-13T08:00:00Z'), // 72h = 48h + 24h = 1 day late
      });
      const result = computeScore(makeInput({ tickets: [ticket] }));
      expect(result.speed).toBe(-3);
      expect(result.total).toBe(97);
    });

    it('needs_fix_today ticket 1 day late → speed = -6 (2×)', () => {
      const ticket = makeTicket({
        severity: 'needs_fix_today',
        openedAt:    new Date('2024-01-10T08:00:00Z'),
        submittedAt: new Date('2024-01-11T16:00:00Z'), // 32h = 8h + 24h = 1 day late
      });
      const result = computeScore(makeInput({ tickets: [ticket] }));
      expect(result.speed).toBe(-6);
    });

    it('immediate_interrupt 1 day late → speed = -12 (4×)', () => {
      const ticket = makeTicket({
        severity: 'immediate_interrupt',
        openedAt:    new Date('2024-01-10T08:00:00Z'),
        submittedAt: new Date('2024-01-11T10:00:00Z'), // 26h = 2h + 24h = 1 day late
      });
      const result = computeScore(makeInput({ tickets: [ticket] }));
      expect(result.speed).toBe(-12);
    });

    it('minor ticket 3 days late → speed = -9', () => {
      const ticket = makeTicket({
        severity: 'minor',
        openedAt:    new Date('2024-01-10T08:00:00Z'),
        submittedAt: new Date('2024-01-15T08:00:00Z'), // 120h = 48h + 72h = 3 days late
      });
      const result = computeScore(makeInput({ tickets: [ticket] }));
      expect(result.speed).toBe(-9);
    });

    it('two late minor tickets → speed penalties are summed', () => {
      const t1 = makeTicket({ id: 't1', severity: 'minor', openedAt: new Date('2024-01-10T08:00:00Z'), submittedAt: new Date('2024-01-13T08:00:00Z') }); // 1 day late
      const t2 = makeTicket({ id: 't2', severity: 'minor', openedAt: new Date('2024-01-10T08:00:00Z'), submittedAt: new Date('2024-01-14T08:00:00Z') }); // 2 days late
      const result = computeScore(makeInput({ tickets: [t1, t2] }));
      expect(result.speed).toBe(-9); // (1+2) days × 3 × 1 = -9
    });

    it('not yet submitted → no speed penalty', () => {
      const ticket = makeTicket({ submittedAt: undefined });
      const result = computeScore(makeInput({ tickets: [ticket] }));
      expect(result.speed).toBe(0);
    });
  });

  // ─── Perfect period bonus ────────────────────────────────────────────────────

  describe('perfect period bonus', () => {
    it('ticket completed on time, no rejections, no skips → +5 bonus', () => {
      const ticket = makeTicket({ events: ['completed'], isRecurring: false, wasSkipped: false });
      const result = computeScore(makeInput({ tickets: [ticket] }));
      expect(result.volume).toBe(5);
      expect(result.total).toBe(105); // 100 + 5 bonus
    });

    it('any rejection → no bonus', () => {
      const ticket = makeTicket({ events: ['rejection'] });
      const result = computeScore(makeInput({ tickets: [ticket] }));
      expect(result.volume).toBe(0);
    });

    it('any skip → no bonus', () => {
      const ticket = makeTicket({ isRecurring: true, wasSkipped: true });
      const result = computeScore(makeInput({ tickets: [ticket] }));
      expect(result.volume).toBe(0);
    });

    it('late submission → no bonus', () => {
      const ticket = makeTicket({
        severity: 'minor',
        openedAt:    new Date('2024-01-10T08:00:00Z'),
        submittedAt: new Date('2024-01-13T08:00:00Z'), // 1 day late
      });
      const result = computeScore(makeInput({ tickets: [ticket] }));
      expect(result.volume).toBe(0);
    });

    it('no tickets → no bonus (nothing was done)', () => {
      const result = computeScore(makeInput());
      expect(result.volume).toBe(0);
    });
  });

  // ─── Combined scenarios ──────────────────────────────────────────────────────

  describe('combined scenarios', () => {
    it('1 minor rejection + 1 minor skip: total = 100 - 10 - 5 = 85', () => {
      const tickets = [
        makeTicket({ id: 't1', severity: 'minor', events: ['rejection'] }),
        makeTicket({ id: 't2', severity: 'minor', isRecurring: true, wasSkipped: true }),
      ];
      const result = computeScore(makeInput({ tickets }));
      expect(result.total).toBe(85);
    });

    it('urgent rejection + interrupt skip → -20 + -20 = total 60', () => {
      const tickets = [
        makeTicket({ id: 't1', severity: 'needs_fix_today',     events: ['rejection'] }), // -20
        makeTicket({ id: 't2', severity: 'immediate_interrupt', isRecurring: true, wasSkipped: true }), // -20
      ];
      const result = computeScore(makeInput({ tickets }));
      expect(result.total).toBe(60);
    });

    it('score can go negative with many violations', () => {
      const tickets = Array.from({ length: 15 }, (_, i) =>
        makeTicket({ id: `t${i}`, severity: 'minor', events: ['rejection'] })
      );
      const result = computeScore(makeInput({ tickets }));
      expect(result.total).toBe(100 - 15 * 10); // -50
    });
  });
});
