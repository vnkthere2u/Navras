import type { ReactNode } from 'react';
import { useStore } from '../lib/store';
import { fmtMoney, toINR } from '../lib/money';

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
