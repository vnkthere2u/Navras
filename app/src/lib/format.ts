export const inr = (n: number | undefined, opts: { compact?: boolean; decimals?: number } = {}) => {
  if (n == null || !Number.isFinite(n)) return '—';
  if (opts.compact && Math.abs(n) >= 1e5) {
    if (Math.abs(n) >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
    return `₹${(n / 1e5).toFixed(2)} L`;
  }
  return '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: opts.decimals ?? 0, minimumFractionDigits: opts.decimals ?? 0 });
};

export const pct = (n: number | undefined, d = 1) => (n == null || !Number.isFinite(n) ? '—' : `${n >= 0 ? '+' : ''}${(n * 100).toFixed(d)}%`);

export const todayIso = () => localIso(new Date());
export const localIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const addDays = (iso: string, n: number) => {
  const d = new Date(iso.slice(0, 10) + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return localIso(d);
};

export const daysUntil = (iso: string | undefined, from = todayIso()) => {
  if (!iso) return undefined;
  const a = new Date(from + 'T00:00:00').getTime();
  const b = new Date(iso.slice(0, 10) + 'T00:00:00').getTime();
  return Math.round((b - a) / 864e5);
};

export const relDay = (iso: string | undefined) => {
  const n = daysUntil(iso);
  if (n == null) return '';
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  if (n < 0) return `${-n} days ago`;
  if (n < 7) return `in ${n} days`;
  return shortDate(iso);
};

export const shortDate = (iso: string | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso.length <= 10 ? iso + 'T00:00:00' : iso);
  if (isNaN(+d)) return iso;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

export const longDate = (iso: string | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso.length <= 10 ? iso + 'T00:00:00' : iso);
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
};

/** "22:05" → "10:05 PM" (the app shows 12-hour times everywhere except flight times). */
export const ampm = (hhmm: string | undefined) => {
  const m = hhmm?.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return hhmm ?? '';
  const h = +m[1];
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
};

export const timeOf = (iso: string | undefined) => {
  if (!iso || iso.length <= 10) return '';
  // A moment (…Z / +05:30) is shown in this phone's time; a wall-clock value as written.
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(iso)) { const d = new Date(iso); return ampm(`${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`); }
  return ampm(iso.slice(11, 16));
};
/** Flight/train times exactly as printed on the ticket (24-hour). */
export const ticketTime = (iso: string | undefined) => (iso && iso.length > 10 ? iso.slice(11, 16) : '');

/** Next occurrence of an annual date (birthday) on/after today. Accepts YYYY-MM-DD or --MM-DD. */
export const nextAnnual = (date: string | undefined, from = todayIso()) => {
  if (!date) return undefined;
  const mmdd = date.slice(-5);
  const y = Number(from.slice(0, 4));
  const thisYear = `${y}-${mmdd}`;
  return thisYear >= from ? thisYear : `${y + 1}-${mmdd}`;
};

export const ageOn = (birth: string | undefined, on: string) => {
  if (!birth || birth.startsWith('--')) return undefined;
  return Number(on.slice(0, 4)) - Number(birth.slice(0, 4));
};

export const greeting = () => {
  const h = new Date().getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};
