import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useOutlet } from '../../api/hooks';
import { sendOrQueue } from '../../api/queue';
import { useAuth } from '../../lib/auth';
import { useActiveVisit } from '../../lib/visitStore';
import { ago, creditLabel, dateShort, mapsLink, whatsappLink } from '../../lib/format';
import { Performance } from '../../components/Performance';
import { ErrorBox, Loading, ShopSays, SlotBadge, Stamp, StatusBadge, TierBadge, useToast } from '../../components/ui';
import { IconAlert, IconChat, IconLeft, IconNav, IconPhone } from '../../components/icons';
import { STATE_LABEL } from '@shared/labels';
import CheckInSheet from './CheckInSheet';
import BookSheet from './BookSheet';
import { slotPartHours, slotPartLabel } from '@shared/slots';
import type { Verification } from '@shared/types';
import { evidenceOf } from '@shared/trust';

export default function OutletPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const { user, today } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useOutlet(id);
  const active = useActiveVisit(user!.id);
  const [checking, setChecking] = useState(false);
  const [booking, setBooking] = useState(false);

  if (q.isPending) return <div className="screen"><Loading rows={4} /></div>;
  if (q.error || !q.data) return <div className="screen"><ErrorBox error={q.error ?? new Error('Shop not found')} retry={() => q.refetch()} /></div>;
  const o = q.data;
  const mine = active?.outletId === o.id;
  const elsewhere = active && !mine;

  async function cancelSlot(slotId: string) {
    try {
      const r = await sendOrQueue({ method: 'POST', path: `/api/slots/${slotId}/cancel`, body: {}, label: 'Cancel visit request' });
      if (r.queued) toast('Saved on this phone');
      void qc.invalidateQueries({ queryKey: ['outlet', id] });
      void qc.invalidateQueries({ queryKey: ['week'] });
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not cancel', 'bad');
    }
  }

  async function closePromise(cid: number, status: 'done' | 'dropped') {
    try {
      const r = await sendOrQueue({ method: 'PATCH', path: `/api/follow-ups/${cid}`, body: { status }, label: 'Follow-up' });
      if (r.queued) toast('Saved on this phone');
      void qc.invalidateQueries({ queryKey: ['outlet', id] });
      void qc.invalidateQueries({ queryKey: ['followups'] });
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not update', 'bad');
    }
  }

  return (
    <>
      <div className="screen stack outlet" style={{ paddingBottom: 150 }}>
        <div className="row">
          <button className="icon-btn" onClick={() => (window.history.length > 1 ? nav(-1) : nav('/shops'))} aria-label="Back">
            <IconLeft />
          </button>
          <div className="grow" />
        </div>

        <div className="stack tight">
          <h1>{o.name}</h1>
          <div className="row gap-sm wrap">
            <TierBadge tier={o.tier} long />
            <span className="badge">{o.type}</span>
            <StatusBadge outlet={o} />
            <span className="badge">{STATE_LABEL[o.state]}</span>
          </div>
          <p className="muted">
            {o.ownerName ?? 'Owner not recorded'} · {o.town} · {creditLabel(o.creditDays)}
          </p>
        </div>

        <div className="row">
          {o.phone ? (
            <a className="btn grow" href={`tel:${o.phone}`}>
              <IconPhone /> Call
            </a>
          ) : (
            <span className="btn grow" aria-disabled style={{ opacity: 0.5 }}>
              No phone
            </span>
          )}
          {o.phone && (
            <a className="btn grow" href={whatsappLink(o.phone)} target="_blank" rel="noreferrer">
              <IconChat /> WhatsApp
            </a>
          )}
          {o.lat != null && o.lon != null && (
            <a className="btn grow" href={mapsLink(o.lat, o.lon)} target="_blank" rel="noreferrer">
              <IconNav /> Directions
            </a>
          )}
        </div>

        <div className="split">
          <div className="col">
        <section className="card stack tight">
          <div className="card-title" style={{ marginBottom: 4 }}>Visit time</div>
          {o.slot ? (
            <>
              <div className="row between wrap">
                <div>
                  <div className="strong">
                    {dateShort(o.slot.date)} · {slotPartLabel(o.slot.part)}
                  </div>
                  <div className="small muted">{slotPartHours(o.slot.part)}</div>
                </div>
                <SlotBadge slot={o.slot} />
              </div>
              {o.slot.status === 'declined' && <p className="small">The shop can’t do that time. Ask for another.</p>}
              <div className="row">
                <button className="btn sm" onClick={() => setBooking(true)}>
                  {o.slot.status === 'declined' ? 'Ask for another time' : 'Change the time'}
                </button>
                <button className="btn sm ghost" onClick={() => void cancelSlot(o.slot!.id)}>
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="small muted">Ask the shop for a time. They answer yes or no on their phone, so you know they will be there.</p>
              <button className="btn block" onClick={() => setBooking(true)}>
                Book a visit time
              </button>
            </>
          )}
        </section>

        {o.status === 'Hold' && (
          <div className="banner bad">
            <span className="strong">On hold.</span> New orders are probably blocked. This is a visit for sorting out what is stopping them, or for collection.
          </div>
        )}
        {o.twins.length > 0 && (
          <div className="banner row top">
            <IconAlert width={20} height={20} style={{ flex: 'none', marginTop: 2 }} />
            <span>
              <span className="strong">Possibly the same shop twice.</span> {o.twins.map((t) => t.name).join(', ')} {o.twins.length === 1 ? 'is' : 'are'} recorded at this exact spot under the same owner. Visit as normal. Your manager has been shown the pair so they can merge it.
            </span>
          </div>
        )}
        {o.crowded && (
          <div className="banner warn row top">
            <IconAlert width={20} height={20} style={{ flex: 'none', marginTop: 2 }} />
            <span>
              <span className="strong">Shares a wall.</span> {o.neighbours.map((n) => n.name).join(', ')} {o.neighbours.length === 1 ? 'is' : 'are'} next door. At check-in you will scan or enter the counter code, so the right shop gets the visit.
            </span>
          </div>
        )}

        {o.commitments.length > 0 && (
          <section className="card">
            <div className="card-title">Promised to this shop</div>
            <div className="divide">
              {o.commitments.map((c) => (
                <div key={c.id} className="item">
                  <div className="grow">
                    <div className="title">{c.text}</div>
                    <div className={`meta ${c.overdue ? 'delta down' : ''}`}>{c.overdue ? 'Overdue · ' : 'Due '}{dateShort(c.dueDate)}</div>
                  </div>
                  <button className="btn sm" onClick={() => void closePromise(c.id, 'done')}>
                    Done
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

          </div>
          <div className="col">
        <section className="card">
          <div className="card-title">How the shop did</div>
          <Performance months={o.months} />
          <p className="tiny muted" style={{ marginTop: 8 }}>
            Units bought from us, not retail sales.
          </p>
        </section>

        <section className="card">
          <div className="card-title">Last conversations</div>
          {o.recent.length === 0 && <p className="muted">Nothing recorded yet.</p>}
          <div className="divide">
            {o.recent.map((r, i) => (
              <div key={i} className="item" style={{ alignItems: 'flex-start' }}>
                <div className="grow">
                  <div className="row between">
                    <span className="title">{r.headline}</span>
                    <span className="meta">{dateShort(r.date)} · {ago(r.date, today)}</span>
                  </div>
                  {r.detail && <div className="meta">“{r.detail}”</div>}
                  {r.verification && (
                    <div className="row gap-sm" style={{ marginTop: 6 }}>
                      <Stamp trust={evidenceOf(r.verification as Verification, r.shopConfirmation ?? null)} />
                      <ShopSays answer={r.shopConfirmation ?? null} />
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
          <p className="tiny muted" style={{ marginTop: 6 }}>Entries marked “old log” come from the previous visit log and were not verified.</p>
        </section>
          </div>
        </div>
      </div>

      <div className="footbar lift">
        <div className="inner">
          {mine ? (
            <Link to="/visit" className="btn primary lg block">
              Continue visit
            </Link>
          ) : elsewhere ? (
            <Link to="/visit" className="btn lg block">
              Finish your visit at {active!.outletName} first
            </Link>
          ) : (
            <button className="btn primary lg block" onClick={() => setChecking(true)}>
              Check in
            </button>
          )}
        </div>
      </div>

      {checking && <CheckInSheet outlet={o} onClose={() => setChecking(false)} />}
      {booking && <BookSheet outlet={o} onClose={() => setBooking(false)} />}
    </>
  );
}
