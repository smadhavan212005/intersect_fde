/**
 * Offline write queue.
 *
 * A BDM at a counter with no signal must never lose a visit or be blocked by a
 * spinner. Check-ins and completions are saved on the phone and sent, in
 * order, as soon as there is a connection. The server treats each one as
 * idempotent (the visit id is made on the phone), so a retry after a dropped
 * response can never create a duplicate.
 */
import { useSyncExternalStore } from 'react';
import { api, ApiFailure } from './client';

export interface QueuedOp {
  id: string;
  method: 'POST' | 'PATCH' | 'PUT';
  path: string;
  body?: unknown;
  /** What this was, in words the BDM would use. */
  label: string;
  queuedAt: string;
}

export interface FailedOp extends QueuedOp {
  reason: string;
}

const QUEUE_KEY = 'beat.queue.v1';
const FAILED_KEY = 'beat.failed.v1';

const read = <T,>(key: string): T[] => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '[]') as T[];
  } catch {
    return [];
  }
};
const write = (key: string, v: unknown[]) => {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* nothing more we can do */
  }
  snapshot = { pending: read<QueuedOp>(QUEUE_KEY), failed: read<FailedOp>(FAILED_KEY) };
  listeners.forEach((l) => l());
};

let snapshot = { pending: read<QueuedOp>(QUEUE_KEY), failed: read<FailedOp>(FAILED_KEY) };
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export const usePending = () => useSyncExternalStore(subscribe, () => snapshot).pending;
export const useFailed = () => useSyncExternalStore(subscribe, () => snapshot).failed;

export function dismissFailed(id: string): void {
  write(FAILED_KEY, read<FailedOp>(FAILED_KEY).filter((f) => f.id !== id));
}

const isRetryable = (e: unknown) => e instanceof ApiFailure && (e.network || e.status === 408 || e.status === 429 || e.status >= 500);

const exec = (op: Pick<QueuedOp, 'method' | 'path' | 'body'>) =>
  op.method === 'POST' ? api.post(op.path, op.body) : op.method === 'PUT' ? api.put(op.path, op.body) : api.patch(op.path, op.body);

let flushing = false;
let onFlushed: (() => void) | null = null;
export const setOnFlushed = (fn: () => void) => (onFlushed = fn);

export async function flush(): Promise<void> {
  if (flushing) return;
  flushing = true;
  let sent = 0;
  try {
    for (;;) {
      const [op] = read<QueuedOp>(QUEUE_KEY);
      if (!op) break;
      try {
        await exec(op);
        sent++;
      } catch (e) {
        if (isRetryable(e)) break; // try again later, keep order
        write(FAILED_KEY, [...read<FailedOp>(FAILED_KEY), { ...op, reason: e instanceof Error ? e.message : 'Rejected by the server' }]);
      }
      write(QUEUE_KEY, read<QueuedOp>(QUEUE_KEY).slice(1));
    }
  } finally {
    flushing = false;
  }
  if (sent) onFlushed?.();
}

export interface SendResult<T> {
  queued: boolean;
  data?: T;
}

/**
 * Send now if possible; save for later if the network is the problem.
 * A real rejection (400, 403, 409...) is thrown so the screen can say what is wrong.
 * If earlier writes are still waiting, this one joins the queue so order is kept.
 */
export async function sendOrQueue<T>(op: Omit<QueuedOp, 'id' | 'queuedAt'>): Promise<SendResult<T>> {
  const queue = (): SendResult<T> => {
    write(QUEUE_KEY, [...read<QueuedOp>(QUEUE_KEY), { ...op, id: crypto.randomUUID(), queuedAt: new Date().toISOString() }]);
    setTimeout(() => void flush(), 4000);
    return { queued: true };
  };
  if (read<QueuedOp>(QUEUE_KEY).length) {
    void flush();
    return queue();
  }
  try {
    return { queued: false, data: (await exec(op)) as T };
  } catch (e) {
    if (isRetryable(e)) return queue();
    throw e;
  }
}

export function startSyncLoop(): () => void {
  const go = () => void flush();
  window.addEventListener('online', go);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && go());
  const t = setInterval(go, 25_000);
  go();
  return () => {
    window.removeEventListener('online', go);
    clearInterval(t);
  };
}
