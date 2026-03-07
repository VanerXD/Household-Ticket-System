import { useState, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';
import { useTickets, useTicket, useTransitionTicket, useToggleChecklistItem, useCreateTicket, useUploadVoiceMemo, useEmployees, useEditTicket } from '../hooks/useTickets';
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

// ── Voice recorder ──────────────────────────────────────────────────────────
function VoiceRecorder({ onRecorded }: { onRecorded: (blob: Blob | null) => void }) {
  const [recording, setRecording] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  async function start() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        const url = URL.createObjectURL(blob);
        setAudioUrl(url);
        onRecorded(blob);
        stream.getTracks().forEach((t) => t.stop());
      };
      recorder.start();
      setRecording(true);
    } catch {
      alert('Microphone access denied');
    }
  }

  function stop() {
    recorderRef.current?.stop();
    setRecording(false);
  }

  function clear() {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl(null);
    onRecorded(null);
  }

  return (
    <div className="space-y-2">
      {!audioUrl && !recording && (
        <button type="button" onClick={start}
          className="flex items-center gap-2 px-4 py-2 bg-purple-100 text-purple-700 rounded-lg text-sm font-medium hover:bg-purple-200">
          🎙️ Record voice note
        </button>
      )}
      {recording && (
        <button type="button" onClick={stop}
          className="flex items-center gap-2 px-4 py-2 bg-red-100 text-red-700 rounded-lg text-sm font-medium animate-pulse">
          ⏹ Stop recording
        </button>
      )}
      {audioUrl && (
        <div className="flex items-center gap-3">
          <audio src={audioUrl} controls className="h-8 flex-1" />
          <button type="button" onClick={clear} className="text-gray-400 hover:text-red-500 text-xs">✕ Clear</button>
        </div>
      )}
    </div>
  );
}

