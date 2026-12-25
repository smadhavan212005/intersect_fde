import { useEffect } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useFailed, usePending, setOnFlushed, startSyncLoop } from '../../api/queue';
import { isServingCache, onCacheState } from '../../api/client';
import { useFollowUps } from '../../api/hooks';
import { IconMe, IconPlan, IconShops, IconToday, IconOffline, IconSync } from '../../components/icons';
import { useOnline } from '../../components/ui';
import { Logo } from '../../components/icons';
import { useAuth } from '../../lib/auth';
import { useSyncExternalStore } from 'react';

export default function BdmShell() {
  const qc = useQueryClient();
  const loc = useLocation();
  const follow = useFollowUps();
  const { user, signOut } = useAuth();
  const overdue = (follow.data ?? []).filter((f) => f.overdue).length;
  const inVisit = loc.pathname === '/visit';

  useEffect(() => {
    setOnFlushed(() => void qc.invalidateQueries());
    return startSyncLoop();
  }, [qc]);

  return (
    <div className="phone">
      <div className="stripe" />
      <SyncBar />
      <Outlet />
      {!inVisit && (
        <nav className="tabbar" aria-label="Main">
          <div className="side-brand">
            <div className="brand">
              <Logo size={32} /> Beat
            </div>
          </div>
          <div className="inner">
            <Tab to="/" end icon={<IconToday />} label="Today" />
            <Tab to="/plan" icon={<IconPlan />} label="Plan" />
            <Tab to="/shops" icon={<IconShops />} label="Shops" />
            <Tab to="/me" icon={<IconMe />} label="Me" badge={overdue} />
          </div>
          <div className="side-user">
            <div className="strong trunc">{user!.name}</div>
            <div className="small muted">{user!.territory}</div>
            <button className="btn sm block" style={{ marginTop: 10 }} onClick={() => void signOut()}>
              Sign out
            </button>
          </div>
        </nav>
      )}
    </div>
  );
}

function Tab({ to, icon, label, end, badge }: { to: string; icon: React.ReactNode; label: string; end?: boolean; badge?: number }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `tab ${isActive ? 'active' : ''}`}>
      <span className="ico">{icon}</span>
      {label}
      {!!badge && <span className="dot">{badge}</span>}
    </NavLink>
  );
}

function SyncBar() {
  const online = useOnline();
  const pending = usePending();
  const failed = useFailed();
  const stale = useSyncExternalStore(onCacheState, isServingCache);
  if (pending.length)
    return (
      <div className="syncbar" role="status">
        <IconSync width={16} height={16} />
        {pending.length} {pending.length === 1 ? 'change' : 'changes'} saved on this phone, waiting for signal
      </div>
    );
  if (!online || stale)
    return (
      <div className="syncbar offline" role="status">
        <IconOffline width={16} height={16} />
        No signal. Showing what was saved on this phone.
      </div>
    );
  if (failed.length)
    return (
      <NavLink to="/me" className="syncbar" role="status">
        {failed.length} {failed.length === 1 ? 'change was' : 'changes were'} not accepted. Tap to see.
      </NavLink>
    );
  return null;
}
