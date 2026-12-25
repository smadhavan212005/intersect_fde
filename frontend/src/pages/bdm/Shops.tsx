import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useOutlets } from '../../api/hooks';
import { useAuth } from '../../lib/auth';
import { needsAttention, reasonLine } from '../../lib/outletText';
import { daysBetween } from '../../lib/format';
import { Empty, ErrorBox, Loading, StatusBadge, TierBadge } from '../../components/ui';
import { IconRight } from '../../components/icons';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'attention', label: 'Needs attention' },
  { id: 'top', label: 'Top accounts' },
  { id: 'followups', label: 'Promises open' },
  { id: 'stale', label: 'Not seen in 30 days' },
] as const;

export default function Shops() {
  const { today, user } = useAuth();
  const outlets = useOutlets();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('all');

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (outlets.data ?? [])
      .filter((o) => {
        if (needle && !o.name.toLowerCase().includes(needle) && !(o.ownerName ?? '').toLowerCase().includes(needle)) return false;
        if (filter === 'attention') return needsAttention(o);
        if (filter === 'top') return o.tier === 'A';
        if (filter === 'followups') return o.openFollowUps > 0;
        if (filter === 'stale') return !o.lastSeen || daysBetween(o.lastSeen, today) > 30;
        return true;
      })
      .sort((a, b) => b.openFollowUps - a.openFollowUps || b.monthlyValue - a.monthlyValue || a.name.localeCompare(b.name));
  }, [outlets.data, q, filter, today]);

  return (
    <>
      <header className="page-head">
        <h1>My shops</h1>
        <p className="sub">
          {user!.territory} · {outlets.data?.length ?? '…'} shops
        </p>
      </header>
      <div className="screen stack">
        <input className="input" type="search" placeholder="Search shop or owner" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search shops" />
        <div className="chips" role="group" aria-label="Filter">
          {FILTERS.map((f) => (
            <button key={f.id} className={`chip sm ${filter === f.id ? 'on' : ''}`} onClick={() => setFilter(f.id)} aria-pressed={filter === f.id}>
              {f.label}
            </button>
          ))}
        </div>

        {outlets.isPending && <Loading rows={5} />}
        {outlets.error && !outlets.data && <ErrorBox error={outlets.error} retry={() => outlets.refetch()} />}
        {outlets.data && list.length === 0 && (
          <div className="card">
            <Empty title="No shops match">Try a different filter or search.</Empty>
          </div>
        )}
        {list.length > 0 && (
          <div className="shopgrid rise">
            {list.map((o) => (
              <Link key={o.id} to={`/shops/${o.id}`} className="card tap shopcard">
                <div className="row top">
                  <div className="grow">
                    <div className="row gap-sm wrap">
                      <span className="title strong">{o.name}</span>
                      <TierBadge tier={o.tier} />
                      <StatusBadge outlet={o} />
                      {o.openFollowUps > 0 && <span className="badge warn">{o.openFollowUps} promise{o.openFollowUps === 1 ? '' : 's'}</span>}
                    </div>
                    <div className="meta small muted" style={{ marginTop: 4 }}>{o.type} · {reasonLine(o, today)}</div>
                  </div>
                  <IconRight width={18} height={18} color="#9a8f7a" />
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
