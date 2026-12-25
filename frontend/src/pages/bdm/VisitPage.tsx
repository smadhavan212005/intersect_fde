import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CHECKLISTS, NOT_MET_REASONS, checklistFor, type ChecklistStep } from '@shared/checklists';
import type { CompleteRequest, NotMetReason, CheckInResponse } from '@shared/types';
import { VERIFICATION_LABEL } from '@shared/labels';
import { api } from '../../api/client';
import { useOutlet, useWeek } from '../../api/hooks';
import { sendOrQueue } from '../../api/queue';
import { useAuth } from '../../lib/auth';
import { addDays, dateShort, istHm12, money } from '../../lib/format';
import { clearActive, saveActive, stepsCovered, toSteps, useActiveVisit, type ActiveVisit, type Draft, type Mark } from '../../lib/visitStore';
import { canScan, parseStickerCode } from '../../lib/device';
import { trustOf } from '@shared/trust';
import { Performance } from '../../components/Performance';
import { Scanner } from '../../components/Scanner';
import { Loading, Sheet, TrustBadge, useToast } from '../../components/ui';
import { IconCheck, IconClock, IconX } from '../../components/icons';
import { CodeField } from './CheckInSheet';

const DUE_PRESETS = [
  { days: 2, label: '2 days' },
  { days: 7, label: 'A week' },
  { days: 14, label: '2 weeks' },
];

export default function VisitPage() {
  const { user, today } = useAuth();
  const active = useActiveVisit(user!.id);
  const [finished, setFinished] = useState<Summary | null>(null);

  if (finished) return <Done summary={finished} today={today} />;
  if (!active) return <Navigate to="/" replace />;
  return <Visit active={active} onFinished={setFinished} />;
}

interface Summary {
  outletName: string;
  queued: boolean;
  notMet: boolean;
  covered: number;
  collected: number;
  units: number;
  promises: number;
  outletId: string;
}

