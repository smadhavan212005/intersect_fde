import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useFollowUps, useWeek } from '../../api/hooks';
import { dismissFailed, flush, useFailed, usePending } from '../../api/queue';
import { sendOrQueue } from '../../api/queue';
import { useAuth } from '../../lib/auth';
import { dateShort, money, weekdayRange } from '../../lib/format';
import { Empty, ErrorBox, Loading, useToast } from '../../components/ui';
import { IconSync } from '../../components/icons';

export default function Me() {
  const { user, today, signOut } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const week = useWeek(today);
  const follow = useFollowUps();
  const pending = usePending();
  const failed = useFailed();
  const s = week.data?.score;

  async function close(id: number, status: 'done' | 'dropped') {
    try {
      const r = await sendOrQueue({ method: 'PATCH', path: `/api/follow-ups/${id}`, body: { status }, label: 'Follow-up' });
      if (r.queued) toast('Saved on this phone');
      void qc.invalidateQueries({ queryKey: ['followups'] });
      void qc.invalidateQueries({ queryKey: ['week'] });
      void qc.invalidateQueries({ queryKey: ['outlet'] });
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not update', 'bad');
    }
  }

  return (
    <>
      <header className="page-head">
        <h1>{user!.name}</h1>
        <p className="sub">{user!.territory} · this week{week.data ? `, ${weekdayRange(week.data.weekStart)}` : ''}</p>
      </header>

      <div className="screen stack narrow">
        {week.isPending && <Loading rows={2} />}
        {s && (
          <div className="grid tiles">
            <Tile value={`${s.stopsDone}${s.stopsPlanned ? ` of ${s.stopsPlanned}` : ''}`} label="planned stops done" />
            <Tile value={String(s.conversations)} label="full conversations" hint="3 or more of the 5 steps" />
            <Tile value={money(s.collected)} label="collected" />
            <Tile value={`${s.orderUnits}`} label="units ordered" hint={s.walkIns ? `${s.walkIns} unplanned visit${s.walkIns === 1 ? '' : 's'}` : undefined} />
          </div>
        )}

        <section className="stack tight">
          <h2>Promises to shops</h2>
          {follow.isPending && <Loading rows={2} />}
          {follow.error && !follow.data && <ErrorBox error={follow.error} retry={() => follow.refetch()} />}
          {follow.data?.length === 0 && (
            <div className="card">
              <Empty title="Nothing outstanding">Promises you make at the counter show up here, with a date.</Empty>
            </div>
          )}
          {!!follow.data?.length && (
            <div className="card divide" style={{ padding: '0 14px' }}>
              {follow.data.map((f) => (
                <div key={f.id} className="item">
                  <Link to={`/shops/${f.outletId}`} className="grow" style={{ color: 'inherit' }}>
                    <div className="title">{f.text}</div>
                    <div className="meta">
                      {f.outletName} · <span className={f.overdue ? 'delta down' : ''}>{f.overdue ? 'Overdue, ' : 'Due '}{dateShort(f.dueDate)}</span>
                    </div>
                  </Link>
                  <button className="btn sm" onClick={() => void close(f.id, 'done')}>
                    Done
                  </button>
                  <button className="btn sm ghost" style={{ color: 'var(--muted)' }} onClick={() => void close(f.id, 'dropped')} aria-label="Drop this promise">
                    Drop
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {(pending.length > 0 || failed.length > 0) && (
          <section className="stack tight">
            <h2>On this phone</h2>
            {pending.length > 0 && (
              <div className="card stack tight">
                <p className="small muted">{pending.length} waiting to send. They go as soon as there is signal.</p>
                <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => void flush()}>
                  <IconSync /> Send now
                </button>
              </div>
            )}
            {failed.map((f) => (
              <div key={f.id} className="banner bad stack tight">
                <span className="strong">{f.label} was not accepted</span>
                <span className="small">{f.reason}</span>
                <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => dismissFailed(f.id)}>
                  Dismiss
                </button>
              </div>
            ))}
          </section>
        )}

        <button className="btn block" onClick={() => void signOut()}>
          Sign out
        </button>
        <p className="tiny muted center">Beat · Your location is read once, at check-in. It is never tracked.</p>
      </div>
    </>
  );
}

function Tile({ value, label, hint }: { value: string; label: string; hint?: string }) {
  return (
    <div className="card kpi">
      <div className="v num">{value}</div>
      <div className="l">{label}</div>
      {hint && <div className="h muted">{hint}</div>}
    </div>
  );
}
