import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';
import { useTickets, useTransitionTicket } from '../hooks/useTickets';
import { useScore } from '../hooks/useScore';
import { SeverityBadge } from '../components/SeverityBadge';
import { StatusChip } from '../components/StatusChip';
import { InterruptAlert } from '../components/InterruptAlert';
import { PhotoUpload } from '../components/PhotoUpload';
import type { Ticket } from '../hooks/useTickets';
import { formatTimeRemaining, formatDate } from '../lib/time';

const AREA_ICONS: Record<string, string> = {
  kitchen: '🍳',
  bathroom: '🚿',
  pool: '🏊',
  yard: '🌿',
  bedroom: '🛏️',
  living: '🛋️',
  default: '🏠',
};

function ScoreGauge({ score }: { score: number }) {
  const { t } = useTranslation();
  const color = score >= 80 ? 'text-green-600' : score >= 50 ? 'text-yellow-600' : 'text-red-600';
  const bgColor = score >= 80 ? 'bg-green-100' : score >= 50 ? 'bg-yellow-100' : 'bg-red-100';

  return (
    <div className={`${bgColor} rounded-xl p-4 text-center`}>
      <p className="text-xs text-gray-500 mb-1">{t('score.total')}</p>
      <p className={`text-4xl font-bold ${color}`}>{score.toFixed(0)}</p>
    </div>
  );
}

