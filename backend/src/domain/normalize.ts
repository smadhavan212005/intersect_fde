/**
 * Cleaning for the messy source files. Every rule here exists because the
 * attached CSVs contain the variant it handles (see docs/DATA-AUDIT.md).
 */

const TOWN_ALIASES: Record<string, string> = {
  mdu: 'madurai',
  madras: 'chennai',
  cbe: 'coimbatore',
  nellai: 'tirunelveli',
  tiruppur: 'tirupur',
  tanjore: 'thanjavur',
  tiruchirappalli: 'trichy',
  trichirappalli: 'trichy',
};

/** Lower-case canonical key for a town name, resolving the known aliases. */
export function townKey(raw: string): string {
  const k = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  return TOWN_ALIASES[k] ?? k;
}

export type OutletStatus = 'Active' | 'Dormant' | 'Hold' | 'Inactive' | 'Unknown';

export function normalizeStatus(raw: string): OutletStatus {
  switch (raw.trim().toLowerCase()) {
    case 'active':
      return 'Active';
    case 'dormant':
      return 'Dormant';
    case 'hold':
      return 'Hold';
    case 'inactive':
      return 'Inactive';
    default:
      return 'Unknown';
  }
}

/** Credit days as a number. COD is 0. Blank or unreadable is null (unknown). */
export function normalizeCreditDays(raw: string): number | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (s === 'cod') return 0;
  const m = s.match(/^(\d{1,3})(\s*days?)?$/);
  return m ? Number(m[1]) : null;
}

/** Indian mobile as '+91XXXXXXXXXX', or null when it is not a usable number. */
export function normalizePhone(raw: string): string | null {
  let d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? `+91${d}` : null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const pad = (n: number) => String(n).padStart(2, '0');

function valid(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const iso = `${y}-${pad(m)}-${pad(d)}`;
  return new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) === iso ? iso : null;
}

/**
 * Dates arrive as 31/12/2025, 2025-12-31 and 31-Dec-25. Slash dates are read as
 * day/month/year, which is how every unambiguous row in the files behaves.
 */
export function parseDate(raw: string): string | null {
  const s = raw.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return valid(Number(m[1]), Number(m[2]), Number(m[3]));
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return valid(Number(m[3]), Number(m[2]), Number(m[1]));
  m = s.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{2}|\d{4})$/);
  if (m) {
    const mi = MONTHS.indexOf(m[2]!.toLowerCase());
    if (mi < 0) return null;
    const y = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return valid(y, mi + 1, Number(m[1]));
  }
  return null;
}

export type Purpose = 'Routine' | 'Follow-up' | 'Collection' | 'Order' | 'Complaint' | 'Stock check' | 'Onboarding' | 'Not recorded';

export function normalizePurpose(raw: string): Purpose {
  const s = raw.trim().toLowerCase();
  if (!s) return 'Not recorded';
  if (s.startsWith('routine')) return 'Routine';
  if (s.replace(/[\s-]/g, '') === 'followup') return 'Follow-up';
  if (s.startsWith('collection')) return 'Collection';
  if (s.startsWith('order')) return 'Order';
  if (s.startsWith('complaint')) return 'Complaint';
  if (s.startsWith('stock')) return 'Stock check';
  if (s.includes('onboarding')) return 'Onboarding';
  return 'Not recorded';
}

/** 'HH:MM' or null. */
export function normalizeTime(raw: string): string | null {
  const m = raw.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? `${pad(h)}:${pad(min)}` : null;
}

export function toIntOrNull(raw: string): number | null {
  const s = raw.trim();
  if (!/^-?\d+$/.test(s)) return null;
  return Number(s);
}
