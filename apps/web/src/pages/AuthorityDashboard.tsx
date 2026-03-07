import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';
import { useTickets, useTicket, useTransitionTicket, useCreateTicket, useDeleteTicket, useEditTicket, useFieldChanges, type Ticket, type FieldChange } from '../hooks/useTickets';
import { useTemplates, useCreateTemplate, useUpdateTemplate, useDeleteTemplate, type RecurringTemplate } from '../hooks/useRecurring';
import { WeeklyReportContent } from './WeeklyReport';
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

const FREQ_LABELS: Record<string, string> = {
  daily: 'Daily',
  weekly: 'Every Monday',
  monthly: '1st of month',
  custom: 'Custom',
};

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

const EMPTY_FORM = { title: '', description: '', area: '', category: '', severity: 'minor', assignedUserId: '', isInspection: false, dueAt: '', isRecurring: false, frequency: 'daily' as 'daily' | 'weekly' | 'monthly', checklistDraft: '' };

type Employee = { id: string; name: string; specialty?: string; role: string; latestScore?: { totalScore: number; qualityScore: number; consistencyScore: number; speedScore: number; volumeScore: number } };

const SEVERITY_OPTIONS = [
  { value: 'minor', label: 'Minor', color: 'border-green-500 bg-green-50 text-green-700' },
  { value: 'needs_fix_today', label: 'Fix Today', color: 'border-yellow-500 bg-yellow-50 text-yellow-700' },
  { value: 'immediate_interrupt', label: 'URGENT', color: 'border-red-500 bg-red-50 text-red-700' },
];

function ChangeHistoryTab({ ticketId }: { ticketId: string }) {
  const { data: changes = [], isLoading } = useFieldChanges(ticketId);
  if (isLoading) return <p className="text-sm text-gray-400 py-4 text-center">Loading...</p>;
  if (changes.length === 0) return <p className="text-sm text-gray-400 py-4 text-center">No changes recorded.</p>;
  return (
    <div className="space-y-2">
      {changes.map((c: FieldChange) => (
        <div key={c.id} className="border rounded-lg p-3 text-sm">
          <div className="flex justify-between items-start">
            <span className="font-medium text-gray-800">{c.changedBy.name}</span>
            <span className="text-xs text-gray-400">{formatDate(c.createdAt)}</span>
          </div>
          <p className="text-gray-600 mt-1">
            <span className="font-medium">{c.fieldName}</span>:{' '}
            <span className="text-red-500 line-through">{c.oldValue ?? '(empty)'}</span>
            {' → '}
            <span className="text-green-600">{c.newValue ?? '(empty)'}</span>
          </p>
        </div>
      ))}
    </div>
  );
}

