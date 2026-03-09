import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import client from '../api/client';

export interface ChecklistItem {
  id: string;
  text: string;
  order: number;
  checked: boolean;
}

export interface Ticket {
  id: string;
  title: string;
  description: string;
  closedAt?: string;
  status: string;
  severity: 'minor' | 'needs_fix_today' | 'immediate_interrupt';
  isInspection: boolean;
  area: string;
  category: string;
  isRepeatIssue: boolean;
  assignedUserId?: string;
  assignedUser?: { id: string; name: string; specialty?: string };
  photos: Array<{ id: string; url: string; photoType: string }>;
  checklistItems: ChecklistItem[];
  recurringTemplate?: { frequency: string } | null;
  createdAt: string;
  dueAt?: string;
  submittedAt?: string;
  voiceMemoUrl?: string;
  editableFields?: string[];
}

export function useTickets(filters?: { status?: string; assignedUserId?: string; area?: string }) {
  return useQuery({
    queryKey: ['tickets', filters],
    queryFn: async () => {
      const res = await client.get('/tickets', { params: filters });
      return res.data.data.tickets as Ticket[];
    },
  });
}

export function useTicket(id: string) {
  return useQuery({
    queryKey: ['ticket', id],
    queryFn: async () => {
      const res = await client.get(`/tickets/${id}`);
      return res.data.data.ticket as Ticket;
    },
    enabled: !!id,
  });
}

export function useTransitionTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status, note }: { id: string; status: string; note?: string }) => {
      const res = await client.patch(`/tickets/${id}/status`, { status, note });
      return res.data.data.ticket;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tickets'] });
    },
  });
}

export function useDeleteTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await client.delete(`/tickets/${id}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tickets'] });
      qc.invalidateQueries({ queryKey: ['templates'] }); // recurring ticket deletion deactivates the template
    },
  });
}

export function useToggleChecklistItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ itemId, checked }: { itemId: string; checked: boolean }) => {
      const res = await client.patch(`/recurring/checklist/${itemId}`, { checked });
      return res.data.data.item;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tickets'] });
    },
  });
}

export function useUploadVoiceMemo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ ticketId, audioBlob }: { ticketId: string; audioBlob: Blob }) => {
      const form = new FormData();
      form.append('audio', audioBlob, 'voice-memo.webm');
      const res = await client.post(`/tickets/${ticketId}/voice`, form);
      return res.data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tickets'] });
    },
  });
}

export interface Employee {
  id: string;
  name: string;
  specialty?: string | null;
}

export function useEmployees() {
  return useQuery({
    queryKey: ['employees'],
    queryFn: async () => {
      const res = await client.get('/auth/employees');
      return res.data.data.employees as Employee[];
    },
    staleTime: 5 * 60 * 1000,
  });
}

export function useEditTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, changes }: { id: string; changes: Record<string, unknown> }) => {
      const res = await client.patch(`/tickets/${id}`, changes);
      return res.data.data.ticket;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tickets'] });
      qc.invalidateQueries({ queryKey: ['ticket'] });
    },
  });
}

export interface FieldChange {
  id: string;
  fieldName: string;
  oldValue: string | null;
  newValue: string | null;
  createdAt: string;
  changedBy: { id: string; name: string; role: string };
}

export function useFieldChanges(ticketId: string) {
  return useQuery({
    queryKey: ['ticket', ticketId, 'changes'],
    queryFn: async () => {
      const res = await client.get(`/tickets/${ticketId}/changes`);
      return res.data.data.changes as FieldChange[];
    },
    enabled: !!ticketId,
  });
}

export function useCreateTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: {
      title: string;
      description: string;
      area: string;
      category: string;
      severity: string;
      isInspection?: boolean;
      assignedUserId?: string;
      dueAt?: string;
      checklistItems?: string[];
    }) => {
      const res = await client.post('/tickets', data);
      return res.data.data.ticket;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tickets'] });
    },
  });
}
