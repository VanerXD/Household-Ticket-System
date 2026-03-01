import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';
import { useTickets, useTransitionTicket, useCreateTicket, useDeleteTicket, type Ticket } from '../hooks/useTickets';
import { useTemplates, useCreateTemplate, useUpdateTemplate, useGenerateInstances, type RecurringTemplate } from '../hooks/useRecurring';
import { formatTimeRemaining, formatDate } from '../lib/time';

/** Shows how early or late the employee submitted relative to the due date. */
function SubmissionTiming({ dueAt, submittedAt }: { dueAt: string; submittedAt: string }) {
  const due = new Date(dueAt).getTime();
  const sub = new Date(submittedAt).getTime();
  const diffMs = sub - due;

  if (diffMs <= 0) {
    const earlyMs = Math.abs(diffMs);
    const h = Math.floor(earlyMs / 3_600_000);
    const m = Math.floor((earlyMs % 3_600_000) / 60_000);
    const text = h > 0 ? `${h}h ${m}m early` : `${m}m early`;
    return <span className="text-green-600">{text}</span>;
  }
  const h = Math.floor(diffMs / 3_600_000);
  const d = Math.floor(h / 24);
  const text = d > 0 ? `${d}d ${h % 24}h overdue` : `${h}h overdue`;
  return <span className="text-red-600">{text}</span>;
}
import { SeverityBadge } from '../components/SeverityBadge';
import { StatusChip } from '../components/StatusChip';
import { useAllScores } from '../hooks/useScore';

type SortKey = 'title' | 'status' | 'severity' | 'assignedUser' | 'createdAt' | 'dueAt';
type SortDir = 'asc' | 'desc';

const SEVERITY_ORDER = { minor: 0, needs_fix_today: 1, immediate_interrupt: 2 };
const STATUS_ORDER = { open: 0, in_progress: 1, needs_review: 2, closed: 3, skipped: 4 };

// Area options with specialty mapping for assignment suggestions
const AREA_OPTIONS = [
  { value: 'kitchen',  label: '🍳 Kitchen',      specialty: 'cook' },
  { value: 'bathroom', label: '🚿 Bathroom',      specialty: 'housekeeper' },
  { value: 'bedroom',  label: '🛏️ Bedroom',       specialty: 'housekeeper' },
  { value: 'living',   label: '🛋️ Living Room',   specialty: 'housekeeper' },
  { value: 'laundry',  label: '👕 Laundry Room',  specialty: 'housekeeper' },
  { value: 'pool',     label: '🏊 Pool',          specialty: 'pool maintenance' },
  { value: 'yard',     label: '🌿 Yard',          specialty: 'handyman' },
  { value: 'garage',   label: '🔧 Garage',        specialty: 'handyman' },
  { value: 'exterior', label: '🏡 Exterior',      specialty: 'handyman' },
];

// Category options with specialty mapping
const CATEGORY_OPTIONS = [
  { value: 'cleaning',    label: '🧹 Cleaning',       specialty: 'housekeeper' },
  { value: 'cooking',     label: '🍽️ Cooking',        specialty: 'cook' },
  { value: 'pool_care',   label: '💧 Pool Care',      specialty: 'pool maintenance' },
  { value: 'repair',      label: '🔨 Repair',         specialty: 'handyman' },
  { value: 'maintenance', label: '⚙️ Maintenance',    specialty: 'handyman' },
  { value: 'gardening',   label: '🌱 Gardening',      specialty: 'handyman' },
  { value: 'laundry',     label: '👕 Laundry',        specialty: 'housekeeper' },
  { value: 'inspection',  label: '🔍 Inspection',     specialty: null },
  { value: 'errand',      label: '📦 Errand / Other', specialty: null },
];

function sortTickets(tickets: Ticket[], key: SortKey, dir: SortDir): Ticket[] {
  return [...tickets].sort((a, b) => {
    let cmp = 0;
    if (key === 'title') cmp = a.title.localeCompare(b.title);
    else if (key === 'status') cmp = (STATUS_ORDER[a.status as keyof typeof STATUS_ORDER] ?? 0) - (STATUS_ORDER[b.status as keyof typeof STATUS_ORDER] ?? 0);
    else if (key === 'severity') cmp = (SEVERITY_ORDER[a.severity] ?? 0) - (SEVERITY_ORDER[b.severity] ?? 0);
    else if (key === 'assignedUser') cmp = (a.assignedUser?.name ?? '').localeCompare(b.assignedUser?.name ?? '');
    else if (key === 'createdAt') cmp = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    else if (key === 'dueAt') {
      if (!a.dueAt && !b.dueAt) return 0;
      if (!a.dueAt) return 1;
      if (!b.dueAt) return -1;
      cmp = new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime();
    }
    return dir === 'asc' ? cmp : -cmp;
  });
}

