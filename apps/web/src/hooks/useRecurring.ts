import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import client from '../api/client';

export interface RecurringTemplate {
  id: string;
  name: string;
  description: string;
  frequency: 'daily' | 'weekly' | 'monthly' | 'custom';
  assignedRoles: string[];
  assignedUserId?: string | null;
  assignedUser?: { id: string; name: string } | null;
  isInspection: boolean;
  severityDefault: 'minor' | 'needs_fix_today' | 'immediate_interrupt';
  area: string;
  category: string;
  isActive: boolean;
  checklistItems: Array<{ id: string; text: string; order: number }>;
  createdAt: string;
  createdBy: { name: string };
}

export function useTemplates() {
  return useQuery({
    queryKey: ['templates'],
    queryFn: async () => {
      const res = await client.get('/recurring/templates');
      return res.data.data.templates as RecurringTemplate[];
    },
  });
}

export function useCreateTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: Omit<RecurringTemplate, 'id' | 'createdAt' | 'createdBy' | 'isActive' | 'assignedUser'> & { checklistItems?: string[] }) => {
      const res = await client.post('/recurring/templates', data);
      return res.data.data.template as RecurringTemplate;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['templates'] });
      qc.invalidateQueries({ queryKey: ['tickets'] }); // first instance is created immediately
    },
  });
}

export function useUpdateTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...data }: Partial<RecurringTemplate> & { id: string }) => {
      const res = await client.patch(`/recurring/templates/${id}`, data);
      return res.data.data.template as RecurringTemplate;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['templates'] }),
  });
}

export function useDeleteTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await client.delete(`/recurring/templates/${id}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['templates'] }),
  });
}

export function useGenerateInstances() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await client.post('/recurring/instances/generate');
      return res.data.data.generated as number;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tickets'] }),
  });
}
