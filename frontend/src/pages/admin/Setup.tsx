import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { ImportResult, OutletRow, PinSuggestion } from '@shared/types';
import { api } from '../../api/client';
import { useAuth } from '../../lib/auth';
import { monthName } from '../../lib/format';
import { useToast } from '../../components/ui';

export default function Setup() {
  const { demoMode, billingMonth } = useAuth();
  return (
    <div className="stack loose">
      <div>
        <h1>Setup</h1>
        <p className="muted">The few things that keep Beat accurate. Billing is the one to do every month.</p>
      </div>
      <BillingImport billingMonth={billingMonth} />
      <Stickers />
      <Pins />
      <StorePins />
      {demoMode && <SampleData />}
    </div>
  );
}

function BillingImport({ billingMonth }: { billingMonth: string | null }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await api.postCsv<ImportResult>('/api/admin/import/billing', await file.text());
      setResult(r);
      await qc.invalidateQueries();
      toast('Billing imported');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack">
      <div>
        <h2>Monthly billing</h2>
        <p className="muted small">
          Billing runs through <span className="strong">{billingMonth ? `${monthName(billingMonth)} ${billingMonth.slice(0, 4)}` : 'no month yet'}</span>. Upload the next month’s file and every tier, suggestion and “vs last month” comparison updates at once.
        </p>
      </div>
      <p className="small">
        A CSV with the columns <code>Outlet Code, Month, Units, Value</code>, exactly like the file you started with, for example <code>OA0001,2026-08,3,186000</code>. Uploading a month that already exists replaces it, so a corrected file is safe to send again. The whole file is checked before anything is saved.
      </p>
      <label className="btn primary" style={{ alignSelf: 'flex-start' }}>
        {busy ? 'Importing…' : 'Choose billing CSV'}
        <input type="file" accept=".csv,text/csv" className="sr" onChange={(e) => void onFile(e.target.files?.[0])} disabled={busy} />
      </label>
      {error && <div className="banner bad">{error}</div>}
      {result && (
        <div className="banner good">
          Imported {result.rows} rows for {result.months.map((m) => `${monthName(m)} ${m.slice(0, 4)}`).join(', ')}.{result.skipped ? ` ${result.skipped} row${result.skipped === 1 ? '' : 's'} skipped because the outlet code is unknown.` : ''}
        </div>
      )}
    </section>
  );
}

function Stickers() {
  return (
    <section className="card stack tight">
      <h2>Counter stickers</h2>
      <p className="muted small">
        Each shop has a QR sticker with a six-character code. Stick it where only someone inside can scan it. It is what lets Beat tell apart shops that share a wall. Start with the ones that do. In this data there are very few: most “neighbouring” records are the same shop entered twice (see Old visit log).
      </p>
      <Link to="/stickers" className="btn" style={{ alignSelf: 'flex-start' }}>
        Print stickers
      </Link>
    </section>
  );
}

