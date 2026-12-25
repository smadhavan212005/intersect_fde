/**
 * Thin fetch wrapper.
 *
 * Reads go through `cachedGet`: network first, and when the network is down the
 * last good answer for this user is served from the phone, so a BDM standing in
 * a basement shop can still see the plan and the shop's numbers. Writes go
 * through the offline queue (see queue.ts).
 */

export class ApiFailure extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
    /** True when no response was received at all. */
    public readonly network = false,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 15_000;
const LAST_USER = 'beat.lastUser';
const CACHE_PREFIX = 'beat.cache.';
const MAX_CACHE_KEYS = 220;

export const UNAUTH_EVENT = 'beat:unauthenticated';

export function setCacheUser(id: string | null): void {
  if (id) localStorage.setItem(LAST_USER, id);
  else localStorage.removeItem(LAST_USER);
}
const cacheUser = () => localStorage.getItem(LAST_USER) ?? 'anon';
const cacheKey = (path: string) => `${CACHE_PREFIX}${cacheUser()}.${path}`;

async function request<T>(method: string, path: string, body?: unknown, contentType = 'application/json'): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': contentType },
      body: body === undefined ? undefined : contentType === 'application/json' ? JSON.stringify(body) : (body as string),
      signal: ctl.signal,
    });
  } catch {
    throw new ApiFailure(0, 'network', 'No signal. Your work is saved on this phone.', undefined, true);
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON body, e.g. a proxy error page */
  }
  if (!res.ok) {
    const err = (json as { error?: { code: string; message: string; details?: Record<string, unknown> } } | null)?.error;
    if (res.status === 401 && !path.startsWith('/api/auth/')) window.dispatchEvent(new Event(UNAUTH_EVENT));
    // A gateway error is the network's fault, not the BDM's: treat it as "try again later".
    const gateway = res.status === 502 || res.status === 503 || res.status === 504;
    throw new ApiFailure(res.status, err?.code ?? (gateway ? 'network' : 'error'), err?.message ?? 'Something went wrong', err?.details, gateway);
  }
  return json as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
  postCsv: <T>(path: string, csv: string) => request<T>('POST', path, csv, 'text/csv'),
};

/** True when the data came from the phone because the network was unavailable. */
let servedFromCache = false;
const cacheListeners = new Set<() => void>();
export const isServingCache = () => servedFromCache;
export const onCacheState = (fn: () => void) => {
  cacheListeners.add(fn);
  return () => cacheListeners.delete(fn);
};
function setServed(v: boolean) {
  if (servedFromCache !== v) {
    servedFromCache = v;
    cacheListeners.forEach((f) => f());
  }
}

export async function cachedGet<T>(path: string): Promise<T> {
  try {
    const data = await request<T>('GET', path);
    setServed(false);
    writeCache(path, data);
    return data;
  } catch (e) {
    if (e instanceof ApiFailure && e.network) {
      const hit = readCache<T>(path);
      if (hit !== null) {
        setServed(true);
        return hit;
      }
    }
    throw e;
  }
}

function readCache<T>(path: string): T | null {
  try {
    const raw = localStorage.getItem(cacheKey(path));
    return raw ? (JSON.parse(raw) as { d: T }).d : null;
  } catch {
    return null;
  }
}

function writeCache(path: string, data: unknown): void {
  const key = cacheKey(path);
  const value = JSON.stringify({ t: Date.now(), d: data });
  try {
    localStorage.setItem(key, value);
  } catch {
    prune(40);
    try {
      localStorage.setItem(key, value);
    } catch {
      /* storage is full or blocked; the app still works online */
    }
  }
  if (Math.random() < 0.05) prune(MAX_CACHE_KEYS);
}

function prune(keep: number): void {
  const mine = `${CACHE_PREFIX}${cacheUser()}.`;
  const entries: { k: string; t: number }[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    if (!k.startsWith(mine)) continue;
    try {
      entries.push({ k, t: (JSON.parse(localStorage.getItem(k)!) as { t: number }).t });
    } catch {
      entries.push({ k, t: 0 });
    }
  }
  entries.sort((a, b) => b.t - a.t).slice(keep).forEach((e) => localStorage.removeItem(e.k));
}

/** Remove everything cached for the current user. Called on sign-out so a shared phone leaks nothing. */
export function clearCache(): void {
  const doomed: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    if (k.startsWith(CACHE_PREFIX) || k.startsWith('beat.visit.') || k.startsWith('beat.draft.')) doomed.push(k);
  }
  doomed.forEach((k) => localStorage.removeItem(k));
}
