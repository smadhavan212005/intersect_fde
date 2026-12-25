import { useQueryClient } from '@tanstack/react-query';
import type { OutletRow, WeekResponse } from '@shared/types';
import { api } from '../api/client';
import { sendOrQueue } from '../api/queue';
import { useToast } from '../components/ui';

/**
 * Saves a day's plan. The screen updates at once; the server (or the offline
 * queue) catches up. Plans are whole-list replacements, so a late retry can
 * only ever restore the BDM's latest intent.
 */
export function usePlanner() {
  const qc = useQueryClient();
  const toast = useToast();
  return async function savePlan(date: string, outlets: OutletRow[]): Promise<boolean> {
    qc.setQueriesData<WeekResponse>({ queryKey: ['week'] }, (old) => {
      if (!old || !old.days.some((d) => d.date === date)) return old;
      return {
        ...old,
        days: old.days.map((d) =>
          d.date !== date
            ? d
            : {
                ...d,
                stops: [
                  ...outlets.map((o) => d.stops.find((s) => s.outlet.id === o.id) ?? { outlet: o, state: 'planned' as const, visitId: null, walkIn: false, slot: null }),
                  ...d.stops.filter((s) => s.walkIn),
                ],
              },
        ),
      };
    });
    try {
      const r = await sendOrQueue({ method: 'PUT', path: `/api/plan/${date}`, body: { outletIds: outlets.map((o) => o.id) }, label: 'Your plan' });
      if (r.queued) toast('Saved on this phone. It will send when you have signal.');
      else {
        void qc.invalidateQueries({ queryKey: ['week'] });
        void qc.invalidateQueries({ queryKey: ['suggestions'] });
      }
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save the plan', 'bad');
      void qc.invalidateQueries({ queryKey: ['week'] });
      return false;
    }
  };
}

/** Let the server order today's stops by nearest next shop. Needs a connection. */
export async function tidyRoute(date: string): Promise<string[]> {
  return (await api.post<{ outletIds: string[] }>(`/api/plan/${date}/tidy`)).outletIds;
}