function TicketCard({ ticket }: { ticket: Ticket }) {
  const { t } = useTranslation();
  const transition = useTransitionTicket();
  const [locallyUploaded, setLocallyUploaded] = useState<string[]>([]);
  const [transitionError, setTransitionError] = useState<string | null>(null);

  const icon = AREA_ICONS[ticket.area?.toLowerCase()] ?? AREA_ICONS.default;

  const severityStrip: Record<string, string> = {
    minor: 'border-l-4 border-green-400',
    needs_fix_today: 'border-l-4 border-yellow-400',
    immediate_interrupt: 'border-l-4 border-red-500',
  };

  // Combine server-side photos with locally tracked uploads for immediate feedback
  const uploadedTypes = [
    ...ticket.photos.map((p) => p.photoType),
    ...locallyUploaded,
  ];
  const hasBefore = uploadedTypes.includes('before');
  const hasAfter = uploadedTypes.includes('after');
  const hasCompletion = uploadedTypes.includes('completion');
  const canSubmit = ticket.isInspection ? hasBefore && hasAfter : hasCompletion;

  function handleTransition(status: string) {
    setTransitionError(null);
    transition.mutate({ id: ticket.id, status }, {
      onError: (err: unknown) => {
        const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
        setTransitionError(typeof msg === 'string' ? msg : 'Failed to update. Try again.');
      },
    });
  }

  return (
    <div className={`bg-white rounded-xl shadow-sm p-4 ${severityStrip[ticket.severity] ?? ''}`}>
      <div className="flex items-start gap-3">
        <span className="text-3xl">{icon}</span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <h3 className="font-semibold text-gray-900 truncate">{ticket.title}</h3>
            <SeverityBadge severity={ticket.severity} />
            {ticket.isRepeatIssue && (
              <span className="text-xs bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full">⚠️ Repeat</span>
            )}
          </div>
          <StatusChip status={ticket.status} />
          <p className="text-sm text-gray-500 mt-1 truncate">{ticket.area} › {ticket.category}</p>
          <div className="flex gap-3 mt-1 text-xs flex-wrap">
            <span className="text-gray-400">Created {formatDate(ticket.createdAt)}</span>
            {ticket.dueAt && (
              <span className={formatTimeRemaining(ticket.dueAt).color}>
                {formatDate(ticket.dueAt)} · {formatTimeRemaining(ticket.dueAt).text}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="mt-3 space-y-2">
        {ticket.status === 'open' && (
          <button
            onClick={() => handleTransition('in_progress')}
            disabled={transition.isPending}
            className="w-full bg-blue-600 text-white py-2 px-3 rounded-lg text-sm font-medium disabled:opacity-50"
          >
            {t('ticket.startTask')}
          </button>
        )}

        {ticket.status === 'in_progress' && (
          <>
            {/* Photo upload section */}
            <div className="space-y-1.5 pt-1">
              {ticket.isInspection ? (
                <>
                  {hasBefore
                    ? <p className="text-xs text-green-600 font-medium">✓ Before photo added</p>
                    : <PhotoUpload ticketId={ticket.id} photoType="before" onUploaded={() => setLocallyUploaded((p) => [...p, 'before'])} />
                  }
                  {hasAfter
                    ? <p className="text-xs text-green-600 font-medium">✓ After photo added</p>
                    : <PhotoUpload ticketId={ticket.id} photoType="after" onUploaded={() => setLocallyUploaded((p) => [...p, 'after'])} />
                  }
                </>
              ) : (
                hasCompletion
                  ? <p className="text-xs text-green-600 font-medium">✓ Photo added</p>
                  : <PhotoUpload ticketId={ticket.id} photoType="completion" onUploaded={() => setLocallyUploaded((p) => [...p, 'completion'])} />
              )}
              {!canSubmit && (
                <p className="text-xs text-amber-600">
                  📷 {ticket.isInspection ? 'Add a before & after photo to submit' : 'Add a photo to submit'}
                </p>
              )}
            </div>

            <button
              onClick={() => handleTransition('needs_review')}
              disabled={!canSubmit || transition.isPending}
              className={`w-full py-2 px-3 rounded-lg text-sm font-medium transition-colors ${
                canSubmit
                  ? 'bg-green-600 text-white hover:bg-green-700'
                  : 'bg-gray-200 text-gray-400 cursor-not-allowed'
              } disabled:opacity-60`}
            >
              {transition.isPending ? 'Submitting…' : t('ticket.submitForReview')}
            </button>
          </>
        )}

        {transitionError && (
          <p className="text-xs text-red-500">{transitionError}</p>
        )}
      </div>
    </div>
  );
}

const SEVERITY_RANK: Record<string, number> = {
  immediate_interrupt: 0,
  needs_fix_today: 1,
  minor: 2,
};

function isToday(dateStr: string) {
  const d = new Date(dateStr);
  const now = new Date();
  return d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
}

export function EmployeeDashboard() {
  const { t, i18n } = useTranslation();
  const { user, logout } = useAuth();
  const { data: tickets = [], isLoading } = useTickets({ assignedUserId: user?.id });
  const { data: scoreData } = useScore(user?.id ?? '');
  const [acknowledgedInterrupts, setAcknowledgedInterrupts] = useState<Set<string>>(new Set());
  const [todayOnly, setTodayOnly] = useState(false);

  const urgentTicket = tickets.find(
    (t) =>
      t.severity === 'immediate_interrupt' &&
      t.status !== 'closed' &&
      t.status !== 'skipped' &&
      !acknowledgedInterrupts.has(t.id)
  );

  function acknowledgeInterrupt(id: string) {
    setAcknowledgedInterrupts((prev) => new Set([...prev, id]));
  }

  const activeTickets = tickets.filter((t) => t.status !== 'closed' && t.status !== 'skipped');

  // Sort: severity rank first, then nearest dueAt (null last)
  const sorted = [...activeTickets].sort((a, b) => {
    const sr = (SEVERITY_RANK[a.severity] ?? 2) - (SEVERITY_RANK[b.severity] ?? 2);
    if (sr !== 0) return sr;
    if (!a.dueAt && !b.dueAt) return 0;
    if (!a.dueAt) return 1;
    if (!b.dueAt) return -1;
    return new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime();
  });

  // "Today only" filter: urgent severity OR dueAt falls on today
  const displayed = todayOnly
    ? sorted.filter(
        (t) =>
          t.severity === 'immediate_interrupt' ||
          t.severity === 'needs_fix_today' ||
          (t.dueAt ? isToday(t.dueAt) : false)
      )
    : sorted;

  return (
    <>
      {urgentTicket && (
        <InterruptAlert ticket={urgentTicket} onAcknowledge={() => acknowledgeInterrupt(urgentTicket.id)} />
      )}

      <div className="min-h-screen bg-gray-50">
        {/* Header */}
        <header className="bg-white shadow-sm px-4 py-3 flex items-center justify-between">
          <div>
            <h1 className="font-bold text-gray-900">{user?.name}</h1>
            {user?.specialty && <p className="text-xs text-gray-500 capitalize">{user.specialty}</p>}
          </div>
          <div className="flex items-center gap-3">
            <Link to="/chat" className="text-sm text-blue-600 font-medium">{t('nav.chat')}</Link>
            <button
              onClick={() => i18n.changeLanguage(i18n.language === 'en' ? 'es' : 'en')}
              className="text-sm font-medium text-blue-600 border border-blue-200 rounded-full px-3 py-1"
            >
              {i18n.language === 'en' ? 'ES' : 'EN'}
            </button>
            <button onClick={logout} className="text-sm text-gray-500 w-16 text-center">{t('auth.logout')}</button>
          </div>
        </header>

        <div className="p-4 space-y-4 max-w-2xl mx-auto">
          {/* Score gauge */}
          {scoreData?.latest && <ScoreGauge score={scoreData.latest.totalScore} />}

          {/* Today toggle */}
          {activeTickets.length > 0 && (
            <div className="flex items-center justify-between">
              <span className="text-sm text-gray-500">{activeTickets.length} task{activeTickets.length !== 1 ? 's' : ''}</span>
              <button
                onClick={() => setTodayOnly((v) => !v)}
                className={`text-sm font-medium px-3 py-1 rounded-full border transition-colors ${
                  todayOnly
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-blue-600 border-blue-300 hover:border-blue-500'
                }`}
              >
                📅 Today only
              </button>
            </div>
          )}

          {isLoading ? (
            <p className="text-center text-gray-400 py-8">{t('app.loading')}</p>
          ) : displayed.length === 0 ? (
            <p className="text-center text-gray-400 py-12 text-lg">
              {todayOnly ? 'No tasks due today.' : t('ticket.noTasks')}
            </p>
          ) : (
            <div className="space-y-3">
              {displayed.map((ticket) => (
                <TicketCard key={ticket.id} ticket={ticket} />
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
