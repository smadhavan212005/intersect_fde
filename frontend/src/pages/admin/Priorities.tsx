import { useNeglected } from '../../api/hooks';
import { useAuth } from '../../lib/auth';
import { ago, moneyShort } from '../../lib/format';
import { STATE_LABEL } from '@shared/labels';
import { Empty, ErrorBox, Loading, StatusBadge, TierBadge } from '../../components/ui';

export default function Priorities() {
  const { today } = useAuth();
  const q = useNeglected();
  return (
    <div className="stack loose">
      <div>
        <h1>Shops that matter most right now</h1>
        <p className="muted">
          Top and core accounts (together about nine in ten rupees of billing) that have stopped ordering, are falling, or are overdue a visit. This is where a BDM’s hour is worth the most.
        </p>
      </div>
      {q.isPending && <Loading rows={5} />}
      {q.error && <ErrorBox error={q.error} retry={() => q.refetch()} />}
      {q.data?.length === 0 && (
        <div className="card">
          <Empty title="Nothing needs attention">Every top and core account is ordering and has been seen recently.</Empty>
        </div>
      )}
      {!!q.data?.length && (
        <div className="card table-wrap" style={{ padding: 0 }}>
          <table className="t">
            <thead>
              <tr>
                <th>Shop</th>
                <th>BDM</th>
                <th>What is happening</th>
                <th className="r">Used to buy a month</th>
                <th>Last seen</th>
              </tr>
            </thead>
            <tbody>
              {q.data.map((n) => (
                <tr key={n.outlet.id}>
                  <td>
                    <div className="row gap-sm wrap">
                      <span className="strong">{n.outlet.name}</span>
                      <TierBadge tier={n.outlet.tier} />
                      <StatusBadge outlet={n.outlet} />
                    </div>
                    <span className="muted small">{n.outlet.type} · {n.outlet.town}</span>
                  </td>
                  <td>{n.bdmName}</td>
                  <td>
                    <span className={`badge ${n.outlet.state === 'quiet' ? 'bad' : n.outlet.state === 'declining' ? 'warn' : ''}`}>{STATE_LABEL[n.outlet.state]}</span>
                    {n.outlet.state === 'declining' && <span className="muted small"> {n.outlet.prevUnits} → {n.outlet.units} units</span>}
                  </td>
                  <td className="r num">{moneyShort(n.outlet.monthlyValue)}</td>
                  <td className="small">{n.outlet.lastSeen ? ago(n.outlet.lastSeen, today) : 'never'}{n.outlet.lastSeenSource === 'old_log' && <span className="muted"> (old log)</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
