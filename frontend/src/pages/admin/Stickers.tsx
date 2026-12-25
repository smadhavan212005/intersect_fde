import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import { ErrorBox, Loading } from '../../components/ui';
import { IconPrint } from '../../components/icons';

interface Sticker {
  id: string;
  name: string;
  town: string;
  code: string;
  crowded: boolean;
  svg: string;
}

const TOWNS = ['Chennai', 'Coimbatore', 'Dindigul', 'Erode', 'Karur', 'Madurai', 'Salem', 'Thanjavur', 'Tirunelveli', 'Tirupur', 'Trichy', 'Vellore'];

export default function Stickers() {
  const [town, setTown] = useState('');
  const [crowded, setCrowded] = useState(true);
  const qs = new URLSearchParams({ limit: '60', ...(town && { town }), ...(crowded && { crowded: '1' }) }).toString();
  const q = useQuery({ queryKey: ['stickers', qs], queryFn: () => api.get<Sticker[]>(`/api/admin/stickers?${qs}`) });

  return (
    <div className="stack loose">
      <div className="no-print stack">
        <div>
          <h1>Counter stickers</h1>
          <p className="muted">Print, cut, and stick one at each counter, somewhere inside the shop. Shops that genuinely share a wall with a different owner come first. A shop entered twice needs a merge, not a second sticker.</p>
        </div>
        <div className="row wrap">
          <select className="select" style={{ width: 'auto' }} value={town} onChange={(e) => setTown(e.target.value)} aria-label="Town">
            <option value="">All towns</option>
            {TOWNS.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <label className="row gap-sm">
            <input type="checkbox" checked={crowded} onChange={(e) => setCrowded(e.target.checked)} /> Only shops that share a wall
          </label>
          <button className="btn primary" onClick={() => window.print()} disabled={!q.data?.length}>
            <IconPrint /> Print
          </button>
        </div>
        <div className="banner warn">Treat these sheets like keys. Anyone with a photo of a sticker can enter its code from anywhere.</div>
      </div>

      {q.isPending && <Loading />}
      {q.error && <ErrorBox error={q.error} retry={() => q.refetch()} />}
      {q.data && (
        <div className="sticker-sheet">
          {q.data.map((s) => (
            <div key={s.id} className="sticker">
              <div dangerouslySetInnerHTML={{ __html: s.svg }} />
              <div className="strong" style={{ color: '#000' }}>{s.name}</div>
              <div className="small" style={{ color: '#444' }}>{s.town} · {s.id}</div>
              <div className="code">{s.code}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
