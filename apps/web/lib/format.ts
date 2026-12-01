const TZ = 'Asia/Dhaka';

export function fmtDate(d: string | Date | null | undefined, opts: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric' }, locale = 'en-GB') {
  if (!d) return '—';
  return new Intl.DateTimeFormat(locale, { timeZone: TZ, ...opts }).format(new Date(d));
}
export const fmtDateTime = (d: string | Date | null | undefined, locale = 'en-GB') => fmtDate(d, { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }, locale);
export const fmtTime = (d: string | Date, locale = 'en-GB') => fmtDate(d, { hour: 'numeric', minute: '2-digit', hour12: true }, locale);
export function timeAgo(d: string | Date) {
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
export const overs = (balls: number, bpo = 6) => `${Math.floor(balls / bpo)}.${balls % bpo}`;
export const n = (v: number | null | undefined, digits = 2) => (v === null || v === undefined || Number.isNaN(v) ? '—' : Number.isInteger(v) ? String(v) : v.toFixed(digits));
export const titleCase = (s: string | null | undefined) => (s ? s.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : '');
export const toBnDigits = (s: string) => s.replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);
/** Value for <input type="datetime-local"> in Dhaka time. */
export function toLocalInput(d: Date) {
  const p = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(d);
  return p.replace(' ', 'T');
}
/** Parse a datetime-local value as Asia/Dhaka (UTC+6, no DST). */
export const fromLocalInput = (v: string) => new Date(`${v}:00+06:00`).toISOString();