// ── Employee ticket modal ──────────────────────────────────────────────────
function EmployeeTicketModal({ ticket: listTicket, onClose }: { ticket: Ticket; onClose: () => void }) {
  const { t } = useTranslation();
  const { data: detailTicket } = useTicket(listTicket.id);
  const ticket = detailTicket ?? listTicket;
  const transition = useTransitionTicket();
  const toggleChecklist = useToggleChecklistItem();
  const uploadVoice = useUploadVoiceMemo();
  const editMutation = useEditTicket();
  const [locallyUploaded, setLocallyUploaded] = useState<string[]>([]);
  const [transitionError, setTransitionError] = useState<string | null>(null);
  const [voiceBlob, setVoiceBlob] = useState<Blob | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [editingDesc, setEditingDesc] = useState(false);
  const [editTitle, setEditTitle] = useState(ticket.title);
  const [editDesc, setEditDesc] = useState(ticket.description);
  // Optimistic local overrides for checklist: { itemId: checkedState }
  const [localChecked, setLocalChecked] = useState<Record<string, boolean>>({});

  const ef = ticket.editableFields ?? [];
  const canEditTitle = ef.includes('title');
  const canEditDesc = ef.includes('description');

  function saveTitle() {
    if (editTitle.trim() && editTitle !== ticket.title) {
      editMutation.mutate({ id: ticket.id, changes: { title: editTitle.trim() } });
    }
    setEditingTitle(false);
  }

  function saveDesc() {
    if (editDesc !== ticket.description) {
      editMutation.mutate({ id: ticket.id, changes: { description: editDesc } });
    }
    setEditingDesc(false);
  }

  // Merge server-side photo types with types uploaded this session
  const uploadedTypes = [
    ...ticket.photos.map((p) => p.photoType),
    ...locallyUploaded,
  ];
  const hasBefore = uploadedTypes.includes('before');
  const hasAfter = uploadedTypes.includes('after');
  const hasCompletion = uploadedTypes.includes('completion');

  // Checklist: all items must be checked
  const checklistItems = ticket.checklistItems ?? [];
  const allChecked = checklistItems.length === 0 || checklistItems.every((item) =>
    item.id in localChecked ? localChecked[item.id] : item.checked
  );

  const photosOk = ticket.isInspection ? hasBefore && hasAfter : hasCompletion;
  const canSubmit = photosOk && allChecked;

  function handleToggleItem(itemId: string, currentChecked: boolean) {
    const next = !currentChecked;
    setLocalChecked((prev) => ({ ...prev, [itemId]: next }));
    toggleChecklist.mutate({ itemId, checked: next }, {
      onError: () => setLocalChecked((prev) => ({ ...prev, [itemId]: currentChecked })),
    });
  }

  function handleTransition(status: string) {
    setTransitionError(null);
    // If a new voice recording exists, upload it before (or in parallel with) the transition
    const doTransition = () => transition.mutate({ id: ticket.id, status }, {
      onSuccess: () => onClose(),
      onError: (err: unknown) => {
        const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
        setTransitionError(typeof msg === 'string' ? msg : 'Failed to update. Try again.');
      },
    });

    if (voiceBlob && status === 'needs_review') {
      uploadVoice.mutate({ ticketId: ticket.id, audioBlob: voiceBlob }, { onSettled: doTransition });
    } else {
      doTransition();
    }
  }

  return (
    <div
      className="fixed inset-0 bg-black/60 flex items-end sm:items-center justify-center z-50 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full sm:max-w-md max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between p-5 border-b">
          <div className="flex-1 min-w-0 pr-4">
            {editingTitle ? (
              <div className="flex gap-2 items-center">
                <input
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') saveTitle(); if (e.key === 'Escape') setEditingTitle(false); }}
                  autoFocus
                  className="flex-1 border rounded-lg px-2 py-1 text-base font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button onClick={saveTitle} className="text-green-600 text-sm font-medium">Save</button>
                <button onClick={() => setEditingTitle(false)} className="text-gray-400 text-sm">Cancel</button>
              </div>
            ) : (
              <div className="flex items-center gap-1">
                <h2 className="font-bold text-gray-900 text-base leading-snug">{ticket.title}</h2>
                {canEditTitle && (
                  <button onClick={() => { setEditTitle(ticket.title); setEditingTitle(true); }} className="text-gray-400 hover:text-blue-500 text-sm flex-shrink-0">✏️</button>
                )}
              </div>
            )}
            <p className="text-xs text-gray-400 mt-0.5">{ticket.area} › {ticket.category}</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none flex-shrink-0">✕</button>
        </div>

        <div className="p-5 space-y-4">
          {/* Badges */}
          <div className="flex flex-wrap gap-2">
            <StatusChip status={ticket.status} />
            <SeverityBadge severity={ticket.severity} />
            {ticket.isInspection && (
              <span className="text-xs bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full">🔍 Inspection</span>
            )}
            {ticket.isRepeatIssue && (
              <span className="text-xs bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full">⚠️ Repeat</span>
            )}
          </div>

          {/* Description */}
          <div>
            <div className="flex items-center gap-1 mb-1">
              <p className="text-xs font-medium text-gray-500 uppercase">Description</p>
              {canEditDesc && !editingDesc && (
                <button onClick={() => { setEditDesc(ticket.description); setEditingDesc(true); }} className="text-gray-400 hover:text-blue-500 text-xs">✏️</button>
              )}
            </div>
            {editingDesc ? (
              <div className="space-y-2">
                <textarea
                  rows={3}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  autoFocus
                  className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                />
                <div className="flex gap-2">
                  <button onClick={saveDesc} className="text-green-600 text-sm font-medium">Save</button>
                  <button onClick={() => setEditingDesc(false)} className="text-gray-400 text-sm">Cancel</button>
                </div>
              </div>
            ) : (
              <p className="text-sm text-gray-700 whitespace-pre-wrap">{ticket.description || '—'}</p>
            )}
          </div>

          {/* Checklist */}
          {checklistItems.length > 0 && (
            <div>
              <p className="text-xs font-medium text-gray-500 uppercase mb-2">
                Checklist ({checklistItems.filter((i) => (i.id in localChecked ? localChecked[i.id] : i.checked)).length}/{checklistItems.length})
              </p>
              <div className="space-y-2">
                {checklistItems.map((item) => {
                  const isChecked = item.id in localChecked ? localChecked[item.id] : item.checked;
                  return (
                    <label
                      key={item.id}
                      className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                        isChecked ? 'bg-green-50 border-green-200' : 'bg-gray-50 border-gray-200'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => handleToggleItem(item.id, isChecked)}
                        className="mt-0.5 h-4 w-4 rounded border-gray-300 text-green-600 focus:ring-green-500"
                        disabled={ticket.status !== 'in_progress'}
                      />
                      <span className={`text-sm ${isChecked ? 'text-green-700 line-through' : 'text-gray-800'}`}>
                        {item.text}
                      </span>
                    </label>
                  );
                })}
              </div>
              {!allChecked && ticket.status === 'in_progress' && (
                <p className="text-xs text-amber-600 mt-2">✅ Complete all checklist items to submit</p>
              )}
            </div>
          )}

          {/* Deadline */}
          {ticket.dueAt && (
            <div>
              <p className="text-xs font-medium text-gray-500 uppercase mb-1">Deadline</p>
              <p className={`text-sm font-medium ${formatTimeRemaining(ticket.dueAt).color}`}>
                {formatDate(ticket.dueAt)} · {formatTimeRemaining(ticket.dueAt).text}
              </p>
            </div>
          )}

          {/* Uploaded photos grid */}
          {ticket.photos.length > 0 && (
            <div>
              <p className="text-xs font-medium text-gray-500 uppercase mb-2">
                Photos ({ticket.photos.length})
              </p>
              <div className="grid grid-cols-2 gap-2">
                {ticket.photos.map((photo) => (
                  <div key={photo.id} className="relative">
                    <img
                      src={photo.url}
                      alt={photo.photoType}
                      className="w-full h-32 object-cover rounded-lg border border-gray-200"
                    />
                    <span className="absolute bottom-1 left-1 text-xs bg-black/60 text-white px-1.5 py-0.5 rounded capitalize">
                      {photo.photoType}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Voice memo playback */}
          {ticket.voiceMemoUrl && (
            <div>
              <p className="text-xs font-medium text-gray-500 uppercase mb-2">🎙️ Voice Note</p>
              <audio src={ticket.voiceMemoUrl} controls className="w-full h-8" />
            </div>
          )}

          {/* Photo upload section — only when in progress */}
          {ticket.status === 'in_progress' && (
            <div>
              <p className="text-xs font-medium text-gray-500 uppercase mb-2">Add Photos</p>
              <div className="space-y-2">
                {ticket.isInspection ? (
                  <>
                    <div className="p-3 bg-gray-50 rounded-lg border border-gray-200">
                      <p className="text-xs font-medium text-gray-600 mb-2">Before photo</p>
                      {hasBefore
                        ? <p className="text-sm text-green-600 font-medium">✓ Added</p>
                        : <PhotoUpload
                            ticketId={ticket.id}
                            photoType="before"
                            onUploaded={() => setLocallyUploaded((p) => [...p, 'before'])}
                          />
                      }
                    </div>
                    <div className="p-3 bg-gray-50 rounded-lg border border-gray-200">
                      <p className="text-xs font-medium text-gray-600 mb-2">After photo</p>
                      {hasAfter
                        ? <p className="text-sm text-green-600 font-medium">✓ Added</p>
                        : <PhotoUpload
                            ticketId={ticket.id}
                            photoType="after"
                            onUploaded={() => setLocallyUploaded((p) => [...p, 'after'])}
                          />
                      }
                    </div>
                  </>
                ) : (
                  <div className="p-3 bg-gray-50 rounded-lg border border-gray-200">
                    <p className="text-xs font-medium text-gray-600 mb-2">Completion photo</p>
                    {hasCompletion
                      ? <p className="text-sm text-green-600 font-medium">✓ Added</p>
                      : <PhotoUpload
                          ticketId={ticket.id}
                          photoType="completion"
                          onUploaded={() => setLocallyUploaded((p) => [...p, 'completion'])}
                        />
                    }
                  </div>
                )}
                {!canSubmit && (
                  <p className="text-xs text-amber-600">
                    📷 {ticket.isInspection
                      ? 'Add a before photo and an after photo to submit'
                      : 'Add a completion photo to submit'}
                  </p>
                )}
              </div>

              {/* Voice note — optional, uploaded on submit */}
              <div>
                <p className="text-xs font-medium text-gray-500 uppercase mb-2">🎙️ Voice note (optional)</p>
                {ticket.voiceMemoUrl && !voiceBlob
                  ? <audio src={ticket.voiceMemoUrl} controls className="w-full h-8" />
                  : <VoiceRecorder onRecorded={setVoiceBlob} />
                }
              </div>
            </div>
          )}

          {/* Action buttons */}
          <div className="pt-2 border-t space-y-2">
            {ticket.status === 'open' && (
              <button
                onClick={() => handleTransition('in_progress')}
                disabled={transition.isPending}
                className="w-full bg-blue-600 text-white py-3 rounded-xl text-sm font-semibold hover:bg-blue-700 disabled:opacity-50"
              >
                {transition.isPending ? 'Starting…' : t('ticket.startTask')}
              </button>
            )}
            {ticket.status === 'in_progress' && (
              <button
                onClick={() => handleTransition('needs_review')}
                disabled={!canSubmit || transition.isPending}
                className={`w-full py-3 rounded-xl text-sm font-semibold transition-colors ${
                  canSubmit
                    ? 'bg-green-600 text-white hover:bg-green-700'
                    : 'bg-gray-200 text-gray-400 cursor-not-allowed'
                } disabled:opacity-60`}
              >
                {transition.isPending ? 'Submitting…' : t('ticket.submitForReview')}
              </button>
            )}
            {!!ticket.recurringTemplate && (ticket.status === 'open' || ticket.status === 'in_progress') && (
              <button
                onClick={() => handleTransition('skipped')}
                disabled={transition.isPending}
                className="w-full bg-gray-100 text-gray-600 py-2.5 rounded-xl text-sm font-medium hover:bg-gray-200 disabled:opacity-50"
              >
                {transition.isPending ? 'Skipping…' : '⏭️ Skip this task'}
              </button>
            )}
            {transitionError && (
              <p className="text-sm text-red-500 text-center">{transitionError}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Create ticket modal (employee) ────────────────────────────────────────
const AREAS = [
  { value: 'kitchen',  icon: '🍳', label: 'Kitchen' },
  { value: 'bathroom', icon: '🚿', label: 'Bathroom' },
  { value: 'bedroom',  icon: '🛏️', label: 'Bedroom' },
  { value: 'living',   icon: '🛋️', label: 'Living' },
  { value: 'pool',     icon: '🏊', label: 'Pool' },
  { value: 'yard',     icon: '🌿', label: 'Yard' },
  { value: 'laundry',  icon: '👕', label: 'Laundry' },
  { value: 'garage',   icon: '🔧', label: 'Garage' },
  { value: 'exterior', icon: '🏡', label: 'Outside' },
];

const CATEGORIES = [
  { value: 'cleaning',    icon: '🧹', label: 'Cleaning' },
  { value: 'repair',      icon: '🔨', label: 'Repair' },
  { value: 'maintenance', icon: '⚙️', label: 'Maint.' },
  { value: 'pool_care',   icon: '💧', label: 'Pool Care' },
  { value: 'cooking',     icon: '🍽️', label: 'Cooking' },
  { value: 'laundry',     icon: '👕', label: 'Laundry' },
  { value: 'gardening',   icon: '🌱', label: 'Garden' },
  { value: 'inspection',  icon: '🔍', label: 'Inspect' },
  { value: 'errand',      icon: '📦', label: 'Other' },
];

const CATEGORY_SPECIALTY: Record<string, string> = {
  cleaning:    'housekeeper',
  laundry:     'housekeeper',
  gardening:   'housekeeper',
  repair:      'handyman',
  maintenance: 'handyman',
  pool_care:   'pool maintenance',
  cooking:     'cook',
};

function CreateTicketModal({ onClose }: { onClose: () => void }) {
  const createTicket = useCreateTicket();
  const uploadVoice = useUploadVoiceMemo();
  const { data: employees = [] } = useEmployees();
  const [form, setForm] = useState({
    area: '',
    category: '',
    title: '',
    description: '',
    severity: 'minor' as 'minor' | 'needs_fix_today',
  });
  const [voiceBlob, setVoiceBlob] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);

  const autoAssignee = form.category
    ? employees.find((e) => e.specialty === CATEGORY_SPECIALTY[form.category])
    : null;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.area || !form.category || !form.title.trim()) return;
    setError(null);
    createTicket.mutate(
      {
        title: form.title.trim(),
        description: form.description.trim(),
        area: form.area,
        category: form.category,
        severity: form.severity,
        isInspection: false,
      },
      {
        onSuccess: (ticket) => {
          if (voiceBlob && ticket?.id) {
            uploadVoice.mutate({ ticketId: ticket.id, audioBlob: voiceBlob }, { onSettled: onClose });
          } else {
            onClose();
          }
        },
        onError: () => setError('Failed to submit. Please try again.'),
      }
    );
  }

  const canSubmit = !!form.area && !!form.category && !!form.title.trim();

  return (
    <div
      className="fixed inset-0 bg-black/60 flex items-end sm:items-center justify-center z-50 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full sm:max-w-md max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-5 border-b sticky top-0 bg-white z-10">
          <h2 className="font-bold text-gray-900 text-lg">📝 Report an Issue</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-5">
          {/* Area selection */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">📍 Where is the issue?<span className="text-red-500 ml-0.5">*</span></label>
            <div className="grid grid-cols-3 gap-2">
              {AREAS.map((a) => (
                <button
                  key={a.value}
                  type="button"
                  onClick={() => setForm({ ...form, area: a.value })}
                  className={`flex flex-col items-center py-3 rounded-xl border-2 transition-colors ${
                    form.area === a.value
                      ? 'border-blue-500 bg-blue-50'
                      : 'border-gray-200 bg-white hover:border-blue-300'
                  }`}
                >
                  <span className="text-2xl">{a.icon}</span>
                  <span className="text-xs font-medium mt-1 text-gray-700">{a.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Category selection */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">🔍 What kind of issue?<span className="text-red-500 ml-0.5">*</span></label>
            <div className="grid grid-cols-3 gap-2">
              {CATEGORIES.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => setForm({ ...form, category: c.value })}
                  className={`flex flex-col items-center py-3 rounded-xl border-2 transition-colors ${
                    form.category === c.value
                      ? 'border-blue-500 bg-blue-50'
                      : 'border-gray-200 bg-white hover:border-blue-300'
                  }`}
                >
                  <span className="text-2xl">{c.icon}</span>
                  <span className="text-xs font-medium mt-1 text-gray-700">{c.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Auto-assignee preview */}
          {form.category && (
            <div className={`flex items-center gap-2 px-3 py-2 rounded-xl text-sm ${
              autoAssignee ? 'bg-blue-50 text-blue-700' : 'bg-gray-50 text-gray-500'
            }`}>
              <span>👤</span>
              <span>
                {autoAssignee
                  ? <>Will be assigned to <strong>{autoAssignee.name}</strong></>
                  : 'Will be assigned by manager'}
              </span>
            </div>
          )}

          {/* Title */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">📝 Describe the issue<span className="text-red-500 ml-0.5">*</span></label>
            <input
              required
              placeholder="e.g. Sink is clogged, lights not working…"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="w-full border rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* Optional notes */}
          <div>
            <label className="block text-sm text-gray-500 mb-1">💬 Extra notes (optional)</label>
            <textarea
              rows={2}
              placeholder="Any extra details…"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full border rounded-xl px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
            />
          </div>

          {/* Voice memo */}
          <div>
            <label className="block text-sm text-gray-500 mb-1">🎙️ Voice note (optional)</label>
            <VoiceRecorder onRecorded={setVoiceBlob} />
          </div>

          {/* Severity */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">⚡ How urgent?</label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setForm({ ...form, severity: 'minor' })}
                className={`py-4 rounded-xl border-2 text-sm font-semibold transition-colors ${
                  form.severity === 'minor'
                    ? 'border-green-500 bg-green-50 text-green-700'
                    : 'border-gray-200 text-gray-600 hover:border-green-300'
                }`}
              >
                🟢 Not urgent
              </button>
              <button
                type="button"
                onClick={() => setForm({ ...form, severity: 'needs_fix_today' })}
                className={`py-4 rounded-xl border-2 text-sm font-semibold transition-colors ${
                  form.severity === 'needs_fix_today'
                    ? 'border-yellow-500 bg-yellow-50 text-yellow-700'
                    : 'border-gray-200 text-gray-600 hover:border-yellow-300'
                }`}
              >
                🟡 Fix today
              </button>
            </div>
          </div>

          {error && <p className="text-red-500 text-sm text-center">{error}</p>}

          <button
            type="submit"
            disabled={!canSubmit || createTicket.isPending}
            className="w-full bg-blue-600 text-white py-4 rounded-xl text-base font-bold hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {createTicket.isPending ? 'Submitting…' : '✅ Submit Report'}
          </button>
        </form>
      </div>
    </div>
  );
}

// ── Ticket card (click to open modal) ─────────────────────────────────────
function TicketCard({ ticket, onOpen }: { ticket: Ticket; onOpen: () => void }) {
  const icon = AREA_ICONS[ticket.area?.toLowerCase()] ?? AREA_ICONS.default;

  const severityStrip: Record<string, string> = {
    minor: 'border-l-4 border-green-400',
    needs_fix_today: 'border-l-4 border-yellow-400',
    immediate_interrupt: 'border-l-4 border-red-500',
  };

  return (
    <div
      className={`bg-white rounded-xl shadow-sm p-4 cursor-pointer hover:shadow-md transition-shadow active:bg-gray-50 ${severityStrip[ticket.severity] ?? ''}`}
      onClick={onOpen}
    >
      <div className="flex items-center gap-3">
        <span className="text-3xl">{icon}</span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <h3 className="font-semibold text-gray-900 truncate">{ticket.title}</h3>
            <SeverityBadge severity={ticket.severity} />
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
          {ticket.photos.length > 0 && (
            <p className="text-xs text-green-600 mt-1">
              📷 {ticket.photos.length} photo{ticket.photos.length !== 1 ? 's' : ''} uploaded
            </p>
          )}
        </div>
        <span className="text-gray-300 text-xl flex-shrink-0">›</span>
      </div>
    </div>
  );
}

// ── Severity sort ──────────────────────────────────────────────────────────
const SEVERITY_RANK: Record<string, number> = {
  immediate_interrupt: 0,
  needs_fix_today: 1,
  minor: 2,
};

function isToday(dateStr: string) {
  const d = new Date(dateStr);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

// ── Main page ──────────────────────────────────────────────────────────────
export function EmployeeDashboard() {
  const { t, i18n } = useTranslation();
  const { user, logout } = useAuth();
  const { data: tickets = [], isLoading } = useTickets({ assignedUserId: user?.id });
  const { data: scoreData } = useScore(user?.id ?? '');
  const [acknowledgedInterrupts, setAcknowledgedInterrupts] = useState<Set<string>>(new Set());
  const [todayOnly, setTodayOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  // Always bind modal to the live ticket from the query so photos refresh automatically
  const selectedTicket = selectedId ? tickets.find((t) => t.id === selectedId) ?? null : null;

  const urgentTicket = tickets.find(
    (t) =>
      t.severity === 'immediate_interrupt' &&
      t.status !== 'closed' &&
      t.status !== 'skipped' &&
      !acknowledgedInterrupts.has(t.id)
  );

  const activeTickets = tickets.filter((t) => t.status !== 'closed' && t.status !== 'skipped');

  const sorted = [...activeTickets].sort((a, b) => {
    const sr = (SEVERITY_RANK[a.severity] ?? 2) - (SEVERITY_RANK[b.severity] ?? 2);
    if (sr !== 0) return sr;
    if (!a.dueAt && !b.dueAt) return 0;
    if (!a.dueAt) return 1;
    if (!b.dueAt) return -1;
    return new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime();
  });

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
        <InterruptAlert
          ticket={urgentTicket}
          onAcknowledge={() => setAcknowledgedInterrupts((prev) => new Set([...prev, urgentTicket.id]))}
        />
      )}

      {selectedTicket && (
        <EmployeeTicketModal ticket={selectedTicket} onClose={() => setSelectedId(null)} />
      )}

      {showCreate && <CreateTicketModal onClose={() => setShowCreate(false)} />}

      <div className="min-h-screen bg-gray-50">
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
          {scoreData?.latest && <ScoreGauge score={scoreData.latest.totalScore} />}

          {activeTickets.length > 0 && (
            <div className="flex items-center justify-between">
              <span className="text-sm text-gray-500">
                {activeTickets.length} task{activeTickets.length !== 1 ? 's' : ''}
              </span>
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
            <div className="text-center py-12">
              <p className="text-gray-400 text-lg mb-6">
                {todayOnly ? 'No tasks due today.' : t('ticket.noTasks')}
              </p>
              <button
                onClick={() => setShowCreate(true)}
                className="inline-flex items-center gap-2 bg-blue-600 text-white px-6 py-3 rounded-xl text-base font-semibold hover:bg-blue-700"
              >
                📝 Report an Issue
              </button>
            </div>
          ) : (
            <div className="space-y-3 pb-24">
              {displayed.map((ticket) => (
                <TicketCard key={ticket.id} ticket={ticket} onOpen={() => setSelectedId(ticket.id)} />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Floating action button — always visible */}
      <button
        onClick={() => setShowCreate(true)}
        className="fixed bottom-6 right-6 z-40 bg-blue-600 text-white w-16 h-16 rounded-full shadow-xl text-3xl flex items-center justify-center hover:bg-blue-700 active:scale-95 transition-transform"
        aria-label="Report an issue"
      >
        +
      </button>
    </>
  );
}
