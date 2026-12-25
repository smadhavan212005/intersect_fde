import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { OutletRow, PlanStop } from '@shared/types';
import { useOutlets, useSuggestions, useWeek } from '../../api/hooks';
import { useAuth } from '../../lib/auth';
import { tidyRoute, usePlanner } from '../../lib/planner';
import { reasonLine } from '../../lib/outletText';
import { addDays, dateLong, dateShort, dayNum, dayShort } from '../../lib/format';
import { Empty, ErrorBox, Loading, Sheet, SlotBadge, StatusBadge, TierBadge, useToast } from '../../components/ui';
import { IconDown, IconLeft, IconPlus, IconRight, IconRoute, IconUp, IconX } from '../../components/icons';

export default function Plan() {
  const { today } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const savePlan = usePlanner();
  const [date, setDate] = useState(today);
  const week = useWeek(date);
  const [adding, setAdding] = useState(false);
  const [moving, setMoving] = useState<PlanStop | null>(null);
  const [tidying, setTidying] = useState(false);

  const day = week.data?.days.find((d) => d.date === date);
  const stops = day?.stops ?? [];
  const editable = date >= today;
  const planned = stops.filter((s) => !s.walkIn);
  const planOutlets = planned.map((s) => s.outlet);

  const move = (i: number, dir: -1 | 1) => {
    const next = [...planOutlets];
    const j = i + dir;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j]!, next[i]!];
    void savePlan(date, next);
  };

  async function tidy() {
    setTidying(true);
    try {
      await tidyRoute(date);
      await qc.invalidateQueries({ queryKey: ['week'] });
      toast('Ordered by nearest next shop');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not order the route', 'bad');
    } finally {
      setTidying(false);
    }
  }

  return (
    <>
      <header className="page-head narrow">
        <h1>Plan your beat</h1>
        <p className="sub">{dateLong(date, today)} · {stops.length} stop{stops.length === 1 ? '' : 's'}</p>
      </header>

      <div className="screen stack narrow">
        <div className="row">
          <button className="icon-btn" aria-label="Previous week" onClick={() => setDate(addDays(date, -7))}>
            <IconLeft />
          </button>
          <div className="grow center strong">{week.data ? `${dateShort(week.data.weekStart)} – ${dateShort(addDays(week.data.weekStart, 6))}` : ' '}</div>
          <button className="icon-btn" aria-label="Next week" onClick={() => setDate(addDays(date, 7))}>
            <IconRight />
          </button>
        </div>

        <div className="week" role="tablist" aria-label="Days">
          {(week.data?.days ?? Array.from({ length: 7 }, (_, i) => ({ date: addDays(date, i - 3), stops: [] as PlanStop[] }))).map((d) => (
            <button key={d.date} role="tab" aria-selected={d.date === date} className={`day ${d.date === date ? 'on' : ''} ${d.date === today ? 'today' : ''}`} onClick={() => setDate(d.date)}>
              <div className="dow">{dayShort(d.date)}</div>
              <div className="dom">{dayNum(d.date)}</div>
              <div className="cnt">{d.stops.length ? `${d.stops.length} stop${d.stops.length === 1 ? '' : 's'}` : ''}</div>
            </button>
          ))}
        </div>

        {week.isPending && <Loading />}
        {week.error && !week.data && <ErrorBox error={week.error} retry={() => week.refetch()} />}

        {week.data && stops.length === 0 && (
          <div className="card">
            <Empty title={editable ? 'Nothing planned yet' : 'No visits on this day'}>
              {editable ? 'Add the shops you want to see. Suggestions show where a visit is worth the most.' : 'Past days cannot be planned.'}
            </Empty>
          </div>
        )}

        {stops.length > 0 && (
          <div className="card divide" style={{ padding: 0 }}>
            {stops.map((s, i) => {
              const locked = s.state !== 'planned';
              const idx = planned.findIndex((p) => p.outlet.id === s.outlet.id);
              return (
                <div key={s.outlet.id} className="stop flat">
                  <span className="n">{i + 1}</span>
                  <Link to={`/shops/${s.outlet.id}`} className="grow" style={{ color: 'inherit', minWidth: 0 }}>
                    <div className="row gap-sm wrap">
                      <span className="strong">{s.outlet.name}</span>
                      <TierBadge tier={s.outlet.tier} />
                      {s.walkIn && <span className="badge info">Not planned</span>}
                      {s.state === 'planned' && <SlotBadge slot={s.slot} />}
                    </div>
                    <div className="reason">
                      {s.state === 'met' ? 'Done' : s.state === 'not_met' ? 'Could not meet the owner' : s.state === 'in_progress' ? 'In progress' : reasonLine(s.outlet, today)}
                    </div>
                  </Link>
                  {editable && !locked && !s.walkIn && (
                    <div className="row gap-sm">
                      <button className="icon-btn" aria-label="Move up" disabled={idx === 0} onClick={() => move(idx, -1)}>
                        <IconUp />
                      </button>
                      <button className="icon-btn" aria-label="Move down" disabled={idx === planned.length - 1} onClick={() => move(idx, 1)}>
                        <IconDown />
                      </button>
                      <button className="icon-btn" aria-label={`Move ${s.outlet.name} to another day`} onClick={() => setMoving(s)}>
                        <IconRight />
                      </button>
                      <button className="icon-btn" aria-label={`Remove ${s.outlet.name}`} onClick={() => void savePlan(date, planOutlets.filter((o) => o.id !== s.outlet.id))}>
                        <IconX />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {editable && (
          <div className="stack tight">
            <button className="btn primary lg block" onClick={() => setAdding(true)}>
              <IconPlus /> Add shops
            </button>
            {planned.length > 2 && (
              <button className="btn block" onClick={() => void tidy()} disabled={tidying}>
                <IconRoute /> {tidying ? 'Ordering…' : 'Order by nearest next shop'}
              </button>
            )}
          </div>
        )}
      </div>

      {adding && <AddShops date={date} planned={planOutlets} onClose={() => setAdding(false)} onAdd={(o) => savePlan(date, [...planOutlets, o])} />}
      {moving && (
        <Sheet title={`Move ${moving.outlet.name}`} onClose={() => setMoving(null)}>
          <div className="stack tight">
            {(week.data?.days ?? [])
              .filter((d) => d.date >= today && d.date !== date)
              .map((d) => (
                <button
                  key={d.date}
                  className="btn block"
                  onClick={async () => {
                    const target = d.stops.filter((s) => !s.walkIn).map((s) => s.outlet);
                    await savePlan(d.date, [...target, moving.outlet]);
                    await savePlan(date, planOutlets.filter((o) => o.id !== moving.outlet.id));
                    setMoving(null);
                  }}
                >
                  {dateLong(d.date, today)} <span className="muted">({d.stops.length})</span>
                </button>
              ))}
          </div>
        </Sheet>
      )}
    </>
  );
}

function AddShops({ date, planned, onAdd, onClose }: { date: string; planned: OutletRow[]; onAdd: (o: OutletRow) => Promise<boolean>; onClose: () => void }) {
  const { today } = useAuth();
  const [tab, setTab] = useState<'suggested' | 'search'>('suggested');
  const [q, setQ] = useState('');
  const suggestions = useSuggestions(date >= today ? date : today, 20);
  const all = useOutlets();
  const have = new Set(planned.map((p) => p.id));
  const results = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (all.data ?? [])
      .filter((o) => !have.has(o.id) && (!needle || o.name.toLowerCase().includes(needle) || (o.ownerName ?? '').toLowerCase().includes(needle)))
      .sort((a, b) => b.monthlyValue - a.monthlyValue)
      .slice(0, 40);
  }, [all.data, q, planned.length]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Sheet title="Add shops" onClose={onClose}>
      <div className="seg" style={{ marginBottom: 12 }}>
        <button className={tab === 'suggested' ? 'on' : ''} onClick={() => setTab('suggested')}>
          Suggested
        </button>
        <button className={tab === 'search' ? 'on' : ''} onClick={() => setTab('search')}>
          All my shops
        </button>
      </div>

      {tab === 'suggested' && (
        <>
          {suggestions.isPending && <Loading />}
          {suggestions.error && <ErrorBox error={suggestions.error} retry={() => suggestions.refetch()} />}
          {suggestions.data?.length === 0 && <Empty title="You have covered the shops that need you">Use “All my shops” to add anything else.</Empty>}
          <div className="divide">
            {(suggestions.data ?? [])
              .filter((s) => !have.has(s.outlet.id))
              .map((s) => (
                <PickRow key={s.outlet.id} outlet={s.outlet} line={s.reason} onAdd={() => onAdd(s.outlet)} />
              ))}
          </div>
        </>
      )}

      {tab === 'search' && (
        <div className="stack">
          <input className="input" placeholder="Search by shop or owner" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          <div className="divide">
            {results.map((o) => (
              <PickRow key={o.id} outlet={o} line={reasonLine(o, today)} onAdd={() => onAdd(o)} />
            ))}
            {results.length === 0 && <p className="muted center" style={{ padding: 20 }}>No shop matches.</p>}
          </div>
        </div>
      )}
    </Sheet>
  );
}

function PickRow({ outlet, line, onAdd }: { outlet: OutletRow; line: string; onAdd: () => Promise<boolean> }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="item">
      <div className="grow">
        <div className="row gap-sm wrap">
          <span className="title">{outlet.name}</span>
          <TierBadge tier={outlet.tier} />
          <StatusBadge outlet={outlet} />
        </div>
        <div className="meta">{line}</div>
      </div>
      <button
        className="btn sm primary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await onAdd();
          setBusy(false);
        }}
      >
        Add
      </button>
    </div>
  );
}
