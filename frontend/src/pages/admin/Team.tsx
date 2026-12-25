import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, cachedGet } from '../../api/client';
import { ErrorBox, Loading, Sheet, useToast } from '../../components/ui';
import { dateShort } from '../../lib/format';

interface UserRow {
  id: string;
  name: string;
  territory: string;
  phone: string | null;
  pinSetAt: string;
}

export default function Team() {
  const q = useQuery({ queryKey: ['mgr-users'], queryFn: () => cachedGet<UserRow[]>('/api/admin/users') });
  const toast = useToast();
  const [issued, setIssued] = useState<{ name: string; pin: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function reset(u: UserRow) {
    if (!confirm(`Set a new PIN for ${u.name}? Their current PIN stops working and they are signed out everywhere.`)) return;
    setBusy(u.id);
    try {
      const r = await api.post<{ pin: string }>(`/api/admin/users/${u.id}/pin`, {});
      setIssued({ name: u.name, pin: r.pin });
      await q.refetch();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not reset the PIN', 'bad');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack loose">
      <div>
        <h1>Team</h1>
        <p className="muted">BDMs pick their region and name, then type a PIN. Everyone starts on the PIN the system was set up with. Set a private one here and tell them in person.</p>
      </div>
      {q.isPending && <Loading />}
      {q.error && <ErrorBox error={q.error} retry={() => q.refetch()} />}
      {q.data && (
        <div className="card table-wrap" style={{ padding: 0 }}>
          <table className="t">
            <thead>
              <tr>
                <th>BDM</th>
                <th>Territory</th>
                <th>Phone</th>
                <th>PIN last set</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {q.data.map((u) => (
                <tr key={u.id}>
                  <td className="strong">{u.name}</td>
                  <td>{u.territory}</td>
                  <td className="num">{u.phone ?? <span className="muted">not on file</span>}</td>
                  <td className="small muted">{dateShort(u.pinSetAt.slice(0, 10))}</td>
                  <td className="r">
                    <div className="row gap-sm" style={{ justifyContent: 'flex-end' }}>
                      <button className="btn sm" disabled={busy === u.id} onClick={() => void reset(u)}>
                        Set new PIN
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {issued && (
        <Sheet title={`New PIN for ${issued.name}`} onClose={() => setIssued(null)}>
          <div className="stack center">
            <div style={{ fontSize: 48, fontWeight: 800, letterSpacing: '0.2em', color: 'var(--ink)' }} className="num">
              {issued.pin}
            </div>
            <p className="muted">The PIN is shown once. Tell {issued.name.split(' ')[0]} in person. The PIN is stored scrambled, so it cannot be looked up later.</p>
            <button className="btn primary block" onClick={() => setIssued(null)}>
              Done
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