function TicketDetailModal({
  ticket, employees, editMode, editForm, detailTab, deletingId, editMutation,
  onClose, onSetEditMode, onSetEditForm, onSetDetailTab, onTransition, onDelete, onSetDeletingId, userRole, t,
}: {
  ticket: Ticket;
  employees: Employee[];
  editMode: boolean;
  editForm: Record<string, unknown>;
  detailTab: 'details' | 'history';
  deletingId: string | null;
  editMutation: ReturnType<typeof useEditTicket>;
  onClose: () => void;
  onSetEditMode: (v: boolean) => void;
  onSetEditForm: (v: Record<string, unknown>) => void;
  onSetDetailTab: (v: 'details' | 'history') => void;
  onTransition: (status: string, note?: string) => void;
  onDelete: () => void;
  onSetDeletingId: (v: string | null) => void;
  userRole: string;
  t: (key: string) => string;
}) {
  const ef = ticket.editableFields ?? [];
  const canEdit = ef.length > 0;
  const isTerminal = ticket.status === 'closed' || ticket.status === 'skipped';

  function handleSaveEdit() {
    const changes: Record<string, unknown> = {};
    if (ef.includes('title') && editForm.title !== ticket.title) changes.title = editForm.title;
    if (ef.includes('description') && editForm.description !== ticket.description) changes.description = editForm.description;
    if (ef.includes('severity') && editForm.severity !== ticket.severity) changes.severity = editForm.severity;
    if (ef.includes('area') && editForm.area !== ticket.area) changes.area = editForm.area;
    if (ef.includes('category') && editForm.category !== ticket.category) changes.category = editForm.category;
    if (ef.includes('assignedUserId')) {
      const newVal = (editForm.assignedUserId as string) || null;
      const oldVal = ticket.assignedUserId ?? null;
      if (newVal !== oldVal) changes.assignedUserId = newVal;
    }
    if (ef.includes('dueAt')) {
      const newVal = editForm.dueAt ? new Date(editForm.dueAt as string).toISOString() : null;
      const oldVal = ticket.dueAt ?? null;
      if (newVal !== oldVal) changes.dueAt = newVal;
    }
    if (ef.includes('isInspection') && editForm.isInspection !== ticket.isInspection) changes.isInspection = editForm.isInspection;

    if (Object.keys(changes).length === 0) {
      onSetEditMode(false);
      return;
    }
    editMutation.mutate({ id: ticket.id, changes }, { onSuccess: () => onSetEditMode(false) });
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-start justify-between p-5 border-b">
          <div className="flex-1 min-w-0 pr-4">
            {editMode && ef.includes('title') ? (
              <input
                value={editForm.title as string}
                onChange={(e) => onSetEditForm({ ...editForm, title: e.target.value })}
                className="w-full border rounded-lg px-3 py-1.5 text-base font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            ) : (
              <h2 className="font-bold text-gray-900 text-base leading-snug">{ticket.title}</h2>
            )}
            <p className="text-xs text-gray-400 mt-0.5">{ticket.area} › {ticket.category}</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none flex-shrink-0">✕</button>
        </div>

        {/* Tab bar */}
        <div className="flex border-b">
          <button
            onClick={() => onSetDetailTab('details')}
            className={`flex-1 py-2 text-sm font-medium text-center border-b-2 transition-colors ${detailTab === 'details' ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-400 hover:text-gray-600'}`}
          >
            {t('ticket.description') || 'Details'}
          </button>
          <button
            onClick={() => onSetDetailTab('history')}
            className={`flex-1 py-2 text-sm font-medium text-center border-b-2 transition-colors ${detailTab === 'history' ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-400 hover:text-gray-600'}`}
          >
            {t('ticket.changeHistory')}
          </button>
        </div>

        <div className="p-5 space-y-4">
          {detailTab === 'history' ? (
            <ChangeHistoryTab ticketId={ticket.id} />
          ) : (
            <>
              {/* Badges */}
              <div className="flex flex-wrap gap-2">
                <StatusChip status={ticket.status} />
                <SeverityBadge severity={ticket.severity} />
                {ticket.recurringTemplate && (
                  <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">🔄 Recurring ({ticket.recurringTemplate.frequency})</span>
                )}
                {ticket.isRepeatIssue && (
                  <span className="text-xs bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full">⚠️ Repeat issue</span>
                )}
                {ticket.isInspection && (
                  <span className="text-xs bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full">🔍 Inspection</span>
                )}
              </div>

              {/* Editable severity */}
              {editMode && ef.includes('severity') && (
                <div>
                  <p className="text-xs font-medium text-gray-500 uppercase mb-2">{t('ticket.severity')}</p>
                  <div className="flex gap-2">
                    {SEVERITY_OPTIONS.map((s) => (
                      <button
                        key={s.value}
                        type="button"
                        onClick={() => onSetEditForm({ ...editForm, severity: s.value })}
                        className={`flex-1 py-2 rounded-lg border-2 text-xs font-semibold transition-colors ${editForm.severity === s.value ? s.color : 'border-gray-200 text-gray-500'}`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Description */}
              <div>
                <p className="text-xs font-medium text-gray-500 uppercase mb-1">{t('ticket.description')}</p>
                {editMode && ef.includes('description') ? (
                  <textarea
                    rows={3}
                    value={editForm.description as string}
                    onChange={(e) => onSetEditForm({ ...editForm, description: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                  />
                ) : (
                  <p className="text-sm text-gray-700 whitespace-pre-wrap">{ticket.description || '—'}</p>
                )}
              </div>

              {/* Editable area/category */}
              {editMode && (ef.includes('area') || ef.includes('category')) && (
                <div className="grid grid-cols-2 gap-3">
                  {ef.includes('area') && (
                    <div>
                      <p className="text-xs font-medium text-gray-500 uppercase mb-1">{t('ticket.area')}</p>
                      <select
                        value={editForm.area as string}
                        onChange={(e) => onSetEditForm({ ...editForm, area: e.target.value })}
                        className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        {AREA_OPTIONS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                      </select>
                    </div>
                  )}
                  {ef.includes('category') && (
                    <div>
                      <p className="text-xs font-medium text-gray-500 uppercase mb-1">{t('ticket.category')}</p>
                      <select
                        value={editForm.category as string}
                        onChange={(e) => onSetEditForm({ ...editForm, category: e.target.value })}
                        className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        {CATEGORY_OPTIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                      </select>
                    </div>
                  )}
                </div>
              )}

              {/* Meta grid */}
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-xs text-gray-400">Assigned to</p>
                  {editMode && ef.includes('assignedUserId') ? (
                    <select
                      value={editForm.assignedUserId as string}
                      onChange={(e) => onSetEditForm({ ...editForm, assignedUserId: e.target.value })}
                      className="w-full border rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="">Unassigned</option>
                      {employees.filter((e) => e.role === 'employee').map((e) => (
                        <option key={e.id} value={e.id}>{e.name}</option>
                      ))}
                    </select>
                  ) : (
                    <p className="font-medium text-gray-800">{ticket.assignedUser?.name ?? '—'}</p>
                  )}
                </div>
                <div>
                  <p className="text-xs text-gray-400">Created</p>
                  <p className="font-medium text-gray-800">{formatDate(ticket.createdAt)}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-400">Deadline</p>
                  {editMode && ef.includes('dueAt') ? (
                    <input
                      type="datetime-local"
                      value={editForm.dueAt as string}
                      onChange={(e) => onSetEditForm({ ...editForm, dueAt: e.target.value })}
                      className="w-full border rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  ) : ticket.dueAt ? (
                    <>
                      <p className="font-medium text-gray-800">{formatDate(ticket.dueAt)}</p>
                      {ticket.submittedAt ? (
                        <p className="text-xs mt-0.5">
                          Submitted: <SubmissionTiming dueAt={ticket.dueAt} submittedAt={ticket.submittedAt} />
                        </p>
                      ) : (
                        <p className={`text-xs mt-0.5 ${formatTimeRemaining(ticket.dueAt).color}`}>
                          {formatTimeRemaining(ticket.dueAt).text}
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="font-medium text-gray-800">—</p>
                  )}
                </div>
                {ticket.submittedAt && !ticket.dueAt && (
                  <div>
                    <p className="text-xs text-gray-400">Submitted</p>
                    <p className="font-medium text-gray-800">{formatDate(ticket.submittedAt)}</p>
                  </div>
                )}
                {ticket.closedAt && (
                  <div>
                    <p className="text-xs text-gray-400">Closed</p>
                    <p className="font-medium text-gray-800">{formatDate(ticket.closedAt)}</p>
                  </div>
                )}
              </div>

              {/* Editable isInspection */}
              {editMode && ef.includes('isInspection') && (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={editForm.isInspection as boolean}
                    onChange={(e) => onSetEditForm({ ...editForm, isInspection: e.target.checked })}
                    className="h-4 w-4 rounded border-gray-300 text-blue-600"
                  />
                  <span className="text-gray-700">Inspection (requires before + after photos)</span>
                </label>
              )}

              {/* Checklist (read-only for authority) */}
              {ticket.checklistItems?.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-gray-500 uppercase mb-2">
                    Checklist ({ticket.checklistItems.filter((i) => i.checked).length}/{ticket.checklistItems.length} done)
                  </p>
                  <div className="space-y-1">
                    {ticket.checklistItems.map((item) => (
                      <div key={item.id} className={`flex items-start gap-2 px-3 py-2 rounded-lg border text-sm ${item.checked ? 'bg-green-50 border-green-200 text-green-800' : 'bg-gray-50 border-gray-200 text-gray-700'}`}>
                        <span className="mt-0.5 flex-shrink-0">{item.checked ? '✅' : '⬜'}</span>
                        <span className={item.checked ? 'line-through opacity-70' : ''}>{item.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Photos */}
              {ticket.photos.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-gray-500 uppercase mb-2">Photos ({ticket.photos.length})</p>
                  <div className="grid grid-cols-2 gap-2">
                    {ticket.photos.map((photo) => (
                      <div key={photo.id} className="relative">
                        <img src={photo.url} alt={photo.photoType} className="w-full h-36 object-cover rounded-lg border border-gray-200" />
                        <span className="absolute bottom-1 left-1 text-xs bg-black/60 text-white px-1.5 py-0.5 rounded capitalize">{photo.photoType}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Voice memo */}
              {ticket.voiceMemoUrl && (
                <div>
                  <p className="text-xs font-medium text-gray-500 uppercase mb-2">🎙️ Voice Note</p>
                  <audio src={ticket.voiceMemoUrl} controls className="w-full h-8" />
                </div>
              )}

              {/* Edit save/cancel */}
              {editMode && (
                <div className="flex gap-2 pt-1 border-t">
                  <button
                    onClick={handleSaveEdit}
                    disabled={editMutation.isPending}
                    className="flex-1 bg-blue-600 text-white py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
                  >
                    {editMutation.isPending ? 'Saving...' : t('ticket.saveChanges')}
                  </button>
                  <button
                    onClick={() => onSetEditMode(false)}
                    className="flex-1 border border-gray-300 text-gray-600 py-2 rounded-lg text-sm font-medium hover:bg-gray-50"
                  >
                    {t('ticket.cancelEdit')}
                  </button>
                </div>
              )}

              {/* Actions */}
              {!editMode && (ticket.status === 'needs_review' || ticket.recurringTemplate || userRole === 'mother' || canEdit) && (
                <div className="flex gap-2 flex-wrap pt-1 border-t">
                  {canEdit && !isTerminal && (
                    <button
                      onClick={() => onSetEditMode(true)}
                      className="px-4 bg-blue-100 text-blue-700 py-2 rounded-lg text-sm font-medium hover:bg-blue-200"
                    >
                      {t('ticket.edit')}
                    </button>
                  )}
                  {ticket.status === 'needs_review' && (
                    <>
                      <button
                        onClick={() => onTransition('closed')}
                        className="flex-1 bg-green-600 text-white py-2 rounded-lg text-sm font-medium hover:bg-green-700"
                      >
                        {t('ticket.close')}
                      </button>
                      <button
                        onClick={() => onTransition('in_progress', 'rejected')}
                        className="flex-1 bg-red-500 text-white py-2 rounded-lg text-sm font-medium hover:bg-red-600"
                      >
                        {t('ticket.reject')}
                      </button>
                    </>
                  )}
                  {ticket.recurringTemplate && (ticket.status === 'open' || ticket.status === 'in_progress') && (
                    <button
                      onClick={() => onTransition('skipped')}
                      className="px-4 bg-yellow-500 text-white py-2 rounded-lg text-sm font-medium hover:bg-yellow-600"
                    >
                      Skip Task
                    </button>
                  )}
                  {userRole === 'mother' && (
                    deletingId === ticket.id ? (
                      <>
                        <button onClick={onDelete} className="px-4 bg-red-600 text-white py-2 rounded-lg text-sm font-medium hover:bg-red-700">Confirm Delete</button>
                        <button onClick={() => onSetDeletingId(null)} className="px-4 border border-gray-300 text-gray-600 py-2 rounded-lg text-sm font-medium hover:bg-gray-50">Cancel</button>
                      </>
                    ) : (
                      <button onClick={() => onSetDeletingId(ticket.id)} className="px-4 bg-gray-800 text-white py-2 rounded-lg text-sm font-medium hover:bg-red-700">🗑 Delete</button>
                    )
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function AuthorityDashboard() {
  const { t, i18n } = useTranslation();
  const { user, logout } = useAuth();
  const { data: tickets = [], isLoading } = useTickets();
  const { data: scoreSummaries = [] } = useAllScores();
  const { data: templates = [], isLoading: templatesLoading } = useTemplates();
  const transition = useTransitionTicket();
  const createTicket = useCreateTicket();
  const deleteTicket = useDeleteTicket();
  const editTicketMutation = useEditTicket();
  const createTemplate = useCreateTemplate();
  const updateTemplate = useUpdateTemplate();
  const deleteTemplate = useDeleteTemplate();

  const [statusFilter, setStatusFilter] = useState('');
  const [tab, setTab] = useState<'tickets' | 'team' | 'report' | 'recurring'>('tickets');
  const [sortKey, setSortKey] = useState<SortKey>('title');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const { data: selectedTicketDetail } = useTicket(selectedTicketId ?? '');
  const selectedTicket = selectedTicketId ? (selectedTicketDetail ?? tickets.find((t) => t.id === selectedTicketId) ?? null) : null;
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [checklistItems, setChecklistItems] = useState<string[]>([]);
  const [editMode, setEditMode] = useState(false);
  const [editForm, setEditForm] = useState<Record<string, unknown>>({});
  const [detailTab, setDetailTab] = useState<'details' | 'history'>('details');

  // Recurring template detail modal state
  const [selectedTemplate, setSelectedTemplate] = useState<RecurringTemplate | null>(null);
  const [editingTemplate, setEditingTemplate] = useState(false);
  const [deletingTemplateId, setDeletingTemplateId] = useState<string | null>(null);
  const [templateForm, setTemplateForm] = useState({ name: '', description: '', frequency: 'daily' as 'daily' | 'weekly' | 'monthly', severity: 'minor', assignedUserId: '', isInspection: false, area: '', category: '' });
  const [templateChecklistItems, setTemplateChecklistItems] = useState<string[]>([]);
  const [templateChecklistDraft, setTemplateChecklistDraft] = useState('');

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
    transition.mutate({ id, status, note });
  }

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const { dueAt, isRecurring, frequency, checklistDraft, ...rest } = form;
    const done = () => { setShowCreate(false); setForm(EMPTY_FORM); setChecklistItems([]); };
    if (isRecurring) {
      createTemplate.mutate(
        {
          name: rest.title,
          description: rest.description,
          frequency,
          assignedRoles: [],
          assignedUserId: rest.assignedUserId || undefined,
          isInspection: rest.isInspection,
          severityDefault: rest.severity as 'minor' | 'needs_fix_today' | 'immediate_interrupt',
          area: rest.area,
          category: rest.category,
          checklistItems,
        } as any,
        { onSuccess: done }
      );
    } else {
      createTicket.mutate(
        {
          ...rest,
          assignedUserId: rest.assignedUserId || undefined,
          dueAt: dueAt ? new Date(dueAt).toISOString() : undefined,
        },
        { onSuccess: done }
      );
    }
  }

  function openTemplateEdit(tpl: RecurringTemplate) {
    setTemplateForm({
      name: tpl.name,
      description: tpl.description,
      frequency: (tpl.frequency as 'daily' | 'weekly' | 'monthly'),
      severity: tpl.severityDefault,
      assignedUserId: tpl.assignedUserId ?? '',
      isInspection: tpl.isInspection,
      area: tpl.area,
      category: tpl.category,
    });
    setTemplateChecklistItems(tpl.checklistItems.map((i) => i.text));
    setTemplateChecklistDraft('');
    setEditingTemplate(true);
  }

  function handleTemplateSave(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTemplate) return;
    updateTemplate.mutate(
      {
        id: selectedTemplate.id,
        name: templateForm.name,
        description: templateForm.description,
        frequency: templateForm.frequency as any,
        severityDefault: templateForm.severity,
        assignedUserId: templateForm.assignedUserId || null,
        isInspection: templateForm.isInspection,
        area: templateForm.area,
        category: templateForm.category,
        checklistItems: templateChecklistItems,
      } as any,
      {
        onSuccess: (updated) => {
          setSelectedTemplate(updated as RecurringTemplate);
          setEditingTemplate(false);
        },
      }
    );
  }

  function handleTemplateToggleActive(tpl: RecurringTemplate) {
    updateTemplate.mutate(
      { id: tpl.id, isActive: !tpl.isActive } as any,
      {
        onSuccess: (updated) => {
          setSelectedTemplate(updated as RecurringTemplate);
        },
      }
    );
  }

  function handleTemplateDelete(id: string) {
    deleteTemplate.mutate(id, {
      onSuccess: () => {
        setDeletingTemplateId(null);
        setSelectedTemplate(null);
      },
    });
  }

  const TAB_LABELS: Record<string, string> = {
    tickets: t('nav.tickets'),
    team: t('nav.team'),
    report: t('nav.report'),
    recurring: '🔄 Recurring',
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white shadow-sm px-6 py-3 flex items-center justify-between">
        <h1 className="font-bold text-lg text-gray-900">{t('app.title')}</h1>
        <div className="flex items-center gap-3">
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

      <div className="bg-white border-b px-6 flex gap-4">
        {(['tickets', 'team', 'report', 'recurring'] as const).map((t2) => (
          <button
            key={t2}
            onClick={() => setTab(t2)}
            className={`py-3 text-sm font-medium border-b-2 whitespace-nowrap ${tab === t2 ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500'}`}
          >
            {TAB_LABELS[t2]}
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
                      <tr key={ticket.id} className="hover:bg-gray-50 cursor-pointer" onClick={() => { setSelectedTicketId(ticket.id); setEditMode(false); setDetailTab('details'); }}>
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

        {/* ── REPORT TAB ── */}
        {tab === 'report' && <WeeklyReportContent />}

        {/* ── RECURRING TAB ── */}
        {tab === 'recurring' && (
          <>
            <div className="mb-4">
              <p className="text-sm text-gray-500">Recurring templates auto-generate new ticket instances on their schedule. Click a row to view or edit. To create a new recurring task, use the <strong>+ New Ticket</strong> button in the Tasks tab with the "Recurring task" toggle.</p>
            </div>

            {templatesLoading ? (
              <p className="text-gray-400 text-center py-8">{t('app.loading')}</p>
            ) : (
              <div className="bg-white rounded-xl shadow-sm overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 border-b">
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Name</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Frequency</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Severity</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Assigned To</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Area / Category</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Checklist</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {templates.map((tpl) => (
                      <tr
                        key={tpl.id}
                        className="hover:bg-gray-50 cursor-pointer"
                        onClick={() => { setSelectedTemplate(tpl); setEditingTemplate(false); setDeletingTemplateId(null); }}
                      >
                        <td className="px-4 py-3">
                          <p className="font-medium text-gray-900">{tpl.name}</p>
                          {tpl.description && <p className="text-xs text-gray-400 mt-0.5 truncate max-w-xs">{tpl.description}</p>}
                        </td>
                        <td className="px-4 py-3">
                          <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-medium">
                            {FREQ_LABELS[tpl.frequency] ?? tpl.frequency}
                          </span>
                        </td>
                        <td className="px-4 py-3"><SeverityBadge severity={tpl.severityDefault} /></td>
                        <td className="px-4 py-3 text-gray-600">{tpl.assignedUser?.name ?? '—'}</td>
                        <td className="px-4 py-3 text-xs text-gray-500">{tpl.area} › {tpl.category}</td>
                        <td className="px-4 py-3 text-xs text-gray-500">
                          {tpl.checklistItems.length > 0 ? (
                            <span className="text-gray-700">{tpl.checklistItems.length} item{tpl.checklistItems.length !== 1 ? 's' : ''}</span>
                          ) : (
                            <span className="text-gray-300">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {tpl.isActive ? (
                            <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-medium">Active</span>
                          ) : (
                            <span className="text-xs bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full font-medium">Paused</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {templates.length === 0 && (
                  <p className="text-center text-gray-400 py-8">No recurring templates yet. Create one above.</p>
                )}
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
              <div>
                <label className="block text-xs text-gray-500 mb-1">Title<span className="text-red-500 ml-0.5">*</span></label>
                <input
                  required
                  placeholder="Title"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <textarea
                placeholder="Description"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                rows={2}
              />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Area<span className="text-red-500 ml-0.5">*</span></label>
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
                  <label className="block text-xs text-gray-500 mb-1">Category<span className="text-red-500 ml-0.5">*</span></label>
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
              {/* Recurring toggle */}
              <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={form.isRecurring}
                  onChange={(e) => { setForm({ ...form, isRecurring: e.target.checked, dueAt: '' }); setChecklistItems([]); }}
                  className="rounded"
                />
                <span>🔄 Recurring task <span className="text-gray-400 font-normal">(auto-generates on schedule)</span></span>
              </label>

              {form.isRecurring ? (
                <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 space-y-3">
                  {/* Frequency */}
                  <div>
                    <label className="block text-xs font-medium text-blue-800 mb-1">Repeats</label>
                    <div className="flex gap-2">
                      {(['daily', 'weekly', 'monthly'] as const).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setForm({ ...form, frequency: f })}
                          className={`flex-1 py-2 rounded-lg text-sm font-medium border transition-colors capitalize ${
                            form.frequency === f
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white text-blue-700 border-blue-300 hover:border-blue-500'
                          }`}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                    <p className="text-xs text-blue-600 mt-1">
                      {form.frequency === 'daily' && 'A new task is created every day'}
                      {form.frequency === 'weekly' && 'A new task is created every Monday'}
                      {form.frequency === 'monthly' && 'A new task is created on the 1st of each month'}
                    </p>
                  </div>

                  {/* Checklist editor */}
                  <div>
                    <label className="block text-xs font-medium text-blue-800 mb-1">
                      Checklist <span className="font-normal text-blue-600">({checklistItems.length} items — employee must check all before submitting)</span>
                    </label>
                    {checklistItems.length > 0 && (
                      <ul className="space-y-1 mb-2">
                        {checklistItems.map((item, idx) => (
                          <li key={idx} className="flex items-center gap-2 bg-white rounded-lg px-3 py-2 border border-blue-100">
                            <span className="text-xs text-blue-400 w-4">{idx + 1}.</span>
                            <span className="flex-1 text-sm text-gray-800">{item}</span>
                            <button
                              type="button"
                              onClick={() => setChecklistItems((prev) => prev.filter((_, i) => i !== idx))}
                              className="text-gray-300 hover:text-red-500 text-base leading-none"
                            >
                              ✕
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={form.checklistDraft}
                        onChange={(e) => setForm({ ...form, checklistDraft: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const val = form.checklistDraft.trim();
                            if (val) { setChecklistItems((prev) => [...prev, val]); setForm({ ...form, checklistDraft: '' }); }
                          }
                        }}
                        placeholder="Add checklist item…"
                        className="flex-1 border border-blue-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400 bg-white"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const val = form.checklistDraft.trim();
                          if (val) { setChecklistItems((prev) => [...prev, val]); setForm({ ...form, checklistDraft: '' }); }
                        }}
                        className="px-3 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700"
                      >
                        Add
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Deadline (optional)</label>
                  <input
                    type="datetime-local"
                    value={form.dueAt}
                    onChange={(e) => setForm({ ...form, dueAt: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              )}
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => { setShowCreate(false); setForm(EMPTY_FORM); setChecklistItems([]); }}
                  className="flex-1 border border-gray-300 text-gray-700 py-2 rounded-lg text-sm font-medium hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createTicket.isPending || createTemplate.isPending}
                  className="flex-1 bg-blue-600 text-white py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
                >
                  {createTicket.isPending || createTemplate.isPending
                    ? 'Creating…'
                    : form.isRecurring ? '🔄 Create Recurring Task' : 'Create Ticket'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── TICKET DETAIL MODAL ── */}
      {selectedTicket && (
        <TicketDetailModal
          ticket={selectedTicket}
          employees={employees}
          editMode={editMode}
          editForm={editForm}
          detailTab={detailTab}
          deletingId={deletingId}
          editMutation={editTicketMutation}
          onClose={() => setSelectedTicketId(null)}
          onSetEditMode={(mode) => {
            if (mode) {
              setEditForm({
                title: selectedTicket.title,
                description: selectedTicket.description,
                severity: selectedTicket.severity,
                area: selectedTicket.area,
                category: selectedTicket.category,
                assignedUserId: selectedTicket.assignedUserId ?? '',
                dueAt: selectedTicket.dueAt ? selectedTicket.dueAt.slice(0, 16) : '',
                isInspection: selectedTicket.isInspection,
              });
            }
            setEditMode(mode);
          }}
          onSetEditForm={setEditForm}
          onSetDetailTab={setDetailTab}
          onTransition={(status, note) => { handleTransition(selectedTicket.id, status, note); setSelectedTicketId(null); }}
          onDelete={() => deleteTicket.mutate(selectedTicket.id, { onSuccess: () => { setDeletingId(null); setSelectedTicketId(null); } })}
          onSetDeletingId={setDeletingId}
          userRole={user?.role ?? ''}
          t={t}
        />
      )}

      {/* ── RECURRING TEMPLATE DETAIL MODAL ── */}
      {selectedTemplate && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => { setSelectedTemplate(null); setEditingTemplate(false); setDeletingTemplateId(null); }}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            {/* Header */}
            <div className="flex items-start justify-between p-5 border-b">
              <div className="flex-1 min-w-0 pr-4">
                <h2 className="font-bold text-gray-900 text-base leading-snug">
                  {editingTemplate ? 'Edit Recurring Template' : selectedTemplate.name}
                </h2>
                {!editingTemplate && (
                  <p className="text-xs text-gray-400 mt-0.5">{selectedTemplate.area} › {selectedTemplate.category}</p>
                )}
              </div>
              <button
                onClick={() => { setSelectedTemplate(null); setEditingTemplate(false); setDeletingTemplateId(null); }}
                className="text-gray-400 hover:text-gray-600 text-xl leading-none flex-shrink-0"
              >
                ✕
              </button>
            </div>

            {editingTemplate ? (
              /* ── EDIT FORM ── */
              <form onSubmit={handleTemplateSave} className="p-5 space-y-3">
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Name<span className="text-red-500 ml-0.5">*</span></label>
                  <input
                    required
                    placeholder="Title"
                    value={templateForm.name}
                    onChange={(e) => setTemplateForm({ ...templateForm, name: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <textarea
                  placeholder="Description"
                  value={templateForm.description}
                  onChange={(e) => setTemplateForm({ ...templateForm, description: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                  rows={2}
                />
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-gray-500 mb-1">Area<span className="text-red-500 ml-0.5">*</span></label>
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
                    <label className="block text-xs text-gray-500 mb-1">Category<span className="text-red-500 ml-0.5">*</span></label>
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
                <select
                  value={templateForm.severity}
                  onChange={(e) => setTemplateForm({ ...templateForm, severity: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="minor">Minor</option>
                  <option value="needs_fix_today">Needs Fix Today</option>
                  <option value="immediate_interrupt">Immediate Interrupt</option>
                </select>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Assign to</label>
                  <select
                    value={templateForm.assignedUserId}
                    onChange={(e) => setTemplateForm({ ...templateForm, assignedUserId: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">Unassigned</option>
                    {employees.map((e) => (
                      <option key={e.id} value={e.id}>{e.name}{e.specialty ? ` (${e.specialty})` : ''}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Frequency</label>
                  <div className="flex gap-2">
                    {(['daily', 'weekly', 'monthly'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setTemplateForm({ ...templateForm, frequency: f })}
                        className={`flex-1 py-2 rounded-lg text-sm font-medium border transition-colors capitalize ${
                          templateForm.frequency === f
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-blue-700 border-blue-300 hover:border-blue-500'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={templateForm.isInspection}
                    onChange={(e) => setTemplateForm({ ...templateForm, isInspection: e.target.checked })}
                    className="rounded"
                  />
                  Inspection (requires before + after photos)
                </label>

                {/* Checklist editor */}
                <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 space-y-2">
                  <label className="block text-xs font-medium text-blue-800">
                    Checklist <span className="font-normal text-blue-600">({templateChecklistItems.length} items)</span>
                  </label>
                  {templateChecklistItems.length > 0 && (
                    <ul className="space-y-1">
                      {templateChecklistItems.map((item, idx) => (
                        <li key={idx} className="flex items-center gap-2 bg-white rounded-lg px-3 py-2 border border-blue-100">
                          <span className="text-xs text-blue-400 w-4">{idx + 1}.</span>
                          <span className="flex-1 text-sm text-gray-800">{item}</span>
                          <button
                            type="button"
                            onClick={() => setTemplateChecklistItems((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-gray-300 hover:text-red-500 text-base leading-none"
                          >
                            ✕
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={templateChecklistDraft}
                      onChange={(e) => setTemplateChecklistDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const val = templateChecklistDraft.trim();
                          if (val) { setTemplateChecklistItems((prev) => [...prev, val]); setTemplateChecklistDraft(''); }
                        }
                      }}
                      placeholder="Add checklist item…"
                      className="flex-1 border border-blue-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400 bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const val = templateChecklistDraft.trim();
                        if (val) { setTemplateChecklistItems((prev) => [...prev, val]); setTemplateChecklistDraft(''); }
                      }}
                      className="px-3 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700"
                    >
                      Add
                    </button>
                  </div>
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingTemplate(false)}
                    className="flex-1 border border-gray-300 text-gray-700 py-2 rounded-lg text-sm font-medium hover:bg-gray-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={updateTemplate.isPending}
                    className="flex-1 bg-blue-600 text-white py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
                  >
                    {updateTemplate.isPending ? 'Saving…' : 'Save Changes'}
                  </button>
                </div>
              </form>
            ) : (
              /* ── VIEW MODE ── */
              <div className="p-5 space-y-4">
                {/* Badges */}
                <div className="flex flex-wrap gap-2">
                  <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-medium">
                    🔄 {FREQ_LABELS[selectedTemplate.frequency] ?? selectedTemplate.frequency}
                  </span>
                  <SeverityBadge severity={selectedTemplate.severityDefault} />
                  {selectedTemplate.isActive ? (
                    <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-medium">Active</span>
                  ) : (
                    <span className="text-xs bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full font-medium">Paused</span>
                  )}
                  {selectedTemplate.isInspection && (
                    <span className="text-xs bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full">🔍 Inspection</span>
                  )}
                </div>

                {/* Description */}
                {selectedTemplate.description && (
                  <div>
                    <p className="text-xs font-medium text-gray-500 uppercase mb-1">Description</p>
                    <p className="text-sm text-gray-700 whitespace-pre-wrap">{selectedTemplate.description}</p>
                  </div>
                )}

                {/* Meta */}
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-xs text-gray-400">Assigned to</p>
                    <p className="font-medium text-gray-800">{selectedTemplate.assignedUser?.name ?? '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-400">Created by</p>
                    <p className="font-medium text-gray-800">{selectedTemplate.createdBy.name}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-400">Area</p>
                    <p className="font-medium text-gray-800">{selectedTemplate.area}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-400">Category</p>
                    <p className="font-medium text-gray-800">{selectedTemplate.category}</p>
                  </div>
                </div>

                {/* Checklist (read-only) */}
                {selectedTemplate.checklistItems.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-gray-500 uppercase mb-2">
                      Checklist ({selectedTemplate.checklistItems.length} items copied to each generated ticket)
                    </p>
                    <div className="space-y-1">
                      {selectedTemplate.checklistItems.map((item, idx) => (
                        <div key={item.id} className="flex items-start gap-2 px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 text-sm">
                          <span className="text-xs text-gray-400 mt-0.5 w-4 flex-shrink-0">{idx + 1}.</span>
                          <span className="text-gray-700">{item.text}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Actions */}
                <div className="flex gap-2 flex-wrap pt-1 border-t">
                  <button
                    onClick={() => openTemplateEdit(selectedTemplate)}
                    className="flex-1 bg-blue-600 text-white py-2 rounded-lg text-sm font-medium hover:bg-blue-700"
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => handleTemplateToggleActive(selectedTemplate)}
                    disabled={updateTemplate.isPending}
                    className={`px-4 py-2 rounded-lg text-sm font-medium border disabled:opacity-50 ${
                      selectedTemplate.isActive
                        ? 'border-yellow-400 text-yellow-700 hover:bg-yellow-50'
                        : 'border-green-400 text-green-700 hover:bg-green-50'
                    }`}
                  >
                    {selectedTemplate.isActive ? 'Pause' : 'Resume'}
                  </button>
                  {deletingTemplateId === selectedTemplate.id ? (
                    <>
                      <button
                        onClick={() => handleTemplateDelete(selectedTemplate.id)}
                        disabled={deleteTemplate.isPending}
                        className="px-4 bg-red-600 text-white py-2 rounded-lg text-sm font-medium hover:bg-red-700 disabled:opacity-50"
                      >
                        {deleteTemplate.isPending ? 'Deleting…' : 'Confirm Delete'}
                      </button>
                      <button
                        onClick={() => setDeletingTemplateId(null)}
                        className="px-4 border border-gray-300 text-gray-600 py-2 rounded-lg text-sm font-medium hover:bg-gray-50"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => setDeletingTemplateId(selectedTemplate.id)}
                      className="px-4 bg-gray-800 text-white py-2 rounded-lg text-sm font-medium hover:bg-red-700"
                    >
                      🗑 Delete
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
