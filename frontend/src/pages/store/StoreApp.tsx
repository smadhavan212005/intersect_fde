import { useQuery, useQueryClient } from '@tanstack/react-query';
import { slotPartHours, slotPartLabel } from '@shared/slots';
import type { StoreHome } from '@shared/types';
import { api } from '../../api/client';
import { useAuth } from '../../lib/auth';
import { dateLong, dateShort } from '../../lib/format';
import { Empty, ErrorBox, Loading, useToast } from '../../components/ui';
import { IconCheck, IconClock, IconX } from '../../components/icons';

/**
 * A shop's whole app. Two kinds of question, each answered with one tap:
 * "can this BDM visit then?" and, afterwards, "did they come?".
 */
export default function StoreApp() {
  const { user, today, signOut } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const home = useQuery({ queryKey: ['store-home'], queryFn: () => api.get<StoreHome>('/api/store/home'), refetchInterval: 30_000 });
  const d = home.data;

  async function answer(kind: 'slots' | 'visits', id: string, a: 'yes' | 'no', thanks: string) {
    try {
      await api.post(`/api/store/${kind}/${id}/answer`, { answer: a });
      toast(thanks);
      await qc.invalidateQueries({ queryKey: ['store-home'] });
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not send that', 'bad');
    }
  }

  const nothing = d && !d.requests.length && !d.visitChecks.length;

  return (
    <div className="phone solo" style={{ paddingBottom: 40 }}>
      <div className="stripe" />
      <header className="page-head">
        <div className="row between top">
          <div>
            <span className="kicker">Your shop</span>
            <h1 style={{ marginTop: 6 }}>{d?.shop.name ?? user!.name}</h1>
            <p className="sub">{d?.shop.town ?? user!.territory}</p>
          </div>
          <button className="btn sm" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </header>

      <div className="screen stack loose">
        {home.isPending && <Loading rows={2} />}
        {home.error && !d && <ErrorBox error={home.error} retry={() => home.refetch()} />}

        {nothing && (
          <div className="card">
            <Empty title="Nothing to answer right now">When a BDM asks to visit, or says they visited, the question appears here. It takes one tap.</Empty>
          </div>
        )}

        {d && d.requests.length > 0 && (
          <section className="stack">
            <h2>A visit is being asked for</h2>
            <div className="asks rise">
            {d.requests.map((r) => (
              <div key={r.id} className="ask">
                <span className="when">
                  <IconClock width={18} height={18} /> {dateLong(r.date, today)} · {slotPartLabel(r.part)}
                </span>
                <p className="tiny muted">{slotPartHours(r.part)}</p>
                <p className="q">Can {r.bdmName} visit then?</p>
                <div className="yesno">
                  <button className="btn good" onClick={() => void answer('slots', r.id, 'yes', 'Thanks. We will tell them.')}>
                    <IconCheck /> Yes
                  </button>
                  <button className="btn danger" onClick={() => void answer('slots', r.id, 'no', 'Thanks. They will ask for another time.')}>
                    <IconX /> No
                  </button>
                </div>
              </div>
            ))}
            </div>
          </section>
        )}

        {d && d.visitChecks.length > 0 && (
          <section className="stack">
            <h2>Did they come?</h2>
            <div className="asks rise">
            {d.visitChecks.map((v) => (
              <div key={v.visitId} className="ask">
                <span className="when">{dateLong(v.date, today)}</span>
                <p className="q">
                  {v.bdmName} says {v.outcome === 'met' ? 'they met you' : 'they came by but could not meet you'}. Did {v.bdmName.split(' ')[0]} visit?
                </p>
                <div className="yesno">
                  <button className="btn good" onClick={() => void answer('visits', v.visitId, 'yes', 'Thank you.')}>
                    <IconCheck /> Yes
                  </button>
                  <button className="btn danger" onClick={() => void answer('visits', v.visitId, 'no', 'Noted. Thank you for telling us.')}>
                    <IconX /> No
                  </button>
                </div>
                <p className="tiny muted" style={{ marginTop: 10 }}>Your answer is final and goes to the head office.</p>
              </div>
            ))}
            </div>
          </section>
        )}

        {d && d.upcoming.length > 0 && (
          <section className="stack tight">
            <h2>Coming up</h2>
            <div className="card divide" style={{ padding: '0 14px' }}>
              {d.upcoming.map((u) => (
                <div key={u.id} className="item">
                  <div className="grow">
                    <div className="title">{u.bdmName}</div>
                    <div className="meta">
                      {dateLong(u.date, today)} · {slotPartLabel(u.part)} ({slotPartHours(u.part)})
                    </div>
                  </div>
                  <button className="btn sm" onClick={() => void answer('slots', u.id, 'no', 'Changed. They will ask for another time.')}>
                    Can’t make it
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {d && d.history.length > 0 && (
          <section className="stack tight">
            <h2>You told us</h2>
            <div className="card divide" style={{ padding: '0 14px' }}>
              {d.history.map((h, i) => (
                <div key={i} className="item">
                  <div className="grow">
                    <span className="title">{h.bdmName}</span>
                    <span className="meta"> · {dateShort(h.date)}</span>
                  </div>
                  <span className={`badge ${h.answer === 'yes' ? 'good' : 'bad'}`}>{h.answer === 'yes' ? 'Visited' : 'Did not visit'}</span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
