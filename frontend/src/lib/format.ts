const inr = new Intl.NumberFormat('en-IN');

export const money = (n: number) => `₹${inr.format(Math.round(n))}`;

/** ₹4.2L, ₹380k, ₹950. For tight spaces. */
export function moneyShort(n: number): string {
  if (n >= 10_000_000) return `₹${(n / 10_000_000).toFixed(1)}Cr`;
  if (n >= 100_000) return `₹${(n / 100_000).toFixed(1)}L`;
  if (n >= 1000) return `₹${Math.round(n / 1000)}k`;
  return `₹${Math.round(n)}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const utc = (d: string) => new Date(`${d}T00:00:00Z`);

export const monthName = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1] ?? ym;
export const dayShort = (d: string) => DAYS[utc(d).getUTCDay()]!;
export const dayNum = (d: string) => String(Number(d.slice(8, 10)));
export const dateShort = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;

export function dateLong(d: string, today: string): string {
  if (d === today) return 'Today';
  if (d === addDays(today, 1)) return 'Tomorrow';
  if (d === addDays(today, -1)) return 'Yesterday';
  return `${dayShort(d)} ${dateShort(d)}`;
}

export function addDays(d: string, n: number): string {
  return new Date(utc(d).getTime() + n * 86_400_000).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((utc(to).getTime() - utc(from).getTime()) / 86_400_000);
}

export function ago(date: string | null, today: string): string {
  if (!date) return 'never';
  const n = daysBetween(date, today);
  if (n <= 0) return 'today';
  if (n === 1) return 'yesterday';
  if (n < 14) return `${n} days ago`;
  if (n < 60) return `${Math.round(n / 7)} weeks ago`;
  return `${Math.round(n / 30)} months ago`;
}

/** India date for any instant. */
export function istDate(at: Date = new Date()): string {
  return new Date(at.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
}

export function istTime(iso: string): string {
  return new Date(Date.parse(iso) + 5.5 * 3_600_000).toISOString().slice(11, 16);
}

export function istHm12(iso: string): string {
  const [h, m] = istTime(iso).split(':').map(Number) as [number, number];
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

export function greeting(): string {
  const h = Number(istTime(new Date().toISOString()).slice(0, 2));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export function creditLabel(days: number | null): string {
  return days === null ? 'Not recorded' : days === 0 ? 'Cash on delivery' : `${days} days credit`;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export const pct = (n: number) => `${Math.round(n * 100)}%`;

export function minsLabel(mins: number | null): string {
  if (mins === null) return '—';
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

export const mapsLink = (lat: number, lon: number) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`;
export const whatsappLink = (phone: string) => `https://wa.me/${phone.replace(/\D/g, '')}`;

export function weekdayRange(start: string): string {
  return `${dateShort(start)} – ${dateShort(addDays(start, 6))}`;
}

/** Monday of the week containing `d`. */
export function weekStartOf(d: string): string {
  const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
  return addDays(d, -((dow + 6) % 7));
}