function Pins() {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<OutletRow[]>([]);
  const [pin, setPin] = useState<{ outlet: OutletRow; s: PinSuggestion } | null>(null);

  async function search(text: string) {
    setQ(text);
    if (text.trim().length < 2) return setResults([]);
    setResults(await api.get<OutletRow[]>(`/api/admin/outlets?q=${encodeURIComponent(text.trim())}`).catch(() => []));
  }

  async function pick(o: OutletRow) {
    setPin({ outlet: o, s: await api.get<PinSuggestion>(`/api/admin/outlets/${o.id}/pin`) });
    setResults([]);
    setQ('');
  }

  async function apply() {
    if (!pin?.s.suggested) return;
    try {
      await api.post(`/api/admin/outlets/${pin.outlet.id}/pin`, { lat: pin.s.suggested.lat, lon: pin.s.suggested.lon });
      toast('Pin updated');
      setPin(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not update', 'bad');
    }
  }

  return (
    <section className="card stack">
      <div>
        <h2>Shop pins</h2>
        <p className="muted small">
          108 shops have no pin, and some pins are wrong. Once a BDM confirms a visit with the counter code, their phone’s reading is the best evidence of where the shop really is. Search a shop to see if there is a better pin.
        </p>
      </div>
      <input className="input" placeholder="Search a shop by name or code" value={q} onChange={(e) => void search(e.target.value)} />
      {results.length > 0 && (
        <div className="divide card flat" style={{ padding: '0 14px' }}>
          {results.map((o) => (
            <button key={o.id} className="item" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left', cursor: 'pointer' }} onClick={() => void pick(o)}>
              <div className="grow">
                <span className="title">{o.name}</span>
                <div className="meta">{o.town} · {o.hasPin ? 'has a pin' : 'no pin'}</div>
              </div>
            </button>
          ))}
        </div>
      )}
      {pin && (
        <div className="banner stack tight">
          <span className="strong">{pin.outlet.name}</span>
          {pin.s.suggested ? (
            <>
              <span>Suggested from {pin.s.suggested.basis}: {pin.s.suggested.lat.toFixed(5)}, {pin.s.suggested.lon.toFixed(5)}</span>
              {pin.s.current && <span className="small">Current pin: {pin.s.current.lat.toFixed(5)}, {pin.s.current.lon.toFixed(5)}</span>}
              <div className="row">
                <button className="btn primary sm" onClick={() => void apply()}>
                  Use the suggested pin
                </button>
                <button className="btn sm" onClick={() => setPin(null)}>
                  Leave it
                </button>
              </div>
            </>
          ) : (
            <span>No counter-confirmed visits with a good location reading yet. A suggestion appears after a BDM confirms a visit with the code.</span>
          )}
        </div>
      )}
    </section>
  );
}

function SampleData() {
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (load: boolean) => {
    setBusy(true);
    try {
      if (load) await api.post('/api/admin/demo');
      else await api.del('/api/admin/demo');
      await qc.invalidateQueries();
      toast(load ? 'Sample week loaded' : 'Sample data removed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card stack tight">
      <h2>Sample activity</h2>
      <p className="muted small">
        Demo mode is on. You can fill the screens with two weeks of generated visits to see how they look with real use. Sample visits are marked “Demo” everywhere and one click removes them. Turn demo mode off before real use.
      </p>
      <div className="row">
        <button className="btn" disabled={busy} onClick={() => void run(true)}>
          Load sample weeks
        </button>
        <button className="btn danger" disabled={busy} onClick={() => void run(false)}>
          Remove sample data
        </button>
      </div>
    </section>
  );
}

function StorePins() {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<OutletRow[]>([]);
  const [issued, setIssued] = useState<{ name: string; pin: string } | null>(null);

  async function search(text: string) {
    setQ(text);
    if (text.trim().length < 2) return setResults([]);
    setResults(await api.get<OutletRow[]>(`/api/admin/outlets?q=${encodeURIComponent(text.trim())}`).catch(() => []));
  }

  async function reset(o: OutletRow) {
    if (!confirm(`Set a new PIN for ${o.name}? Their current PIN stops working and they are signed out.`)) return;
    try {
      const r = await api.post<{ pin: string }>(`/api/admin/outlets/${o.id}/store-pin`, {});
      setIssued({ name: o.name, pin: r.pin });
      setResults([]);
      setQ('');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not set the PIN', 'bad');
    }
  }

  return (
    <section className="card stack">
      <div>
        <h2>Shop PINs</h2>
        <p className="muted small">Every shop signs in with its own PIN. If an owner forgets it, or it should be private, search the shop and set a new one. Tell the owner in person.</p>
      </div>
      <input className="input" placeholder="Search a shop by name or code" value={q} onChange={(e) => void search(e.target.value)} />
      {results.length > 0 && (
        <div className="divide card flat" style={{ padding: '0 14px' }}>
          {results.map((o) => (
            <div key={o.id} className="item">
              <div className="grow">
                <span className="title">{o.name}</span>
                <div className="meta">{o.town} · {o.id}</div>
              </div>
              <button className="btn sm" onClick={() => void reset(o)}>
                Set new PIN
              </button>
            </div>
          ))}
        </div>
      )}
      {issued && (
        <div className="banner good stack tight">
          <span className="strong">New PIN for {issued.name}</span>
          <span className="display" style={{ fontSize: 40, fontWeight: 800, letterSpacing: '0.2em' }}>{issued.pin}</span>
          <span className="small">Shown once. It is stored scrambled.</span>
          <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setIssued(null)}>
            Done
          </button>
        </div>
      )}
    </section>
  );
}
