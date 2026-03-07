export function extractApiError(err: unknown): { code: number; message: string } {
  const resp = (err as { response?: { data?: { error?: { code?: number; message?: string } } } })?.response?.data?.error;
  if (resp && typeof resp.message === 'string') {
    return { code: resp.code ?? 0, message: resp.message };
  }
  if (err instanceof Error) {
    return { code: 0, message: err.message };
  }
  return { code: 0, message: 'An unexpected error occurred' };
}
