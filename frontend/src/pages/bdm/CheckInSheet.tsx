import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { CheckInResponse, OutletDetail, VisitDetail } from '@shared/types';
import { api, ApiFailure } from '../../api/client';
import { sendOrQueue } from '../../api/queue';
import { useAuth } from '../../lib/auth';
import { canScan, getPosition, parseStickerCode } from '../../lib/device';
import { clearActive, emptyDraft, loadActive, saveActive, type ActiveVisit } from '../../lib/visitStore';
import { istDate } from '../../lib/format';
import { Scanner } from '../../components/Scanner';
import { Sheet, Spinner, useToast } from '../../components/ui';
import { IconScan } from '../../components/icons';

type Phase = 'ready' | 'locating' | 'sending' | 'code';

/**
 * The two-second check-in.
 *
 * One tap reads the phone's location. Nothing else is asked, unless the shop
 * shares a wall with another: then the BDM scans or types the code posted at
 * the counter, which is the one thing that cannot be done from the next shop.
 */
export default function CheckInSheet({ outlet, onClose }: { outlet: OutletDetail; onClose: () => void }) {
  const { user } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const [phase, setPhase] = useState<Phase>('ready');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [visitId, setVisitId] = useState<string | null>(null);

  const start = (v: Omit<ActiveVisit, 'userId' | 'draft'>) => saveActive({ ...v, userId: user!.id, draft: emptyDraft() });

  async function checkIn(withCode: string | null, skipLocation = false) {
    setError(null);
    setPhase('locating');
    const gps = skipLocation ? null : await getPosition();
    setPhase('sending');
    const id = crypto.randomUUID();
    const at = new Date().toISOString();
    const base = { id, outletId: outlet.id, outletName: outlet.name, outletType: outlet.type, date: istDate(), checkedInAt: at };
    start({ ...base, verification: null, needsCode: false, queued: true });
    setVisitId(id);
    try {
      const r = await sendOrQueue<CheckInResponse>({
        method: 'POST',
        path: '/api/visits/check-in',
        body: { id, outletId: outlet.id, at, gps, code: withCode || null },
        label: `Check-in at ${outlet.name}`,
      });
      if (r.queued) {
        toast('No signal. Check-in saved on this phone.');
        return nav('/visit');
      }
      const res = r.data!;
      start({ ...base, verification: res.visit.verification, needsCode: res.needsCode, queued: false });
      if (res.codeRejected) setCodeError('That code does not match this shop. Check the sticker on this counter.');
      if (res.needsCode) return setPhase('code');
      nav('/visit');
    } catch (e) {
      // Nothing was created on the server, so forget the local visit too.
      clearActive();
      if (e instanceof ApiFailure && e.code === 'open_visit') {
        const open = await api.get<VisitDetail>(`/api/visits/${e.details?.visitId}`).catch(() => null);
        if (open) {
          start({ id: open.id, outletId: open.outletId, outletName: open.outletName, outletType: open.outletType, date: open.date, checkedInAt: open.checkedInAt, verification: open.verification, needsCode: false, queued: false });
          toast(`You already have a visit open at ${open.outletName}.`);
          return nav('/visit');
        }
      }
      setError(e instanceof Error ? e.message : 'Could not check in');
      setPhase('ready');
    }
  }

  async function confirm(c: string) {
    if (!visitId) return;
    setCodeError(null);
    try {
      const r = await api.post<CheckInResponse>(`/api/visits/${visitId}/code`, { code: c });
      if (r.codeRejected) return setCodeError('That code does not match this shop. Check the sticker on this counter.');
      const current = loadActive(user!.id);
      if (current) saveActive({ ...current, verification: r.visit.verification, needsCode: false });
      nav('/visit');
    } catch (e) {
      setCodeError(e instanceof Error ? e.message : 'Could not check the code');
    }
  }

  const onScan = (text: string) => {
    setScanning(false);
    const c = parseStickerCode(text, outlet.id);
    if (!c) return setCodeError('That QR is not this shop’s sticker.');
    setCode(c);
    if (phase === 'code') void confirm(c);
  };

  return (
    <>
      <Sheet title={phase === 'code' ? 'Which counter is this?' : `Check in at ${outlet.name}`} onClose={onClose} dismissable={phase === 'ready' || phase === 'code'}>
        {(phase === 'locating' || phase === 'sending') && (
          <div className="stack center" style={{ padding: '24px 0', alignItems: 'center' }}>
            <Spinner />
            <p className="muted">{phase === 'locating' ? 'Finding your location…' : 'Checking in…'}</p>
            {phase === 'locating' && (
              <button className="btn ghost sm" onClick={() => void checkIn(code || null, true)}>
                Skip location
              </button>
            )}
          </div>
        )}

        {phase === 'ready' && (
          <div className="stack">
            {error && <div className="banner bad">{error}</div>}
            {outlet.crowded ? (
              <>
                <div className="banner warn">
                  <span className="strong">{outlet.neighbours.length + 1} shops share this wall.</span> Scan the QR sticker at the counter, or type the code under it.
                </div>
                <CodeField code={code} onChange={setCode} error={codeError} onScan={canScan() ? () => setScanning(true) : undefined} />
              </>
            ) : (
              <p className="muted">We will read your phone’s location once, so your manager can see you were at the counter. We do not track you.</p>
            )}
            <button className="btn primary lg block" onClick={() => void checkIn(code || null)}>
              {outlet.crowded && !code ? 'Check in without the code' : 'Check in'}
            </button>
            <button className="btn ghost block" onClick={() => void checkIn(code || null, true)}>
              Check in without location
            </button>
          </div>
        )}

        {phase === 'code' && (
          <div className="stack">
            <div className="banner warn">
              Another shop is just as close to your location. Enter the code on the sticker at <span className="strong">{outlet.name}</span> so this visit lands on the right shop.
            </div>
            <CodeField code={code} onChange={setCode} error={codeError} onScan={canScan() ? () => setScanning(true) : undefined} />
            <button className="btn primary lg block" disabled={code.length < 4} onClick={() => void confirm(code)}>
              Confirm
            </button>
            <button className="btn ghost block" onClick={() => nav('/visit')}>
              Carry on without it
            </button>
            <p className="tiny muted center">Without the code your manager sees this visit as unconfirmed.</p>
          </div>
        )}
      </Sheet>
      {scanning && <Scanner onResult={onScan} onClose={() => setScanning(false)} />}
    </>
  );
}

export function CodeField({ code, onChange, error, onScan }: { code: string; onChange: (v: string) => void; error: string | null; onScan?: () => void }) {
  return (
    <div className="stack tight">
      <label className="label" htmlFor="code">
        Counter code
      </label>
      <input
        id="code"
        className="input code"
        value={code}
        onChange={(e) => onChange(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))}
        placeholder="K7QM29"
        inputMode="text"
        autoCapitalize="characters"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
      />
      {error && <div className="banner bad">{error}</div>}
      {onScan && (
        <button className="btn block" onClick={onScan}>
          <IconScan /> Scan the QR instead
        </button>
      )}
    </div>
  );
}
