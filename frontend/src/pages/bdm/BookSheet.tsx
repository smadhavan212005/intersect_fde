import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { SLOT_PARTS } from '@shared/slots';
import type { OutletDetail, SlotPart } from '@shared/types';
import { sendOrQueue } from '../../api/queue';
import { useAuth } from '../../lib/auth';
import { addDays, dayNum, dayShort } from '../../lib/format';
import { Sheet, useToast } from '../../components/ui';

/** Ask a shop for a visit window. One screen, two choices. The shop answers on its own screen. */
export default function BookSheet({ outlet, onClose }: { outlet: OutletDetail; onClose: () => void }) {
  const { today } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const [date, setDate] = useState(outlet.slot && outlet.slot.status === 'declined' ? addDays(outlet.slot.date, 1) : days[1]!);
  const [part, setPart] = useState<SlotPart>('morning');
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    try {
      const r = await sendOrQueue({ method: 'POST', path: '/api/slots', body: { id: crypto.randomUUID(), outletId: outlet.id, date, part }, label: `Visit request to ${outlet.name}` });
      toast(r.queued ? 'Saved on this phone. It goes when you have signal.' : `Asked ${outlet.name}. Their answer will show here.`);
      void qc.invalidateQueries({ queryKey: ['outlet', outlet.id] });
      void qc.invalidateQueries({ queryKey: ['week'] });
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not send the request', 'bad');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title={`Ask ${outlet.name} for a visit`} onClose={onClose}>
      <div className="stack loose">
        <div className="stack tight">
          <span className="label">Which day</span>
          <div className="week">
            {days.map((d) => (
              <button key={d} className={`day ${d === date ? 'on' : ''} ${d === today ? 'today' : ''}`} onClick={() => setDate(d)} aria-pressed={d === date}>
                <div className="dow">{d === today ? 'Today' : dayShort(d)}</div>
                <div className="dom">{dayNum(d)}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="stack tight">
          <span className="label">What time of day</span>
          <div className="stack tight">
            {SLOT_PARTS.map((p) => (
              <button key={p.id} className={`person ${part === p.id ? 'on' : ''}`} onClick={() => setPart(p.id)} aria-pressed={part === p.id}>
                <span className="grow">
                  <span className="strong">{p.label}</span>
                  <br />
                  <span className="muted small">{p.hours}</span>
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="stack tight">
          <button className="btn primary lg block" disabled={busy} onClick={() => void send()}>
            {busy ? 'Sending…' : 'Ask the shop'}
          </button>
          <p className="tiny muted center">The shop gets a yes-or-no question. This also puts them on your plan for that day.</p>
        </div>
      </div>
    </Sheet>
  );
}
