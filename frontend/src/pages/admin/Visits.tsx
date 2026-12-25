import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BLOCKER_LABELS, HELP_LABELS, NOT_MET_REASONS, checklistFor } from '@shared/checklists';
import { VERIFICATION_HELP } from '@shared/labels';
import type { VisitDetail } from '@shared/types';
import { cachedGet } from '../../api/client';
import { useManagerVisits, useOverview } from '../../api/hooks';
import { useAuth } from '../../lib/auth';
import { addDays, dateShort, istHm12, minsLabel, money, weekStartOf } from '../../lib/format';
import { trustOf } from '@shared/trust';
import { Empty, ErrorBox, Loading, ShopSays, Stamp, TrustBadge } from '../../components/ui';
import { IconX } from '../../components/icons';

export default function Visits() {
  const { today } = useAuth();
  const [days, setDays] = useState(7);
  const [bdm, setBdm] = useState('');
  const [trust, setTrust] = useState('');
  const [disputed, setDisputed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const team = useOverview(weekStartOf(today), today);
  const qs = new URLSearchParams({ from: addDays(today, -(days - 1)), to: today, limit: '100', ...(bdm && { bdm }), ...(trust && { trust }), ...(disputed && { disputed: '1' }) }).toString();
  const q = useManagerVisits(qs);

  return (
    <div className="stack loose">
      <div>
        <h1>Visits and their evidence</h1>
        <p className="muted">Every visit recorded in Beat, with how sure we are the BDM was at that counter. Open one to see the conversation.</p>
      </div>

      <div className="row wrap">
        <select className="select" style={{ width: 'auto' }} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period">
          <option value={1}>Today</option>
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
        </select>
        <select className="select" style={{ width: 'auto' }} value={bdm} onChange={(e) => setBdm(e.target.value)} aria-label="BDM">
          <option value="">All BDMs</option>
          {team.data?.team.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <select className="select" style={{ width: 'auto' }} value={trust} onChange={(e) => setTrust(e.target.value)} aria-label="Evidence">
          <option value="">Any evidence</option>
          <option value="strong">Verified</option>
          <option value="partial">Plausible</option>
          <option value="weak">Unconfirmed</option>
        </select>
        <label className="row gap-sm">
          <input type="checkbox" checked={disputed} onChange={(e) => setDisputed(e.target.checked)} /> Only visits the shop disputes
        </label>
        {q.data && <span className="muted small">{q.data.total} visit{q.data.total === 1 ? '' : 's'}</span>}
      </div>

      {q.isPending && <Loading rows={5} />}
      {q.error && <ErrorBox error={q.error} retry={() => q.refetch()} />}
      {q.data && q.data.visits.length === 0 && (
        <div className="card">
          <Empty title="No visits match">Change the filters, or wait for BDMs to check in.</Empty>
        </div>
      )}

      {q.data && q.data.visits.length > 0 && (
        <div className="card table-wrap" style={{ padding: 0 }}>
          <table className="t">
            <thead>
              <tr>
                <th>When</th>
                <th>BDM</th>
                <th>Shop</th>
                <th>Outcome</th>
                <th>Evidence</th>
                <th>The shop says</th>
                <th className="r">Time at counter</th>
              </tr>
            </thead>
            <tbody>
              {q.data.visits.map((v) => (
                <tr key={v.id} className="click" onClick={() => setOpen(v.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setOpen(v.id)}>
                  <td className="num">
                    {dateShort(v.date)}
                    <br />
                    <span className="muted small">{istHm12(v.checkedInAt)}</span>
                  </td>
                  <td>{v.bdmName}</td>
                  <td>
                    <span className="strong">{v.outletName}</span> {v.isDemo && <span className="badge demo">Demo</span>}
                    <br />
                    <span className="muted small">{v.outletType}</span>
                  </td>
                  <td>
                    {v.status === 'open' ? <span className="badge info">In progress</span> : v.status === 'not_met' ? <span className="badge warn">Not met</span> : <span className="num">{v.stepsDone} of 5 steps</span>}
                  </td>
                  <td>
                    <TrustBadge trust={trustOf(v.verification)} verification={v.verification} />
                  </td>
                  <td>
                    <ShopSays answer={v.shopConfirmation} />
                  </td>
                  <td className="r num">{minsLabel(v.durationMins)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {open && <Drawer id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Drawer({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ['visit', id], queryFn: () => cachedGet<VisitDetail>(`/api/visits/${id}`) });
  const v = q.data;
  return (
    <>
      <div className="scrim" style={{ background: 'rgb(14 23 38 / 35%)' }} onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label="Visit detail">
        <div className="row between" style={{ marginBottom: 12 }}>
          <h2>{v?.outletName ?? 'Visit'}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <IconX />
          </button>
        </div>
        {q.isPending && <Loading />}
        {q.error && <ErrorBox error={q.error} />}
        {v && (
          <div className="stack">
            <p className="muted">
              {v.bdmName} · {dateShort(v.date)} · {istHm12(v.checkedInAt)}
              {v.completedAt ? ` to ${istHm12(v.completedAt)}` : ''} {v.isDemo && <span className="badge demo">Demo</span>}
            </p>

            <section className="card flat stack tight">
              <div className="card-title">Was the BDM at this counter?</div>
              <div className="row wrap">
                <Stamp trust={v.trust} large />
                <ShopSays answer={v.shopConfirmation} />
                {v.slotStatus === 'confirmed' || v.slotStatus === 'done' ? <span className="badge info">Time agreed with the shop</span> : null}
              </div>
              <TrustBadge trust={trustOf(v.verification)} verification={v.verification} />
              <p className="small">{VERIFICATION_HELP[v.verification]}</p>
              {v.shopConfirmation === 'no' && <div className="banner bad">The shop says this visit did not happen, so it is marked as disputed whatever the phone location said.</div>}
              {v.shopConfirmation === 'yes' && <div className="banner good">The shop confirmed the BDM came. That settles the visit even if the phone location could not.</div>}
              <dl className="small muted" style={{ margin: 0 }}>
                {v.distanceM !== null && <div>Distance from the shop’s pin: <span className="strong num">{v.distanceM} m</span></div>}
                {v.accuracyM !== null && <div>Phone location accuracy: <span className="strong num">±{Math.round(v.accuracyM)} m</span></div>}
                <div>Time at counter: <span className="strong">{minsLabel(v.durationMins)}</span></div>
                {v.clockAdjusted && <div className="delta down">The phone’s clock was wrong, so the server time was used.</div>}
                {!v.planned && <div>Not on the BDM’s plan for the day.</div>}
              </dl>
            </section>

            {v.status === 'not_met' && (
              <div className="banner warn">Owner not met: {NOT_MET_REASONS.find((r) => r.id === v.notMetReason)?.label ?? 'no reason given'}.</div>
            )}

            {v.steps && (
              <section className="card flat stack tight">
                <div className="card-title">Did the conversation happen?</div>
                <p className="small muted">{v.stepsDone} of 5 steps covered. Self-reported by the BDM; the evidence above says where they were, not what was said.</p>
                {checklistFor(v.outletType).steps.map((s) => {
                  const st = v.steps![s.key];
                  return (
                    <div key={s.key} className="item" style={{ alignItems: 'flex-start' }}>
                      <span className={`badge ${st.done ? 'good' : ''}`}>{st.done ? 'Covered' : 'Skipped'}</span>
                      <div className="grow">
                        <div className="title">{s.title}</div>
                        <div className="meta">{describe(s.key, v.steps!)}</div>
                      </div>
                    </div>
                  );
                })}
              </section>
            )}

            {v.note && <div className="banner">“{v.note}”</div>}

            {v.commitments.length > 0 && (
              <section className="card flat">
                <div className="card-title">Promised to the shop</div>
                {v.commitments.map((c) => (
                  <div key={c.id} className="item">
                    <div className="grow">
                      <div className="title">{c.text}</div>
                      <div className="meta">Due {dateShort(c.dueDate)} · {c.status}</div>
                    </div>
                  </div>
                ))}
              </section>
            )}
          </div>
        )}
      </aside>
    </>
  );
}

function describe(key: string, s: NonNullable<VisitDetail['steps']>): string {
  switch (key) {
    case 'review':
      return s.review.done ? 'Went through last month with the owner' : 'Not discussed';
    case 'blockers':
      return s.blockers.none ? 'Nothing holding them back' : s.blockers.reasons.length ? s.blockers.reasons.map((r) => BLOCKER_LABELS[r] ?? r).join(', ') : 'Not discussed';
    case 'help':
      return s.help.actions.length ? s.help.actions.map((r) => HELP_LABELS[r] ?? r).join(', ') : s.help.done ? 'Nothing agreed' : 'Not discussed';
    case 'collect':
      return s.collect.status === 'collected' ? `Collected ${money(s.collect.amount ?? 0)}` : s.collect.status === 'promised' ? `Owner promised by ${s.collect.promisedDate ? dateShort(s.collect.promisedDate) : 'a later date'}` : s.collect.status === 'nothing_due' ? 'Nothing due' : 'Not discussed';
    case 'order':
      return s.order.status === 'placed' ? `${s.order.units} unit${s.order.units === 1 ? '' : 's'} ordered` : s.order.status === 'promised' ? `Owner promised by ${s.order.expectedDate ? dateShort(s.order.expectedDate) : 'a later date'}` : s.order.status === 'none' ? 'No order' : 'Not discussed';
    default:
      return '';
  }
}

