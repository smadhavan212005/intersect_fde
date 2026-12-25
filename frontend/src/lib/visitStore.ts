/**
 * The visit in progress lives on the phone first. Every tap is saved as it
 * happens, so a dropped signal, a dead battery or a swiped-away tab loses nothing.
 */
import { useSyncExternalStore } from 'react';
import type { NotMetReason, Verification, VisitSteps } from '@shared/types';
import { addDays } from './format';

export type Mark = 'open' | 'done' | 'skipped';

export interface Draft {
  review: { mark: Mark };
  blockers: { mark: Mark; reasons: string[]; none: boolean };
  help: { mark: Mark; actions: string[]; dueInDays: number };
  collect: { mark: Mark; status?: 'collected' | 'nothing_due' | 'promised'; amount: string; promisedInDays: number };
  order: { mark: Mark; status?: 'placed' | 'promised' | 'none'; units: number; expectedInDays: number };
  note: string;
}

export interface ActiveVisit {
  id: string;
  userId: string;
  outletId: string;
  outletName: string;
  outletType: string;
  /** India date the visit started. */
  date: string;
  checkedInAt: string;
  verification: Verification | null;
  needsCode: boolean;
  /** The check-in is still waiting to be sent. */
  queued: boolean;
  draft: Draft;
}

export const emptyDraft = (): Draft => ({
  review: { mark: 'open' },
  blockers: { mark: 'open', reasons: [], none: false },
  help: { mark: 'open', actions: [], dueInDays: 7 },
  collect: { mark: 'open', amount: '', promisedInDays: 5 },
  order: { mark: 'open', units: 1, expectedInDays: 7 },
  note: '',
});

const KEY = 'beat.visit.v1';

export function loadActive(userId: string): ActiveVisit | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as ActiveVisit | null;
    return v && v.userId === userId ? v : null;
  } catch {
    return null;
  }
}

const listeners = new Set<() => void>();
export const onActiveChange = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function saveActive(v: ActiveVisit): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    /* storage unavailable: the server copy still exists */
  }
  listeners.forEach((f) => f());
}

export function clearActive(): void {
  localStorage.removeItem(KEY);
  listeners.forEach((f) => f());
}

export const stepsCovered = (d: Draft) => [d.review, d.blockers, d.help, d.collect, d.order].filter((s) => s.mark === 'done').length;

/** What gets sent to the server. Anything not marked done is recorded as not discussed. */
export function toSteps(d: Draft, date: string): VisitSteps {
  const done = (m: Mark) => m === 'done';
  const amount = Math.max(0, Math.round(Number(d.collect.amount.replace(/[^\d.]/g, '')) || 0));
  return {
    review: { done: done(d.review.mark) },
    blockers: { done: done(d.blockers.mark), reasons: d.blockers.reasons, none: d.blockers.none || undefined },
    help: { done: done(d.help.mark), actions: d.help.actions, dueDate: d.help.actions.length ? addDays(date, d.help.dueInDays) : undefined },
    collect: done(d.collect.mark)
      ? {
          done: true,
          status: d.collect.status,
          amount: d.collect.status === 'collected' ? amount : undefined,
          promisedDate: d.collect.status === 'promised' ? addDays(date, d.collect.promisedInDays) : undefined,
        }
      : { done: false },
    order: done(d.order.mark)
      ? {
          done: true,
          status: d.order.status,
          units: d.order.status === 'placed' ? d.order.units : undefined,
          expectedDate: d.order.status === 'promised' ? addDays(date, d.order.expectedInDays) : undefined,
        }
      : { done: false },
  };
}

export const NOT_MET_TEXT: Record<NotMetReason, string> = {
  closed: 'Shop was closed',
  owner_away: 'Owner not there',
  declined: 'Owner had no time',
  other: 'Something else',
};

let cached: { key: string | null; value: ActiveVisit | null } = { key: null, value: null };
/** The visit in progress on this phone, kept in step with storage. */
export function useActiveVisit(userId: string): ActiveVisit | null {
  return useSyncExternalStore(onActiveChange, () => {
    const raw = localStorage.getItem(KEY);
    if (raw !== cached.key) cached = { key: raw, value: loadActive(userId) };
    return cached.value;
  });
}