const EMPTY_FORM = { title: '', description: '', area: '', category: '', severity: 'minor', assignedUserId: '', isInspection: false, dueAt: '' };

type Employee = { id: string; name: string; specialty?: string; role: string; latestScore?: { totalScore: number; qualityScore: number; consistencyScore: number; speedScore: number; volumeScore: number } };

export function AuthorityDashboard() {
  const { t, i18n } = useTranslation();
  const { user, logout } = useAuth();
  const { data: tickets = [], isLoading } = useTickets();
  const { data: scoreSummaries = [] } = useAllScores();
  const transition = useTransitionTicket();
  const createTicket = useCreateTicket();
  const deleteTicket = useDeleteTicket();

  const [statusFilter, setStatusFilter] = useState('');
  const [tab, setTab] = useState<'tickets' | 'scores' | 'team' | 'recurring'>('tickets');
  const [sortKey, setSortKey] = useState<SortKey>('title');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Recurring templates state
  const { data: templates = [] } = useTemplates();
  const createTemplate = useCreateTemplate();
  const updateTemplate = useUpdateTemplate();
  const generateInstances = useGenerateInstances();
  const [showTemplateForm, setShowTemplateForm] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<RecurringTemplate | null>(null);
  const [generateMsg, setGenerateMsg] = useState('');
  const EMPTY_TEMPLATE_FORM = { name: '', description: '', frequency: 'weekly' as const, area: '', category: '', severityDefault: 'minor' as const, assignedRoles: [] as string[] };
  const [templateForm, setTemplateForm] = useState(EMPTY_TEMPLATE_FORM);

  const employees = scoreSummaries as Employee[];

  // Derive specialty suggestion from selected area/category
  const areaMeta = AREA_OPTIONS.find((a) => a.value === form.area);
  const catMeta = CATEGORY_OPTIONS.find((c) => c.value === form.category);
  const suggestedSpecialty = areaMeta?.specialty ?? catMeta?.specialty ?? null;
  const suggestedEmployees = suggestedSpecialty
    ? employees.filter((e) => e.specialty?.toLowerCase() === suggestedSpecialty.toLowerCase())
    : [];

  const filtered = statusFilter ? tickets.filter((t) => t.status === statusFilter) : tickets;
  const sorted = sortTickets(filtered, sortKey, sortDir);

  function handleSort(key: SortKey) {
    if (sortKey === key) setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir('asc'); }
  }

  function SortIcon({ col }: { col: SortKey }) {
    if (sortKey !== col) return <span className="text-gray-300 ml-1">↕</span>;
    return <span className="text-blue-600 ml-1">{sortDir === 'asc' ? '↑' : '↓'}</span>;
  }

  function handleTransition(id: string, status: string, note?: string) {
    transition.mutate({ id, status, note }, {
      onSuccess: (updated) => {
        if (selectedTicket?.id === id) setSelectedTicket((prev) => prev ? { ...prev, status: updated.status } : prev);
      },
    });
  }

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const { dueAt, ...rest } = form;
    createTicket.mutate(
      {
        ...rest,
        assignedUserId: rest.assignedUserId || undefined,
        dueAt: dueAt ? new Date(dueAt).toISOString() : undefined,
      },
      { onSuccess: () => { setShowCreate(false); setForm(EMPTY_FORM); } }
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white shadow-sm px-6 py-3 flex items-center justify-between">
        <h1 className="font-bold text-lg text-gray-900">{t('app.title')}</h1>
        <div className="flex items-center gap-3">
          <Link to="/report" className="text-sm text-blue-600 font-medium">{t('nav.report')}</Link>
          <Link to="/chat" className="text-sm text-blue-600 font-medium">{t('nav.chat')}</Link>
          <button
            onClick={() => i18n.changeLanguage(i18n.language === 'en' ? 'es' : 'en')}
            className="text-sm font-medium text-gray-600 border rounded-full px-3 py-1"
          >
            {i18n.language === 'en' ? 'ES' : 'EN'}
          </button>
          <button onClick={logout} className="text-sm text-gray-500 w-16 text-center">{t('auth.logout')}</button>
        </div>
      </header>

      <div className="bg-white border-b px-6 flex gap-4 overflow-x-auto">
        {(['tickets', 'team', 'scores', 'recurring'] as const).map((t2) => (
          <button
            key={t2}
            onClick={() => setTab(t2)}
            className={`py-3 text-sm font-medium border-b-2 whitespace-nowrap ${tab === t2 ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500'}`}
          >
            {t2 === 'tickets' ? t('nav.tickets') : t2 === 'scores' ? t('score.title') : t2 === 'team' ? t('nav.team') : '🔄 Recurring'}
          </button>
        ))}
      </div>

      <div className="p-6 max-w-6xl mx-auto">
        {/* ── TICKETS TAB ── */}
        {tab === 'tickets' && (
          <>
            <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
              <div className="flex gap-2 flex-wrap">
                {['', 'open', 'in_progress', 'needs_review', 'closed', 'skipped'].map((s) => (
                  <button
                    key={s}
                    onClick={() => setStatusFilter(s)}
                    className={`px-3 py-1 rounded-full text-sm font-medium border ${statusFilter === s ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-600 border-gray-300'}`}
                  >
                    {s ? t(`ticket.status.${s}`) : 'All'}
                  </button>
                ))}
              </div>
              <button
                onClick={() => setShowCreate(true)}
                className="bg-blue-600 text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-blue-700"
              >
                + New Ticket
              </button>
            </div>

            {isLoading ? (
              <p className="text-gray-400 text-center py-8">{t('app.loading')}</p>
            ) : (
              <div className="bg-white rounded-xl shadow-sm overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 border-b">
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase cursor-pointer select-none hover:text-gray-700" onClick={() => handleSort('title')}>
                        Task <SortIcon col="title" />
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase cursor-pointer select-none hover:text-gray-700" onClick={() => handleSort('status')}>
                        Status <SortIcon col="status" />
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase cursor-pointer select-none hover:text-gray-700" onClick={() => handleSort('severity')}>
                        Severity <SortIcon col="severity" />
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase cursor-pointer select-none hover:text-gray-700" onClick={() => handleSort('assignedUser')}>
                        Assigned To <SortIcon col="assignedUser" />
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase cursor-pointer select-none hover:text-gray-700" onClick={() => handleSort('createdAt')}>
                        Created <SortIcon col="createdAt" />
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase cursor-pointer select-none hover:text-gray-700" onClick={() => handleSort('dueAt')}>
                        Deadline <SortIcon col="dueAt" />
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {sorted.map((ticket) => (
                      <tr key={ticket.id} className="hover:bg-gray-50 cursor-pointer" onClick={() => setSelectedTicket(ticket)}>
                        <td className="px-4 py-3">
                          <div>
                            <span className="font-medium text-gray-900">{ticket.title}</span>
                            {ticket.recurringTemplate && <span className="ml-2 text-xs text-blue-500">🔄</span>}
                            {ticket.isRepeatIssue && <span className="ml-2 text-xs text-orange-600">⚠️ Repeat</span>}
                            <p className="text-xs text-gray-400">{ticket.area} › {ticket.category}</p>
                          </div>
                        </td>
                        <td className="px-4 py-3"><StatusChip status={ticket.status} /></td>
                        <td className="px-4 py-3"><SeverityBadge severity={ticket.severity} /></td>
                        <td className="px-4 py-3 text-gray-600">{ticket.assignedUser?.name ?? '—'}</td>
                        <td className="px-4 py-3 text-xs text-gray-500">{formatDate(ticket.createdAt)}</td>
                        <td className="px-4 py-3 text-xs">
                          {ticket.dueAt ? (
                            <>
                              <div className="text-gray-500">{formatDate(ticket.dueAt)}</div>
                              {ticket.submittedAt ? (
                                <SubmissionTiming dueAt={ticket.dueAt} submittedAt={ticket.submittedAt} />
                              ) : (
                                <div className={formatTimeRemaining(ticket.dueAt).color}>
                                  {formatTimeRemaining(ticket.dueAt).text}
                                </div>
                              )}
                            </>
                          ) : <span className="text-gray-300">—</span>}
                        </td>
                        <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                          <div className="flex gap-2 flex-wrap">
                            {ticket.status === 'needs_review' && (
                              <>
                                <button
                                  onClick={() => handleTransition(ticket.id, 'closed')}
                                  className="text-xs bg-green-600 text-white px-2 py-1 rounded"
                                >
                                  {t('ticket.close')}
                                </button>
                                <button
                                  onClick={() => handleTransition(ticket.id, 'in_progress', 'rejected')}
                                  className="text-xs bg-red-500 text-white px-2 py-1 rounded"
                                >
                                  {t('ticket.reject')}
                                </button>
                              </>
                            )}
                            {ticket.recurringTemplate && (ticket.status === 'open' || ticket.status === 'in_progress') && (
                              <button
                                onClick={() => handleTransition(ticket.id, 'skipped')}
                                className="text-xs bg-yellow-500 text-white px-2 py-1 rounded"
                              >
                                Skip
                              </button>
                            )}
                            {user?.role === 'mother' && (
                              deletingId === ticket.id ? (
                                <div className="flex gap-1">
                                  <button
                                    onClick={() => deleteTicket.mutate(ticket.id, { onSuccess: () => setDeletingId(null) })}
                                    className="text-xs bg-red-600 text-white px-2 py-1 rounded"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    onClick={() => setDeletingId(null)}
                                    className="text-xs bg-gray-200 text-gray-700 px-2 py-1 rounded"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  onClick={() => setDeletingId(ticket.id)}
                                  className="text-xs bg-gray-800 text-white px-2 py-1 rounded hover:bg-red-700"
                                >
                                  🗑 Delete
                                </button>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {sorted.length === 0 && (
                  <p className="text-center text-gray-400 py-8">{t('ticket.noTasks')}</p>
                )}
              </div>
            )}
          </>
        )}

        {/* ── TEAM TAB ── */}
        {tab === 'team' && (
          <div className="bg-white rounded-xl shadow-sm overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Name</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Specialty</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Open</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">In Progress</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Needs Review</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Score</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {employees.map((emp) => {
                  const open       = tickets.filter((t) => t.assignedUserId === emp.id && t.status === 'open').length;
                  const inProgress = tickets.filter((t) => t.assignedUserId === emp.id && t.status === 'in_progress').length;
                  const review     = tickets.filter((t) => t.assignedUserId === emp.id && t.status === 'needs_review').length;
                  const score = emp.latestScore?.totalScore;
                  const scoreColor = score == null ? 'text-gray-400' : score >= 80 ? 'text-green-600' : score >= 50 ? 'text-yellow-600' : 'text-red-600';
                  return (
                    <tr key={emp.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 font-medium text-gray-900">{emp.name}</td>
                      <td className="px-4 py-3">
                        {emp.specialty ? (
                          <span className="capitalize text-gray-600">{emp.specialty}</span>
                        ) : (
                          <span className="text-gray-300">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`font-semibold ${open > 0 ? 'text-blue-600' : 'text-gray-300'}`}>{open}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`font-semibold ${inProgress > 0 ? 'text-yellow-600' : 'text-gray-300'}`}>{inProgress}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`font-semibold ${review > 0 ? 'text-purple-600' : 'text-gray-300'}`}>{review}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`font-bold ${scoreColor}`}>
                          {score != null ? score.toFixed(0) : '—'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {employees.length === 0 && (
              <p className="text-center text-gray-400 py-8">No employees found</p>
            )}
          </div>
        )}

        {/* ── SCORES TAB ── */}
        {tab === 'scores' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {employees.map((emp) => {
              const s = emp.latestScore;
              return (
                <div key={emp.id} className="bg-white rounded-xl shadow-sm p-4">
                  <h3 className="font-semibold text-gray-900">{emp.name}</h3>
                  {emp.specialty && <p className="text-xs text-gray-400 mb-3 capitalize">{emp.specialty}</p>}
                  {s ? (
                    <div className="text-sm">
                      <div className="flex justify-between items-center">
                        <span className="text-gray-500">{t('score.total')}</span>
                        <span className={`text-2xl font-bold ${s.totalScore >= 100 ? 'text-green-600' : s.totalScore >= 80 ? 'text-blue-600' : s.totalScore >= 60 ? 'text-yellow-600' : 'text-red-600'}`}>
                          {s.totalScore.toFixed(0)}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-gray-400 space-y-0.5">
                        {s.qualityScore < 0 && <p>Rejections: <span className="text-red-500">{s.qualityScore.toFixed(0)} pts</span></p>}
                        {s.consistencyScore < 0 && <p>Skips: <span className="text-red-500">{s.consistencyScore.toFixed(0)} pts</span></p>}
                        {s.speedScore < 0 && <p>Late: <span className="text-red-500">{s.speedScore.toFixed(0)} pts</span></p>}
                        {s.volumeScore > 0 && <p>Perfect bonus: <span className="text-green-500">+{s.volumeScore.toFixed(0)} pts</span></p>}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-gray-400">No score yet</p>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* ── RECURRING TAB ── */}
        {tab === 'recurring' && (
          <>
            <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
              <div className="flex items-center gap-3">
                <h2 className="font-semibold text-gray-900">Recurring Templates ({templates.length})</h2>
                {generateMsg && <span className="text-xs text-green-600 font-medium">{generateMsg}</span>}
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => generateInstances.mutate(undefined, {
                    onSuccess: (count) => { setGenerateMsg(`Generated ${count} instance${count !== 1 ? 's' : ''}`); setTimeout(() => setGenerateMsg(''), 4000); },
                  })}
                  disabled={generateInstances.isPending}
                  className="text-sm border border-blue-300 text-blue-700 px-3 py-1.5 rounded-lg hover:bg-blue-50 disabled:opacity-50"
                >
                  {generateInstances.isPending ? 'Generating…' : '▶ Generate Now'}
                </button>
                <button
                  onClick={() => { setEditingTemplate(null); setTemplateForm(EMPTY_TEMPLATE_FORM); setShowTemplateForm(true); }}
                  className="text-sm bg-blue-600 text-white px-4 py-1.5 rounded-lg hover:bg-blue-700"
                >
                  + New Template
                </button>
              </div>
            </div>

            {templates.length === 0 ? (
              <div className="bg-white rounded-xl shadow-sm p-8 text-center text-gray-400">
                <p className="text-3xl mb-2">🔄</p>
                <p className="text-sm">No recurring templates yet. Create one to auto-generate tasks.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {templates.map((tmpl) => {
                  const freqColor: Record<string, string> = {
                    daily: 'bg-blue-100 text-blue-700',
                    weekly: 'bg-purple-100 text-purple-700',
                    monthly: 'bg-indigo-100 text-indigo-700',
                    custom: 'bg-gray-100 text-gray-700',
                  };
                  const sevColor: Record<string, string> = {
                    minor: 'bg-green-100 text-green-700',
                    needs_fix_today: 'bg-yellow-100 text-yellow-700',
                    immediate_interrupt: 'bg-red-100 text-red-700',
                  };
                  return (
                    <div key={tmpl.id} className={`bg-white rounded-xl shadow-sm p-4 border-l-4 ${tmpl.isActive ? 'border-blue-400' : 'border-gray-200'}`}>
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div className="flex-1 min-w-0">
                          <h3 className="font-semibold text-gray-900 truncate">{tmpl.name}</h3>
                          <p className="text-xs text-gray-400">{tmpl.area} › {tmpl.category}</p>
                        </div>
                        {!tmpl.isActive && (
                          <span className="text-xs bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full flex-shrink-0">Paused</span>
                        )}
                      </div>
                      {tmpl.description && (
                        <p className="text-xs text-gray-500 mb-2 line-clamp-2">{tmpl.description}</p>
                      )}
                      <div className="flex flex-wrap gap-1.5 mb-3">
                        <span className={`text-xs px-2 py-0.5 rounded-full font-medium capitalize ${freqColor[tmpl.frequency] ?? 'bg-gray-100 text-gray-700'}`}>
                          {tmpl.frequency}
                        </span>
                        <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${sevColor[tmpl.severityDefault] ?? 'bg-gray-100 text-gray-700'}`}>
                          {tmpl.severityDefault.replace(/_/g, ' ')}
                        </span>
                        {tmpl.assignedRoles.map((r) => (
                          <span key={r} className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full capitalize">{r}</span>
                        ))}
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => {
                            setEditingTemplate(tmpl);
                            setTemplateForm({
                              name: tmpl.name,
                              description: tmpl.description,
                              frequency: tmpl.frequency as typeof EMPTY_TEMPLATE_FORM['frequency'],
                              area: tmpl.area,
                              category: tmpl.category,
                              severityDefault: tmpl.severityDefault as typeof EMPTY_TEMPLATE_FORM['severityDefault'],
                              assignedRoles: tmpl.assignedRoles,
                            });
                            setShowTemplateForm(true);
                          }}
                          className="flex-1 text-xs border border-gray-300 text-gray-700 py-1.5 rounded-lg hover:bg-gray-50"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => updateTemplate.mutate({ id: tmpl.id, isActive: !tmpl.isActive })}
                          disabled={updateTemplate.isPending}
                          className={`flex-1 text-xs py-1.5 rounded-lg ${tmpl.isActive ? 'border border-yellow-300 text-yellow-700 hover:bg-yellow-50' : 'border border-green-300 text-green-700 hover:bg-green-50'}`}
                        >
                          {tmpl.isActive ? 'Pause' : 'Resume'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* ── CREATE TICKET MODAL ── */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
            <h2 className="text-lg font-bold text-gray-900 mb-4">New Ticket</h2>
            <form onSubmit={handleCreate} className="space-y-3">
              <input
                required
                placeholder="Title"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <textarea
                placeholder="Description"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                rows={2}
              />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Area</label>
                  <select
                    required
                    value={form.area}
                    onChange={(e) => setForm({ ...form, area: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">Select area…</option>
                    {AREA_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}{o.specialty ? ` — ${o.specialty}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Category</label>
                  <select
                    required
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">Select category…</option>
                    {CATEGORY_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}{o.specialty ? ` — ${o.specialty}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Specialty suggestion banner */}
              {suggestedSpecialty && (
                <div className="rounded-lg bg-blue-50 border border-blue-200 px-3 py-2">
                  <p className="text-xs text-blue-700 font-medium mb-1.5">
                    💡 Recommended for: <span className="capitalize">{suggestedSpecialty}</span>
                  </p>
                  <div className="flex gap-2 flex-wrap">
                    {suggestedEmployees.length > 0 ? suggestedEmployees.map((e) => (
                      <button
                        key={e.id}
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, assignedUserId: e.id }))}
                        className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
                          form.assignedUserId === e.id
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-blue-700 border-blue-300 hover:border-blue-500'
                        }`}
                      >
                        {e.name}
                      </button>
                    )) : (
                      <span className="text-xs text-blue-500 italic">No {suggestedSpecialty} employee found</span>
                    )}
                  </div>
                </div>
              )}

              <select
                value={form.severity}
                onChange={(e) => setForm({ ...form, severity: e.target.value })}
                className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="minor">Minor</option>
                <option value="needs_fix_today">Needs Fix Today</option>
                <option value="immediate_interrupt">Immediate Interrupt</option>
              </select>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Assign to</label>
                <select
                  value={form.assignedUserId}
                  onChange={(e) => setForm({ ...form, assignedUserId: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">Unassigned</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>{e.name}{e.specialty ? ` (${e.specialty})` : ''}</option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isInspection}
                  onChange={(e) => setForm({ ...form, isInspection: e.target.checked })}
                  className="rounded"
                />
                Inspection ticket (requires before + after photos)
              </label>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Deadline (optional)</label>
                <input
                  type="datetime-local"
                  value={form.dueAt}
                  onChange={(e) => setForm({ ...form, dueAt: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => { setShowCreate(false); setForm(EMPTY_FORM); }}
                  className="flex-1 border border-gray-300 text-gray-700 py-2 rounded-lg text-sm font-medium hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createTicket.isPending}
                  className="flex-1 bg-blue-600 text-white py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
                >
                  {createTicket.isPending ? 'Creating…' : 'Create Ticket'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── TEMPLATE CREATE/EDIT MODAL ── */}
      {showTemplateForm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
            <h2 className="text-lg font-bold text-gray-900 mb-4">
              {editingTemplate ? 'Edit Template' : 'New Recurring Template'}
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const onSuccess = () => { setShowTemplateForm(false); setEditingTemplate(null); setTemplateForm(EMPTY_TEMPLATE_FORM); };
                if (editingTemplate) {
                  updateTemplate.mutate({ id: editingTemplate.id, ...templateForm }, { onSuccess });
                } else {
                  createTemplate.mutate(templateForm, { onSuccess });
                }
              }}
              className="space-y-3"
            >
              <input
                required
                placeholder="Template name"
                value={templateForm.name}
                onChange={(e) => setTemplateForm({ ...templateForm, name: e.target.value })}
                className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <textarea
                placeholder="Description (optional)"
                value={templateForm.description}
                onChange={(e) => setTemplateForm({ ...templateForm, description: e.target.value })}
                className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                rows={2}
              />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Area</label>
                  <select
                    required
                    value={templateForm.area}
                    onChange={(e) => setTemplateForm({ ...templateForm, area: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">Select area…</option>
                    {AREA_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Category</label>
                  <select
                    required
                    value={templateForm.category}
                    onChange={(e) => setTemplateForm({ ...templateForm, category: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">Select category…</option>
                    {CATEGORY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Frequency</label>
                  <select
                    value={templateForm.frequency}
                    onChange={(e) => setTemplateForm({ ...templateForm, frequency: e.target.value as typeof templateForm.frequency })}
                    className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                    <option value="custom">Custom</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Default Severity</label>
                  <select
                    value={templateForm.severityDefault}
                    onChange={(e) => setTemplateForm({ ...templateForm, severityDefault: e.target.value as typeof templateForm.severityDefault })}
                    className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="minor">Minor</option>
                    <option value="needs_fix_today">Needs Fix Today</option>
                    <option value="immediate_interrupt">Immediate Interrupt</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Assign to roles</label>
                <div className="flex gap-3 flex-wrap">
                  {['mother', 'father', 'employee'].map((role) => (
                    <label key={role} className="flex items-center gap-1.5 text-sm text-gray-700 cursor-pointer">
                      <input
                        type="checkbox"
                        className="rounded"
                        checked={templateForm.assignedRoles.includes(role)}
                        onChange={(e) => setTemplateForm({
                          ...templateForm,
                          assignedRoles: e.target.checked
                            ? [...templateForm.assignedRoles, role]
                            : templateForm.assignedRoles.filter((r) => r !== role),
                        })}
                      />
                      <span className="capitalize">{role}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => { setShowTemplateForm(false); setEditingTemplate(null); setTemplateForm(EMPTY_TEMPLATE_FORM); }}
                  className="flex-1 border border-gray-300 text-gray-700 py-2 rounded-lg text-sm font-medium hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createTemplate.isPending || updateTemplate.isPending}
                  className="flex-1 bg-blue-600 text-white py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
                >
                  {createTemplate.isPending || updateTemplate.isPending ? 'Saving…' : editingTemplate ? 'Save Changes' : 'Create Template'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── TICKET DETAIL MODAL ── */}
      {selectedTicket && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setSelectedTicket(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            {/* Header */}
            <div className="flex items-start justify-between p-5 border-b">
              <div className="flex-1 min-w-0 pr-4">
                <h2 className="font-bold text-gray-900 text-base leading-snug">{selectedTicket.title}</h2>
                <p className="text-xs text-gray-400 mt-0.5">{selectedTicket.area} › {selectedTicket.category}</p>
              </div>
              <button onClick={() => setSelectedTicket(null)} className="text-gray-400 hover:text-gray-600 text-xl leading-none flex-shrink-0">✕</button>
            </div>

            <div className="p-5 space-y-4">
              {/* Badges */}
              <div className="flex flex-wrap gap-2">
                <StatusChip status={selectedTicket.status} />
                <SeverityBadge severity={selectedTicket.severity} />
                {selectedTicket.recurringTemplate && (
                  <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">🔄 Recurring ({selectedTicket.recurringTemplate.frequency})</span>
                )}
                {selectedTicket.isRepeatIssue && (
                  <span className="text-xs bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full">⚠️ Repeat issue</span>
                )}
                {selectedTicket.isInspection && (
                  <span className="text-xs bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full">🔍 Inspection</span>
                )}
              </div>

              {/* Description */}
              {selectedTicket.description && (
                <div>
                  <p className="text-xs font-medium text-gray-500 uppercase mb-1">Description</p>
                  <p className="text-sm text-gray-700 whitespace-pre-wrap">{selectedTicket.description}</p>
                </div>
              )}

              {/* Meta grid */}
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-xs text-gray-400">Assigned to</p>
                  <p className="font-medium text-gray-800">{selectedTicket.assignedUser?.name ?? '—'}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-400">Created</p>
                  <p className="font-medium text-gray-800">{formatDate(selectedTicket.createdAt)}</p>
                </div>
                {selectedTicket.dueAt && (
                  <div>
                    <p className="text-xs text-gray-400">Deadline</p>
                    <p className="font-medium text-gray-800">{formatDate(selectedTicket.dueAt)}</p>
                    {selectedTicket.submittedAt ? (
                      <p className="text-xs mt-0.5">
                        Submitted: <SubmissionTiming dueAt={selectedTicket.dueAt} submittedAt={selectedTicket.submittedAt} />
                      </p>
                    ) : (
                      <p className={`text-xs mt-0.5 ${formatTimeRemaining(selectedTicket.dueAt).color}`}>
                        {formatTimeRemaining(selectedTicket.dueAt).text}
                      </p>
                    )}
                  </div>
                )}
                {selectedTicket.submittedAt && !selectedTicket.dueAt && (
                  <div>
                    <p className="text-xs text-gray-400">Submitted</p>
                    <p className="font-medium text-gray-800">{formatDate(selectedTicket.submittedAt)}</p>
                  </div>
                )}
                {selectedTicket.closedAt && (
                  <div>
                    <p className="text-xs text-gray-400">Closed</p>
                    <p className="font-medium text-gray-800">{formatDate(selectedTicket.closedAt)}</p>
                  </div>
                )}
              </div>

              {/* Photos */}
              {selectedTicket.photos.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-gray-500 uppercase mb-2">Photos ({selectedTicket.photos.length})</p>
                  <div className="grid grid-cols-2 gap-2">
                    {selectedTicket.photos.map((photo) => (
                      <div key={photo.id} className="relative">
                        <img
                          src={photo.url}
                          alt={photo.photoType}
                          className="w-full h-36 object-cover rounded-lg border border-gray-200"
                        />
                        <span className="absolute bottom-1 left-1 text-xs bg-black/60 text-white px-1.5 py-0.5 rounded capitalize">
                          {photo.photoType}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Actions */}
              {(selectedTicket.status === 'needs_review' || selectedTicket.recurringTemplate || user?.role === 'mother') && (
                <div className="flex gap-2 flex-wrap pt-1 border-t">
                  {selectedTicket.status === 'needs_review' && (
                    <>
                      <button
                        onClick={() => { handleTransition(selectedTicket.id, 'closed'); setSelectedTicket(null); }}
                        className="flex-1 bg-green-600 text-white py-2 rounded-lg text-sm font-medium hover:bg-green-700"
                      >
                        {t('ticket.close')}
                      </button>
                      <button
                        onClick={() => { handleTransition(selectedTicket.id, 'in_progress', 'rejected'); setSelectedTicket(null); }}
                        className="flex-1 bg-red-500 text-white py-2 rounded-lg text-sm font-medium hover:bg-red-600"
                      >
                        {t('ticket.reject')}
                      </button>
                    </>
                  )}
                  {selectedTicket.recurringTemplate && (selectedTicket.status === 'open' || selectedTicket.status === 'in_progress') && (
                    <button
                      onClick={() => { handleTransition(selectedTicket.id, 'skipped'); setSelectedTicket(null); }}
                      className="px-4 bg-yellow-500 text-white py-2 rounded-lg text-sm font-medium hover:bg-yellow-600"
                    >
                      Skip Task
                    </button>
                  )}
                  {user?.role === 'mother' && (
                    deletingId === selectedTicket.id ? (
                      <>
                        <button
                          onClick={() => deleteTicket.mutate(selectedTicket.id, { onSuccess: () => { setDeletingId(null); setSelectedTicket(null); } })}
                          className="px-4 bg-red-600 text-white py-2 rounded-lg text-sm font-medium hover:bg-red-700"
                        >
                          Confirm Delete
                        </button>
                        <button
                          onClick={() => setDeletingId(null)}
                          className="px-4 border border-gray-300 text-gray-600 py-2 rounded-lg text-sm font-medium hover:bg-gray-50"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        onClick={() => setDeletingId(selectedTicket.id)}
                        className="px-4 bg-gray-800 text-white py-2 rounded-lg text-sm font-medium hover:bg-red-700"
                      >
                        🗑 Delete
                      </button>
                    )
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
