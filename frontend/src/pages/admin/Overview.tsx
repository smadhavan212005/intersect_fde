import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useOverview } from '../../api/hooks';
import { api } from '../../api/client';
import { useAuth } from '../../lib/auth';
import { addDays, ago, dateShort, money, moneyShort, pct, weekStartOf } from '../../lib/format';
import { Empty, ErrorBox, Loading, useToast } from '../../components/ui';

type Range = 'week' | 'last' | 'month';

export default function Overview() {
  const { today, demoMode } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [range, setRange] = useState<Range>('week');
  const ws = weekStartOf(today);
  const [from, to] = range === 'week' ? [ws, today] : range === 'last' ? [addDays(ws, -7), addDays(ws, -1)] : [addDays(today, -29), today];
  const q = useOverview(from, to);
  const [busy, setBusy] = useState(false);

  async function sample(load: boolean) {
    setBusy(true);
    try {
      if (load) await api.post('/api/admin/demo');
      else await api.del('/api/admin/demo');
      await qc.invalidateQueries();
      toast(load ? 'Sample week loaded' : 'Sample data removed');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Failed', 'bad');
    } finally {
      setBusy(false);
    }
  }

  const o = q.data;
  const maxBlock = Math.max(1, ...(o?.blockers.map((b) => b.count) ?? [1]));

  return (
    <div className="stack loose">
      <div className="row between wrap">
        <div>
          <h1>{range === 'week' ? 'This week' : range === 'last' ? 'Last week' : 'Last 30 days'}</h1>
          <p className="muted">
            {dateShort(from)} to {dateShort(to)} · what the BDMs recorded in Beat, and how far each visit can be believed
          </p>
        </div>
        <div className="seg range">
          {([['week', 'This week'], ['last', 'Last week'], ['month', '30 days']] as const).map(([v, l]) => (
            <button key={v} className={range === v ? 'on' : ''} onClick={() => setRange(v)}>
              {l}
            </button>
          ))}
        </div>
      </div>

      {o?.hasDemoData && (
        <div className="banner warn row between wrap">
          <span><span className="strong">Sample data is showing.</span> These visits were generated for demonstration. They are marked “Demo” wherever they appear.</span>
          <button className="btn sm" disabled={busy} onClick={() => void sample(false)}>
            Remove sample data
          </button>
        </div>
      )}

      {q.isPending && <Loading rows={4} />}
      {q.error && <ErrorBox error={q.error} retry={() => q.refetch()} />}

      {o && o.totals.visits === 0 && (
        <div className="card">
          <Empty
            title="No visits recorded in Beat for this period yet"
            action={
              <div className="row wrap" style={{ justifyContent: 'center' }}>
                <Link to="/old-log" className="btn primary">
                  See what the old log shows
                </Link>
                {demoMode && (
                  <button className="btn" disabled={busy} onClick={() => void sample(true)}>
                    {busy ? 'Loading…' : 'Load a sample week'}
                  </button>
                )}
              </div>
            }
          >
            Once BDMs check in from their phones, every visit appears here with its evidence. Until then, the old log is all there is, and it can be tested.
          </Empty>
        </div>
      )}

      {o && o.totals.visits > 0 && (
        <>
          <div className="grid kpis">
            <Kpi v={String(o.totals.visits)} l="visits recorded" h={`${o.totals.met} with the owner`} />
            <Kpi v={pct(o.totals.verifiedShare)} l="verified" h={`${pct(o.totals.weakShare)} unconfirmed`} tone={o.totals.verifiedShare >= 0.7 ? 'good' : 'warn'} />
            <Kpi v={String(o.totals.shopConfirmed)} l="confirmed by the shop" h={`${o.totals.awaitingShop} still waiting`} tone="good" />
            <Kpi v={String(o.totals.shopDisputed)} l="disputed by the shop" h={o.totals.shopDisputed ? 'The shop says no one came' : 'None'} tone={o.totals.shopDisputed ? 'bad' : undefined} />
            <Kpi v={String(o.totals.topTierVisits)} l="visits to top accounts" h={`${pct(o.totals.visits ? o.totals.topTierVisits / o.totals.visits : 0)} of all visits`} />
            <Kpi v={moneyShort(o.totals.collected)} l="collected, as reported" />
            <Kpi v={String(o.totals.orderUnits)} l="units ordered, as reported" />
            <Kpi v={String(o.totals.overdueCommitments)} l="promises to shops overdue" h={`${o.totals.openCommitments} open`} tone={o.totals.overdueCommitments ? 'warn' : undefined} />
          </div>

          <section className="card">
            <h2 style={{ marginBottom: 8 }}>By BDM</h2>
            <div className="table-wrap">
              <table className="t">
                <thead>
                  <tr>
                    <th>BDM</th>
                    <th className="r">Planned</th>
                    <th className="r">Visits</th>
                    <th className="r">Verified</th>
                    <th className="r">Unconfirmed</th>
                    <th className="r">Top accounts</th>
                    <th className="r">Collected</th>
                    <th className="r">Units</th>
                    <th>Last active</th>
                  </tr>
                </thead>
                <tbody>
                  {o.team.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <span className="strong">{t.name}</span>
                        <br />
                        <span className="muted small">{t.territory}</span>
                      </td>
                      <td className="r num">{t.week.planned}</td>
                      <td className="r num">{t.week.done}</td>
                      <td className="r num">{t.week.done ? pct(t.week.verified / t.week.done) : '–'}</td>
                      <td className={`r num ${t.week.weak ? 'delta down' : ''}`}>{t.week.weak}</td>
                      <td className="r num">{t.week.topTierVisits}</td>
                      <td className="r num">{money(t.week.collected)}</td>
                      <td className="r num">{t.week.orderUnits}</td>
                      <td className="small muted">{t.lastActive ? ago(t.lastActive.slice(0, 10), today) : 'never'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card">
            <h2 style={{ marginBottom: 4 }}>What is holding shops back</h2>
            <p className="muted small" style={{ marginBottom: 12 }}>As named by owners in conversations this period. Each conversation can name more than one.</p>
            {o.blockers.length === 0 && <p className="muted">No blockers recorded yet.</p>}
            <div className="vs blockers">
              {o.blockers.map((b) => (
                <div key={b.id} style={{ display: 'contents' }}>
                  <span>{b.label}</span>
                  <div className="track">
                    <i className="visits" style={{ width: `${(b.count / maxBlock) * 100}%` }} />
                  </div>
                  <span className="num right strong">{b.count}</span>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function Kpi({ v, l, h, tone }: { v: string; l: string; h?: string; tone?: 'good' | 'warn' | 'bad' }) {
  return (
    <div className={`card kpi ${tone === 'good' ? 'good' : tone === 'bad' ? 'bad' : ''}`}>
      <div className="v num">{v}</div>
      <div className="l">{l}</div>
      {h && <div className={`h ${tone === 'good' ? 'delta up' : tone === 'warn' || tone === 'bad' ? 'delta down' : 'muted'}`}>{h}</div>}
    </div>
  );
}
