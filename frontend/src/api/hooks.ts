import { useQuery, type UseQueryOptions } from '@tanstack/react-query';
import { cachedGet } from './client';
import type {
  AuditResponse,
  CommitmentRow,
  MeResponse,
  NeglectedOutlet,
  OutletDetail,
  OutletRow,
  OverviewResponse,
  Suggestion,
  VisitSummary,
  WeekResponse,
} from '@shared/types';

const get =
  <T,>(path: string) =>
  () =>
    cachedGet<T>(path);

type Opts<T> = Partial<Omit<UseQueryOptions<T>, 'queryKey' | 'queryFn'>>;

export const useMe = (o: Opts<MeResponse> = {}) => useQuery({ queryKey: ['me'], queryFn: get<MeResponse>('/api/me'), retry: false, staleTime: 60_000, ...o });

export const useWeek = (date: string) => useQuery({ queryKey: ['week', date], queryFn: get<WeekResponse>(`/api/week?date=${date}`) });

export const useSuggestions = (date: string, limit = 12, enabled = true) =>
  useQuery({ queryKey: ['suggestions', date, limit], queryFn: get<Suggestion[]>(`/api/suggestions?date=${date}&limit=${limit}`), enabled });

export const useOutlets = () => useQuery({ queryKey: ['outlets'], queryFn: get<OutletRow[]>('/api/outlets'), staleTime: 60_000 });

export const outletQuery = (id: string) => ({ queryKey: ['outlet', id], queryFn: get<OutletDetail>(`/api/outlets/${id}`) });
export const useOutlet = (id: string) => useQuery(outletQuery(id));

export const useFollowUps = () => useQuery({ queryKey: ['followups'], queryFn: get<CommitmentRow[]>('/api/follow-ups') });

/* manager */
export const useOverview = (from: string, to: string) => useQuery({ queryKey: ['overview', from, to], queryFn: get<OverviewResponse>(`/api/admin/overview?from=${from}&to=${to}`) });
export const useNeglected = () => useQuery({ queryKey: ['neglected'], queryFn: get<NeglectedOutlet[]>('/api/admin/neglected') });
export const useAudit = () => useQuery({ queryKey: ['audit'], queryFn: get<AuditResponse>('/api/admin/audit'), staleTime: 5 * 60_000 });
export const useManagerVisits = (qs: string) =>
  useQuery({ queryKey: ['mvisits', qs], queryFn: get<{ total: number; visits: VisitSummary[] }>(`/api/admin/visits?${qs}`) });
