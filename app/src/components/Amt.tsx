import type { ReactNode } from 'react';
import { useStore } from '../lib/store';
import { fmtMoney, toINR, totalsINR, totalsOrder, type Totals } from '../lib/money';

/** "~ ₹6,240" for a foreign amount, or '' for INR / unknown. For use inside text. */
export function useApproxInr() {
  const fx = useStore(s => s.data.fx);
  return (amount: number | undefined, currency: string | undefined) =>
    amount != null && currency && currency !== 'INR' ? `~ ${fmtMoney(toINR(amount, currency, fx))}` : '';
}

/**
 * An amount in its own currency. Anything not in rupees gets an approximate rupee value as a
 * small line under it (today's reference rate), e.g. "AED 74.00" / "~ ₹1,865".
 */
export function Amt({ amount, currency, suffix, inline, className }: { amount?: number; currency?: string; suffix?: ReactNode; inline?: boolean; className?: string }) {
  const approx = useApproxInr()(amount, currency);
  if (inline) return <span className={className}>{fmtMoney(amount, currency)}{suffix}{approx && <span className="ml-1.5 text-[12px] font-medium text-[#6E675D]">({approx})</span>}</span>;
  return (
    <span className={`inline-flex flex-col items-end leading-tight ${className ?? ''}`}>
      <span>{fmtMoney(amount, currency)}{suffix}</span>
      {approx && <span className="mt-0.5 text-[11.5px] font-semibold text-[#6E675D]">{approx}</span>}
    </span>
  );
}

/**
 * A total kept in each item's own currency: "AED 627.15" (+ "₹1,200" if mixed), with the
 * approximate rupee total underneath whenever anything isn't in rupees.
 */
/** Long amounts ("AED 10,265.51") shrink so they fit a half-width tile. */
const fit = (s: string) => (s.length > 11 ? '0.6em' : s.length > 8 ? '0.75em' : undefined);

export function TotalAmt({ totals, compact, sub, approxClass }: { totals: Totals; compact?: boolean; sub?: ReactNode; approxClass?: string }) {
  const fx = useStore(s => s.data.fx);
  const parts = totalsOrder(totals, fx);
  const foreign = parts.some(([c]) => c !== 'INR');
  if (!parts.length) return <span>{fmtMoney(0)}{sub}</span>;
  return (
    <span className="inline-flex flex-col leading-none">
      <span style={{ fontSize: fit(fmtMoney(parts[0][1], parts[0][0], { compact })) }}>{fmtMoney(parts[0][1], parts[0][0], { compact })}{sub}</span>
      {parts.slice(1).map(([c, v]) => <span key={c} className="mt-1 text-[0.45em]">+ {fmtMoney(v, c, { compact })}</span>)}
      {foreign && <span className={`mt-1.5 font-sans text-[12px] font-semibold tracking-normal text-[#191714]/60 ${approxClass ?? ''}`}>~ {fmtMoney(totalsINR(totals, fx), 'INR', { compact: true })}</span>}
    </span>
  );
}
