import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { OutletRow, SlotInfo, Suggestion } from '@shared/types';
import { useWeek, outletQuery, useFollowUps } from '../../api/hooks';
import { api } from '../../api/client';
import { useAuth } from '../../lib/auth';
import { useActiveVisit } from '../../lib/visitStore';
import { usePlanner } from '../../lib/planner';
import { reasonLine } from '../../lib/outletText';
import { dateLong, dayNum, greeting, istHm12, monthName, moneyShort } from '../../lib/format';
import { Empty, ErrorBox, Loading, SlotBadge, StatusBadge, TierBadge, useToast } from '../../components/ui';
import { IconCheck, IconChat, IconClock, IconPhone, IconRight, IconX } from '../../components/icons';

export default function Today() {
  const { user, today } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const week = useWeek(today);
  const follow = useFollowUps();
  const active = useActiveVisit(user!.id);
  const savePlan = usePlanner();
  const [suggesting, setSuggesting] = useState(false);

  const day = week.data?.days.find((d) => d.date === today);
  const stops = day?.stops ?? [];
  const done = stops.filter((s) => s.state === 'met' || s.state === 'not_met').length;
  const nextId = stops.find((s) => s.state === 'planned')?.outlet.id;

  // Warm the cache for today's shops so they open with no signal at the counter.
  useEffect(() => {
    stops.forEach((s) => void qc.prefetchQuery(outletQuery(s.outlet.id)));
  }, [stops.map((s) => s.outlet.id).join(','), qc]); // eslint-disable-line react-hooks/exhaustive-deps

  async function suggestMyDay() {
    setSuggesting(true);
    try {
      const s = await api.get<Suggestion[]>(`/api/suggestions?date=${today}&limit=8`);
      if (!s.length) return toast('No suggestions right now. Use Plan to add shops.');
      await savePlan(today, s.map((x) => x.outlet));
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not get suggestions. Try Plan.', 'bad');
    } finally {
      setSuggesting(false);
    }
  }

  const dueToday = (follow.data ?? []).filter((f) => f.dueDate <= today);

  return (
    <>
      <header className="page-head">
        <div className="row">
          <div className="datetile" aria-hidden>
            <div className="m">{monthName(today.slice(0, 7))}</div>
            <div className="d">{dayNum(today)}</div>
          </div>
          <div>
            <span className="kicker">
              <span lang="ta">வணக்கம்</span> · {dateLong(today, today)} · {user!.territory}
            </span>
            <h1 style={{ marginTop: 6 }}>
              {greeting()}, {user!.name.split(' ')[0]}
            </h1>
          </div>
        </div>
      </header>

      <div className="screen stack">
        {active && (
          <Link to="/visit" className="card tap" style={{ background: 'var(--turmeric-soft)', borderColor: 'var(--ink)', borderWidth: 2, boxShadow: '0 4px 0 var(--ink)' }}>
            <div className="row">
              <IconClock width={28} height={28} />
              <div className="grow">
                <div className="strong">Visit in progress</div>
                <div className="small muted">
                  {active.outletName} · started {istHm12(active.checkedInAt)}
                </div>
              </div>
              <span className="btn primary sm">Continue</span>
            </div>
          </Link>
        )}

        <div className="split">
          <div className="col">
        {week.isPending && <Loading />}
        {week.error && !week.data && <ErrorBox error={week.error} retry={() => week.refetch()} />}

        {week.data && stops.length === 0 && (
          <div className="card">
            <Empty
              title="Today’s beat is empty"
              action={
                <div className="stack tight" style={{ alignItems: 'center' }}>
                  <button className="btn primary lg" onClick={() => void suggestMyDay()} disabled={suggesting}>
                    {suggesting ? 'Choosing…' : 'Suggest my day'}
                  </button>
                  <Link to="/plan" className="btn ghost">
                    Choose shops myself
                  </Link>
                </div>
              }
            >
              One tap picks eight shops where a visit is worth the most, and tells you why.
            </Empty>
          </div>
        )}

        {stops.length > 0 && (
          <section className="stack">
            <div className="row between">
              <h2>
                Today’s beat <span className="muted num">{done} of {stops.length}</span>
              </h2>
              <Link to="/plan" className="small strong" style={{ textDecoration: 'underline', textDecorationColor: 'var(--turmeric)', textDecorationThickness: 2, textUnderlineOffset: 4 }}>
                Edit
              </Link>
            </div>
            <div className="progress good" aria-hidden>
              <i style={{ width: `${(done / stops.length) * 100}%` }} />
            </div>
            <div className="route rise">
              {stops.map((s, i) => (
                <StopRow key={s.outlet.id} index={i + 1} state={s.state} walkIn={s.walkIn} outlet={s.outlet} slot={s.slot} next={s.outlet.id === nextId} today={today} />
              ))}
            </div>
          </section>
        )}

          </div>

          <aside className="col">
            {week.data && (
              <section className="card">
                <div className="card-title">This week</div>
                <div className="tiles2">
                  <div>
                    <div className="big num">{week.data.score.stopsDone}{week.data.score.stopsPlanned ? <span className="muted"> / {week.data.score.stopsPlanned}</span> : null}</div>
                    <div className="small muted">planned stops done</div>
                  </div>
                  <div>
                    <div className="big num">{week.data.score.conversations}</div>
                    <div className="small muted">full conversations</div>
                  </div>
                  <div>
                    <div className="big num">{moneyShort(week.data.score.collected)}</div>
                    <div className="small muted">collected</div>
                  </div>
                  <div>
                    <div className="big num">{week.data.score.orderUnits}</div>
                    <div className="small muted">units ordered</div>
                  </div>
                </div>
              </section>
            )}
            {dueToday.length > 0 && (
              <Link to="/me" className="banner warn row">
                <IconChat width={20} height={20} />
                <span className="grow">
                  <span className="strong">{dueToday.length}</span> promise{dueToday.length === 1 ? '' : 's'} to shops {dueToday.length === 1 ? 'is' : 'are'} due
                </span>
                <IconRight width={18} height={18} />
              </Link>
            )}
          </aside>
        </div>
      </div>
    </>
  );
}

function StopRow({ index, state, outlet, today, walkIn, slot, next }: { index: number; state: string; outlet: OutletRow; today: string; walkIn?: boolean; slot: SlotInfo | null; next: boolean }) {
  return (
    <Link to={`/shops/${outlet.id}`} className={`stop ${state} ${next ? 'next' : ''}`}>
      <span className="n">{state === 'met' ? <IconCheck /> : state === 'not_met' ? <IconX /> : index}</span>
      <div className="body">
        <div className="grow">
          <div className="row gap-sm wrap">
            <span className="strong">{outlet.name}</span>
            <TierBadge tier={outlet.tier} />
            <StatusBadge outlet={outlet} />
            {walkIn && <span className="badge info">Not planned</span>}
            {state === 'planned' && <SlotBadge slot={slot} />}
          </div>
          <div className="reason">{state === 'met' ? 'Done' : state === 'not_met' ? 'Could not meet the owner' : state === 'in_progress' ? 'In progress' : reasonLine(outlet, today)}</div>
        </div>
        {outlet.phone && state === 'planned' ? (
          <a className="icon-btn" href={`tel:${outlet.phone}`} onClick={(e) => e.stopPropagation()} aria-label={`Call ${outlet.ownerName ?? outlet.name}`}>
            <IconPhone />
          </a>
        ) : (
          <IconRight width={18} height={18} color="#9a8f7a" />
        )}
      </div>
    </Link>
  );
}
