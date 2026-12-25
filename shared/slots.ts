import type { SlotPart } from './types.js';

/** A visit slot is a window of the day, not a clock time: BDMs run late, and shops think in mornings and afternoons. */
export const SLOT_PARTS: { id: SlotPart; label: string; hours: string }[] = [
  { id: 'morning', label: 'Morning', hours: '10 am to 1 pm' },
  { id: 'afternoon', label: 'Afternoon', hours: '1 pm to 4 pm' },
  { id: 'evening', label: 'Evening', hours: '4 pm to 7 pm' },
];

export const slotPartLabel = (p: SlotPart) => SLOT_PARTS.find((s) => s.id === p)?.label ?? p;
export const slotPartHours = (p: SlotPart) => SLOT_PARTS.find((s) => s.id === p)?.hours ?? '';
