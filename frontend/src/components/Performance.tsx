import type { MonthPoint } from '@shared/types';
import { money, moneyShort, monthName } from '../lib/format';
import { Delta } from './ui';

/** This month against last, then six months at a glance. These are purchases from us, not retail sales. */
export function Performance({ months, compact }: { months: MonthPoint[]; compact?: boolean }) {
  if (months.length < 2) return null;
  const now = months[months.length - 1]!;
  const prev = months[months.length - 2]!;
  const max = Math.max(1, ...months.map((m) => m.units));
  return (
    <div className="stack">
      <div className="compare">
        <div>
          <div className="muted small">{monthName(now.month)} (latest)</div>
          <div className="big num">
            {now.units} <span className="small muted">units</span>
          </div>
          <div className="small num">{money(now.value)}</div>
        </div>
        <div>
          <div className="muted small">{monthName(prev.month)}</div>
          <div className="big num">
            {prev.units} <span className="small muted">units</span>
          </div>
          <div className="small num">{money(prev.value)}</div>
        </div>
      </div>
      <div className="small">
        <Delta now={now.units} prev={prev.units} />
        {prev.value !== now.value && (
          <span className="muted">
            {' '}
            · value {now.value >= prev.value ? 'up' : 'down'} {moneyShort(Math.abs(now.value - prev.value))}
          </span>
        )}
      </div>
      {!compact && (
        <div className="bars" role="img" aria-label={`Units by month: ${months.map((m) => `${monthName(m.month)} ${m.units}`).join(', ')}`}>
          {months.map((m, i) => (
            <div key={m.month} className={`col ${i === months.length - 1 ? 'now' : ''}`}>
              <span className="v">{m.units}</span>
              <div className="bar" style={{ height: `${Math.max(4, (m.units / max) * 56)}px` }} />
              <span className="m">{monthName(m.month)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
