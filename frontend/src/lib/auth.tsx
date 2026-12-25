import { createContext, useCallback, useContext, useEffect, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { SessionUser } from '@shared/types';
import { api, ApiFailure, clearCache, setCacheUser, UNAUTH_EVENT } from '../api/client';
import { useMe } from '../api/hooks';
import { Loading } from '../components/ui';
import { istDate } from './format';

interface AuthState {
  user: SessionUser | null;
  demoMode: boolean;
  today: string;
  billingMonth: string | null;
  signOut: () => Promise<void>;
  refresh: () => void;
}

const Ctx = createContext<AuthState | null>(null);
export const useAuth = () => useContext(Ctx)!;

export function AuthProvider({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  const qc = useQueryClient();
  const me = useMe();

  useEffect(() => {
    if (me.data?.user) setCacheUser(me.data.user.id);
  }, [me.data?.user]);

  useEffect(() => {
    const out = () => qc.setQueryData(['me'], undefined) && qc.invalidateQueries({ queryKey: ['me'] });
    window.addEventListener(UNAUTH_EVENT, out);
    return () => window.removeEventListener(UNAUTH_EVENT, out);
  }, [qc]);

  const signOut = useCallback(async () => {
    try {
      await api.post('/api/auth/logout');
    } catch {
      /* signing out offline still clears this phone */
    }
    clearCache();
    setCacheUser(null);
    qc.clear();
    window.location.assign('/');
  }, [qc]);

  if (me.isPending) return <div className="screen"><Loading rows={2} /></div>;

  const signedOut = me.error instanceof ApiFailure && me.error.status === 401;
  if (!me.data || signedOut) return <>{fallback}</>;

  return (
    <Ctx.Provider
      value={{
        user: me.data.user,
        demoMode: me.data.demoMode,
        today: istDate(),
        billingMonth: me.data.billingMonth,
        signOut,
        refresh: () => void qc.invalidateQueries({ queryKey: ['me'] }),
      }}
    >
      {children}
    </Ctx.Provider>
  );
}
