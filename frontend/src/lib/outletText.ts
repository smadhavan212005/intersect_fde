import type { OutletRow } from '@shared/types';
import { ago, moneyShort } from './format';

/** One line saying why this shop deserves attention, in words a BDM would use. */
export function reasonLine(o: OutletRow, today: string): string {
  if (o.status === 'Hold') return `On hold · last seen ${ago(o.lastSeen, today)}`;
  const seen = `last seen ${ago(o.lastSeen, today)}`;
  switch (o.state) {
    case 'quiet':
      return `Stopped ordering · was ${moneyShort(o.monthlyValue)} a month · ${seen}`;
    case 'declining':
      return `Down ${o.prevUnits - o.units} unit${o.prevUnits - o.units === 1 ? '' : 's'} on last month · ${seen}`;
    case 'growing':
      return `Growing · ${o.units} units last month · ${seen}`;
    case 'steady':
      return `${o.units} units last month · ${seen}`;
    default:
      return `No orders in six months · ${seen}`;
  }
}

export const needsAttention = (o: OutletRow) => o.state === 'quiet' || o.state === 'declining' || o.openFollowUps > 0;
