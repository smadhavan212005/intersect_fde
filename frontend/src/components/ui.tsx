import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { OutletRow, Tier, Trust, Verification } from '@shared/types';
import { TIER_LABEL, TRUST_LABEL, VERIFICATION_LABEL } from '@shared/labels';
import { IconAlert, IconCheck, IconShield, IconX } from './icons';
import { ShopArt } from './art';
import type { ShopConfirmation, SlotInfo } from '@shared/types';
import { slotPartLabel } from '@shared/slots';
import { TRUST_STAMP } from '@shared/labels';

export const Spinner = () => <span className="spinner" role="status" aria-label="Loading" />;

export function Loading({ rows = 3 }: { rows?: number }) {
  return (
    <div className="stack" aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton" />
      ))}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <ShopArt className="art" />
      <h3>{title}</h3>
      {children && <p className="small">{children}</p>}
      {action && <div style={{ marginTop: 16 }}>{action}</div>}
    </div>
  );
}

export function ErrorBox({ error, retry }: { error: unknown; retry?: () => void }) {
  const message = error instanceof Error ? error.message : 'Something went wrong';
  return (
    <div className="banner bad stack tight" role="alert">
      <span className="strong">{message}</span>
      {retry && (
        <button className="btn sm" onClick={retry} style={{ alignSelf: 'flex-start' }}>
          Try again
        </button>
      )}
    </div>
  );
}

export function TierBadge({ tier, long }: { tier: Tier; long?: boolean }) {
  return <span className={`badge tier-${tier}`}>{long ? TIER_LABEL[tier] : tier === 'N' ? 'No billing' : `Tier ${tier}`}</span>;
}

const trustIcon = { strong: <IconShield />, partial: <IconCheck />, weak: <IconAlert /> } as const;

export function TrustBadge({ trust, verification, short }: { trust: Trust; verification?: Verification; short?: boolean }) {
  const text = short || !verification ? TRUST_LABEL[trust] : VERIFICATION_LABEL[verification];
  return (
    <span className={`badge ${trust}-trust`} title={verification ? VERIFICATION_LABEL[verification] : undefined}>
      {trustIcon[trust]}
      {text}
    </span>
  );
}

/** A rubber-stamp mark for how far a visit can be believed. */
export function Stamp({ trust, large, thunk }: { trust: Trust; large?: boolean; thunk?: boolean }) {
  return <span className={`stamp ${trust}-trust ${large ? 'lg' : ''} ${thunk ? 'thunk' : ''}`}>{TRUST_STAMP[trust]}</span>;
}

/** What the shop itself said about a visit. Its word outranks the BDM's phone. */
export function ShopSays({ answer }: { answer: ShopConfirmation | null }) {
  if (answer === 'yes') return <span className="badge good"><IconCheck /> Shop confirmed</span>;
  if (answer === 'no') return <span className="badge bad"><IconAlert /> Shop says no visit</span>;
  if (answer === 'pending') return <span className="badge">Waiting for the shop</span>;
  return null;
}

/** Where a requested visit time stands. */
export function SlotBadge({ slot }: { slot: Pick<SlotInfo, 'status' | 'part'> | null }) {
  if (!slot) return null;
  const part = slotPartLabel(slot.part).toLowerCase();
  switch (slot.status) {
    case 'confirmed':
      return <span className="badge good"><IconCheck /> Shop agreed · {part}</span>;
    case 'requested':
      return <span className="badge warn">Asked · {part} · waiting</span>;
    case 'declined':
      return <span className="badge bad">Shop can’t do {part}</span>;
    default:
      return null;
  }
}

export function StatusBadge({ outlet }: { outlet: Pick<OutletRow, 'status'> }) {
  if (outlet.status === 'Active') return null;
  const cls = outlet.status === 'Hold' ? 'bad' : outlet.status === 'Unknown' ? '' : 'warn';
  return <span className={`badge ${cls}`}>{outlet.status === 'Unknown' ? 'Status unknown' : outlet.status}</span>;
}

/* ---------- bottom sheet ---------- */

export function Sheet({ title, onClose, children, dismissable = true }: { title: string; onClose: () => void; children: ReactNode; dismissable?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && dismissable && onClose();
    document.addEventListener('keydown', key);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', key);
      document.body.style.overflow = '';
      prev?.focus?.();
    };
  }, [onClose, dismissable]);
  return (
    <div className="scrim" onClick={(e) => e.target === e.currentTarget && dismissable && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={ref} tabIndex={-1}>
        <div className="grab" />
        <div className="row between" style={{ marginBottom: 12 }}>
          <h2>{title}</h2>
          {dismissable && (
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <IconX />
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

/* ---------- toasts ---------- */

interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'bad';
}
const ToastCtx = createContext<(text: string, kind?: 'info' | 'bad') => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind: 'info' | 'bad' = 'info') => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs.slice(-2), { id, text, kind }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), kind === 'bad' ? 6000 : 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind === 'bad' ? 'bad' : ''}`}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------- small helpers ---------- */

export function Delta({ now, prev }: { now: number; prev: number }) {
  const d = now - prev;
  if (d === 0) return <span className="muted">same as last month</span>;
  return (
    <span className={`delta ${d > 0 ? 'up' : 'down'}`}>
      {d > 0 ? '▲' : '▼'} {Math.abs(d)} {Math.abs(d) === 1 ? 'unit' : 'units'} {d > 0 ? 'up' : 'down'}
    </span>
  );
}

export function useOnline(): boolean {
  const [on, setOn] = useState(navigator.onLine);
  useEffect(() => {
    const a = () => setOn(true);
    const b = () => setOn(false);
    window.addEventListener('online', a);
    window.addEventListener('offline', b);
    return () => {
      window.removeEventListener('online', a);
      window.removeEventListener('offline', b);
    };
  }, []);
  return on;
}
