import type { ReactNode } from 'react';
import { useStore } from '../lib/store';
import { fmtMoney, toBase, totalsIn, totalsOrder, type Totals } from '../lib/money';

/** The display currency chosen in Settings (INR by default). */
export const useBase = () => useStore(s => s.data.settings.currency || 'INR');

/** "~ ₹6,240" (or "~ $75" when the display currency is USD) for an amount in another currency,
 *  or '' when it is already in the display currency. For use inside text. */
export function useApproxInr() {
  const fx = useStore(s => s.data.fx);
  const base = useBase();
  return (amount: number | undefined, currency: string | undefined) =>
    amount != null && (currency ?? 'INR') !== base ? `~ ${fmtMoney(toBase(amount, currency ?? 'INR', fx, base), base)}` : '';
}

const SYM: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£' };
/**
 * Every amount in the app is drawn the same way: currency as a small prefix, the number at the
 * size of its surroundings. So "AED 10,265.51" and "₹6,407" look the same size side by side.
 */
export function MoneyText({ amount, currency = 'INR', decimals, compact }: { amount?: number; currency?: string; decimals?: number; compact?: boolean }) {
  if (amount == null || !Number.isFinite(amount)) return <span>—</span>;
  const neg = amount < 0 ? '−' : '';
  const a = Math.abs(amount);
  let num: string;
  if (currency === 'INR' && compact && a >= 1e5) num = a >= 1e7 ? `${(a / 1e7).toFixed(2)} Cr` : `${(a / 1e5).toFixed(2)} L`;
  else {
    const d = decimals ?? (currency === 'INR' ? 0 : Number.isInteger(a) ? 0 : 2);
    num = a.toLocaleString(currency === 'INR' ? 'en-IN' : 'en', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  const sym = SYM[currency];
  return (
    <span className="whitespace-nowrap">
      {neg}{sym ? <span>{sym}</span> : <span className="mr-[0.25em] align-[0.12em] text-[0.58em] font-semibold tracking-normal">{currency}</span>}{num}
    </span>
  );
}

/** An amount in its own currency, with its display-currency equivalent underneath when different. */
export function Amt({ amount, currency, suffix, inline, className }: { amount?: number; currency?: string; suffix?: ReactNode; inline?: boolean; className?: string }) {
  const approx = useApproxInr()(amount, currency);
  if (inline) return <span className={className}><MoneyText amount={amount} currency={currency} />{suffix}{approx && <span className="ml-1.5 text-[12px] font-medium text-[#6E675D]">({approx})</span>}</span>;
  return (
    <span className={`inline-flex flex-col items-end leading-tight ${className ?? ''}`}>
      <span><MoneyText amount={amount} currency={currency} />{suffix}</span>
      {approx && <span className="mt-0.5 font-sans text-[11.5px] font-semibold tracking-normal text-[#6E675D]">{approx}</span>}
    </span>
  );
}

/** A total kept in each item's own currency (whole units on summary tiles), "~ ₹…" underneath if foreign. */
export function TotalAmt({ totals, compact, sub, approxClass }: { totals: Totals; compact?: boolean; sub?: ReactNode; approxClass?: string }) {
  const fx = useStore(s => s.data.fx);
  const base = useBase();
  const parts = totalsOrder(totals, fx);
  const foreign = parts.some(([c]) => c !== base);
  if (!parts.length) return <span><MoneyText amount={0} currency={base} />{sub}</span>;
  return (
    <span className="inline-flex flex-col leading-none">
      <span><MoneyText amount={parts[0][1]} currency={parts[0][0]} decimals={0} compact={compact} />{sub}</span>
      {parts.slice(1).map(([c, v]) => <span key={c} className="mt-1 font-sans text-[12px] font-semibold tracking-normal">+ <MoneyText amount={v} currency={c} decimals={0} /></span>)}
      {foreign && <span className={`mt-1.5 font-sans text-[12px] font-semibold tracking-normal text-[#191714]/60 ${approxClass ?? ''}`}>~ {fmtMoney(totalsIn(totals, fx, base), base, { compact: true, decimals: 0 })}</span>}
    </span>
  );
}