function Visit({ active, onFinished }: { active: ActiveVisit; onFinished: (s: Summary) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const outlet = useOutlet(active.outletId);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [missed, setMissed] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const elapsed = useElapsed(active.checkedInAt);
  const d = active.draft;
  const checklist = outlet.data?.checklist ?? checklistFor(active.outletType) ?? CHECKLISTS['General Trade'];

  const patch = (fn: (draft: Draft) => void) => {
    const next = structuredClone(active);
    fn(next.draft);
    saveActive(next);
  };

  async function submit(body: CompleteRequest, summary: Omit<Summary, 'queued' | 'outletName' | 'outletId'>) {
    setBusy(true);
    setFailure(null);
    try {
      const r = await sendOrQueue({ method: 'POST', path: `/api/visits/${active.id}/complete`, body, label: `Visit at ${active.outletName}` });
      clearActive();
      void qc.invalidateQueries();
      onFinished({ ...summary, queued: r.queued, outletName: active.outletName, outletId: active.outletId });
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Could not save the visit');
    } finally {
      setBusy(false);
    }
  }

  const finish = () => {
    const steps = toSteps(d, active.date);
    const promises = steps.help.actions.length + (steps.collect.status === 'promised' ? 1 : 0) + (steps.order.status === 'promised' ? 1 : 0);
    return submit(
      { at: new Date().toISOString(), result: 'met', steps, note: d.note.trim() || undefined },
      { notMet: false, covered: stepsCovered(d), collected: steps.collect.amount ?? 0, units: steps.order.units ?? 0, promises },
    );
  };

  const notMet = (reason: NotMetReason, days: number) =>
    submit(
      { at: new Date().toISOString(), result: 'not_met', notMetReason: reason, revisitDate: addDays(active.date, days) },
      { notMet: true, covered: 0, collected: 0, units: 0, promises: 1 },
    );

  const covered = stepsCovered(d);
  const keys = ['review', 'blockers', 'help', 'collect', 'order'] as const;

  return (
    <>
      <div className="screen stack narrow" style={{ paddingBottom: 130 }}>
        <div className="row top">
          <div className="grow">
            <p className="muted small row gap-sm">
              <IconClock width={14} height={14} /> Started {istHm12(active.checkedInAt)} · {elapsed}
            </p>
            <h1>{active.outletName}</h1>
            <p className="muted small">{active.outletType}</p>
          </div>
          <button className="btn sm" onClick={() => setMissed(true)}>
            Couldn’t meet
          </button>
        </div>

        <Evidence active={active} onCode={() => setCodeOpen(true)} />

        {failure && (
          <div className="banner bad stack tight" role="alert">
            <span className="strong">{failure}</span>
            <div className="row">
              <button className="btn sm" onClick={() => void finish()}>
                Try again
              </button>
              <button
                className="btn sm danger"
                onClick={() => {
                  if (confirm('Discard this visit? Nothing will be recorded.')) clearActive();
                }}
              >
                Discard visit
              </button>
            </div>
          </div>
        )}

        {outlet.data && outlet.data.commitments.length > 0 && (
          <section className="card flat">
            <div className="card-title">From last time</div>
            <div className="divide">
              {outlet.data.commitments.map((c) => (
                <div key={c.id} className="item">
                  <div className="grow">
                    <div className="title">{c.text}</div>
                    <div className={`meta ${c.overdue ? 'delta down' : ''}`}>{c.overdue ? 'Overdue · ' : 'Due '}{dateShort(c.dueDate)}</div>
                  </div>
                  <button
                    className="btn sm"
                    onClick={async () => {
                      await sendOrQueue({ method: 'PATCH', path: `/api/follow-ups/${c.id}`, body: { status: 'done' }, label: 'Follow-up' }).catch(() => toast('Could not update', 'bad'));
                      void qc.invalidateQueries({ queryKey: ['outlet', active.outletId] });
                    }}
                  >
                    Done
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {checklist.steps.map((s, i) => {
          const key = keys[i]!;
          return (
            <StepCard key={s.key} n={i + 1} step={s} mark={d[key].mark} onMark={(m) => patch((x) => void (x[key].mark = m))}>
              {s.key === 'review' && (
                <div className="stack">
                  {outlet.data ? <Performance months={outlet.data.months} compact /> : <Loading rows={1} />}
                  <button className={`btn block ${d.review.mark === 'done' ? 'good' : ''}`} onClick={() => patch((x) => void (x.review.mark = x.review.mark === 'done' ? 'open' : 'done'))}>
                    {d.review.mark === 'done' ? <><IconCheck /> Went through it with the owner</> : 'We went through it'}
                  </button>
                </div>
              )}

              {s.key === 'blockers' && (
                <div className="stack">
                  <div className="chips">
                    {s.options!.map((o) => (
                      <button
                        key={o.id}
                        className={`chip ${d.blockers.reasons.includes(o.id) ? 'on' : ''}`}
                        aria-pressed={d.blockers.reasons.includes(o.id)}
                        onClick={() =>
                          patch((x) => {
                            const has = x.blockers.reasons.includes(o.id);
                            x.blockers.reasons = has ? x.blockers.reasons.filter((r) => r !== o.id) : [...x.blockers.reasons, o.id];
                            x.blockers.none = false;
                            x.blockers.mark = x.blockers.reasons.length ? 'done' : 'open';
                          })
                        }
                      >
                        {o.label}
                      </button>
                    ))}
                    <button
                      className={`chip ${d.blockers.none ? 'on' : ''}`}
                      aria-pressed={d.blockers.none}
                      onClick={() =>
                        patch((x) => {
                          x.blockers.none = !x.blockers.none;
                          x.blockers.reasons = [];
                          x.blockers.mark = x.blockers.none ? 'done' : 'open';
                        })
                      }
                    >
                      Nothing, doing well
                    </button>
                  </div>
                </div>
              )}

              {s.key === 'help' && (
                <div className="stack">
                  <div className="chips">
                    {s.options!.map((o) => (
                      <button
                        key={o.id}
                        className={`chip ${d.help.actions.includes(o.id) ? 'on' : ''}`}
                        aria-pressed={d.help.actions.includes(o.id)}
                        onClick={() =>
                          patch((x) => {
                            const has = x.help.actions.includes(o.id);
                            x.help.actions = has ? x.help.actions.filter((r) => r !== o.id) : [...x.help.actions, o.id];
                            x.help.mark = x.help.actions.length ? 'done' : 'open';
                          })
                        }
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                  {d.help.actions.length > 0 && (
                    <div className="stack tight">
                      <span className="label">We will do this within</span>
                      <div className="chips">
                        {DUE_PRESETS.map((p) => (
                          <button key={p.days} className={`chip sm ${d.help.dueInDays === p.days ? 'on' : ''}`} onClick={() => patch((x) => void (x.help.dueInDays = p.days))}>
                            {p.label}
                          </button>
                        ))}
                      </div>
                      <p className="tiny muted">It becomes a promise you will see next time. Due {dateShort(addDays(active.date, d.help.dueInDays))}.</p>
                    </div>
                  )}
                </div>
              )}

              {s.key === 'collect' && (
                <div className="stack">
                  <div className="seg" role="group" aria-label="Collection">
                    {(
                      [
                        ['collected', 'Collected'],
                        ['nothing_due', 'Nothing due'],
                        ['promised', 'Promised'],
                      ] as const
                    ).map(([v, label]) => (
                      <button key={v} className={d.collect.status === v ? 'on' : ''} onClick={() => patch((x) => { x.collect.status = v; x.collect.mark = 'done'; })}>
                        {label}
                      </button>
                    ))}
                  </div>
                  {d.collect.status === 'collected' && (
                    <div className="field">
                      <label htmlFor="amt">Amount collected</label>
                      <input id="amt" className="input big" inputMode="numeric" placeholder="₹ 0" value={d.collect.amount} onChange={(e) => patch((x) => void (x.collect.amount = e.target.value.replace(/[^\d]/g, '').slice(0, 9)))} />
                      {Number(d.collect.amount) > 0 && <span className="small muted">{money(Number(d.collect.amount))}</span>}
                    </div>
                  )}
                  {d.collect.status === 'promised' && <DatePicker label="Owner will pay by" value={d.collect.promisedInDays} base={active.date} onChange={(n) => patch((x) => void (x.collect.promisedInDays = n))} />}
                </div>
              )}

              {s.key === 'order' && (
                <div className="stack">
                  <div className="seg" role="group" aria-label="Order">
                    {(
                      [
                        ['placed', 'Order placed'],
                        ['promised', 'Promised'],
                        ['none', 'No order'],
                      ] as const
                    ).map(([v, label]) => (
                      <button key={v} className={d.order.status === v ? 'on' : ''} onClick={() => patch((x) => { x.order.status = v; x.order.mark = 'done'; })}>
                        {label}
                      </button>
                    ))}
                  </div>
                  {d.order.status === 'placed' && (
                    <div className="row between">
                      <span className="label">Units ordered</span>
                      <div className="stepper">
                        <button className="icon-btn" aria-label="Fewer" onClick={() => patch((x) => void (x.order.units = Math.max(1, x.order.units - 1)))}>
                          −
                        </button>
                        <span className="val num">{d.order.units}</span>
                        <button className="icon-btn" aria-label="More" onClick={() => patch((x) => void (x.order.units = Math.min(999, x.order.units + 1)))}>
                          +
                        </button>
                      </div>
                    </div>
                  )}
                  {d.order.status === 'promised' && <DatePicker label="Owner will order by" value={d.order.expectedInDays} base={active.date} onChange={(n) => patch((x) => void (x.order.expectedInDays = n))} />}
                </div>
              )}
            </StepCard>
          );
        })}

        <div className="field">
          <label htmlFor="note">Anything to remember? (optional)</label>
          <textarea id="note" className="textarea" maxLength={500} placeholder="e.g. wants the new display before Diwali" value={d.note} onChange={(e) => patch((x) => void (x.note = e.target.value))} />
        </div>
      </div>

      <div className="footbar">
        <div className="inner">
          <button className="btn primary lg block" disabled={busy} onClick={() => void finish()}>
            {busy ? 'Saving…' : `Finish visit · ${covered} of 5 covered`}
          </button>
        </div>
      </div>

      {missed && (
        <Sheet title="Couldn’t meet the owner" onClose={() => setMissed(false)}>
          <div className="stack">
            <p className="muted">Why? Then we will remind you to try again.</p>
            {NOT_MET_REASONS.map((r) => (
              <button key={r.id} className="btn block" disabled={busy} onClick={() => void notMet(r.id as NotMetReason, r.id === 'closed' ? 1 : 2)}>
                {r.label}
              </button>
            ))}
          </div>
        </Sheet>
      )}

      {codeOpen && <CodeSheet active={active} onClose={() => setCodeOpen(false)} />}
    </>
  );
}

function Evidence({ active, onCode }: { active: ActiveVisit; onCode: () => void }) {
  if (active.queued)
    return <div className="banner">Checked in on this phone. We will confirm it when you have signal.</div>;
  if (!active.verification) return null;
  const trust = trustOf(active.verification);
  return (
    <div className={`banner ${trust === 'strong' ? 'good' : trust === 'partial' ? '' : 'warn'} row`}>
      <div className="grow">
        <TrustBadge trust={trust} verification={active.verification} />
        {active.needsCode && <div className="small" style={{ marginTop: 4 }}>Shops share this wall. A code from the counter sticker settles it.</div>}
        {!active.needsCode && trust === 'weak' && active.verification !== 'ambiguous' && (
          <div className="small" style={{ marginTop: 4 }}>{VERIFICATION_LABEL[active.verification]}. The visit is saved. Your manager will see this.</div>
        )}
      </div>
      {active.needsCode && (
        <button className="btn sm primary" onClick={onCode}>
          Enter code
        </button>
      )}
    </div>
  );
}

function CodeSheet({ active, onClose }: { active: ActiveVisit; onClose: () => void }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [scan, setScan] = useState(false);

  async function confirm(c: string) {
    setError(null);
    try {
      const r = await api.post<CheckInResponse>(`/api/visits/${active.id}/code`, { code: c });
      if (r.codeRejected) return setError('That code does not match this shop. Check the sticker on this counter.');
      saveActive({ ...active, verification: r.visit.verification, needsCode: false });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not check the code');
    }
  }
  return (
    <>
      <Sheet title="Counter code" onClose={onClose}>
        <div className="stack">
          <CodeField code={code} onChange={setCode} error={error} onScan={canScan() ? () => setScan(true) : undefined} />
          <button className="btn primary lg block" disabled={code.length < 4} onClick={() => void confirm(code)}>
            Confirm
          </button>
        </div>
      </Sheet>
      {scan && (
        <Scanner
          onClose={() => setScan(false)}
          onResult={(t) => {
            setScan(false);
            const c = parseStickerCode(t, active.outletId);
            if (c) void confirm(c);
            else setError('That QR is not this shop’s sticker.');
          }}
        />
      )}
    </>
  );
}

function StepCard({ n, step, mark, onMark, children }: { n: number; step: ChecklistStep; mark: Mark; onMark: (m: Mark) => void; children: ReactNode }) {
  return (
    <section className={`step ${mark === 'done' ? 'done' : mark === 'skipped' ? 'skipped' : ''}`}>
      <header>
        <span className="stepno">{mark === 'done' ? <IconCheck width={16} height={16} /> : mark === 'skipped' ? <IconX width={16} height={16} /> : n}</span>
        <div className="grow">
          <h3>{step.title}</h3>
        </div>
        {mark === 'skipped' ? (
          <button className="btn ghost sm" onClick={() => onMark('open')}>
            Undo skip
          </button>
        ) : (
          <button className="btn ghost sm" style={{ color: 'var(--muted)' }} onClick={() => onMark('skipped')}>
            Skip
          </button>
        )}
      </header>
      {mark !== 'skipped' && (
        <div className="body stack">
          <div>
            <p className="prompt">{step.prompt}</p>
            {step.hint && <p className="small muted">{step.hint}</p>}
          </div>
          {children}
        </div>
      )}
    </section>
  );
}

function DatePicker({ label, value, base, onChange }: { label: string; value: number; base: string; onChange: (n: number) => void }) {
  return (
    <div className="stack tight">
      <span className="label">{label}</span>
      <div className="chips">
        {[
          { days: 1, label: 'Tomorrow' },
          { days: 3, label: '3 days' },
          { days: 5, label: '5 days' },
          { days: 7, label: 'A week' },
          { days: 14, label: '2 weeks' },
        ].map((p) => (
          <button key={p.days} className={`chip sm ${value === p.days ? 'on' : ''}`} onClick={() => onChange(p.days)}>
            {p.label}
          </button>
        ))}
      </div>
      <p className="tiny muted">{dateShort(addDays(base, value))}</p>
    </div>
  );
}

function useElapsed(since: string): string {
  const calc = () => Math.max(0, Math.round((Date.now() - Date.parse(since)) / 60_000));
  const [m, setM] = useState(calc);
  useEffect(() => {
    const t = setInterval(() => setM(calc()), 20_000);
    return () => clearInterval(t);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

function Done({ summary, today }: { summary: Summary; today: string }) {
  const nav = useNavigate();
  const week = useWeek(today);
  const next = week.data?.days.find((d) => d.date === today)?.stops.find((s) => s.state === 'planned' && s.outlet.id !== summary.outletId);
  return (
    <div className="screen stack loose narrow" style={{ paddingTop: 48 }}>
      <div className="stack center" style={{ alignItems: 'center' }}>
        <span className={`stamp lg thunk ${summary.queued ? 'partial-trust' : 'strong-trust'}`}>{summary.queued ? 'On this phone' : 'Saved'}</span>
        <h1 style={{ marginTop: 14 }}>{summary.queued ? 'Saved on this phone' : 'Visit saved'}</h1>
        <p className="muted">{summary.queued ? 'It will send as soon as you have signal. Nothing is lost.' : `${summary.outletName}. We will ask the shop to confirm you came.`}</p>
      </div>

      {!summary.notMet && (
        <div className="card stack tight">
          <Line label="Covered" value={`${summary.covered} of 5`} />
          {summary.collected > 0 && <Line label="Collected" value={money(summary.collected)} />}
          {summary.units > 0 && <Line label="Order" value={`${summary.units} unit${summary.units === 1 ? '' : 's'}`} />}
          {summary.promises > 0 && <Line label="Promises to follow up" value={String(summary.promises)} />}
        </div>
      )}
      {summary.notMet && <div className="banner">We will remind you to try {summary.outletName} again.</div>}

      <div className="stack tight">
        {next ? (
          <Link to={`/shops/${next.outlet.id}`} className="btn primary lg block">
            Next stop: {next.outlet.name}
          </Link>
        ) : null}
        <button className={`btn lg block ${next ? '' : 'primary'}`} onClick={() => nav('/', { replace: true })}>
          Back to my beat
        </button>
      </div>
    </div>
  );
}

const Line = ({ label, value }: { label: string; value: string }) => (
  <div className="row between">
    <span className="muted">{label}</span>
    <span className="strong num">{value}</span>
  </div>
);
