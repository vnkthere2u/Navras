import { useState } from 'react';
import { Lightbulb, X } from 'lucide-react';

/** One short fact, rotating daily. Can be hidden for a week. Figures are labelled estimates. */
const FACTS = [
  { t: 'Life admin quietly eats 2–3 hours a week: finding bills, statements, renewals and documents. That’s over 100 hours a year Navras gives back.', n: 'Navras estimate' },
  { t: 'Business leaders pay executive assistants roughly ₹5–15 lakh a year in India (about $70,000 in the US) to track dues, trips, renewals and papers. Navras does that job for free.', n: 'Approximate market salaries' },
  { t: 'A missed card due date can cost a late fee plus interest of around 3.5% a month. Navras reminds you 3 days ahead and on the day.', n: 'Typical Indian card terms' },
  { t: 'Filling a form? Every ID and policy detail in Navras is one tap to copy. No more hunting through photos and emails.', n: '' }
];
const KEY = 'navras.tipHiddenUntil';

export function DidYouKnow({ index }: { index?: number }) {
  const [hidden, setHidden] = useState(() => Number(localStorage.getItem(KEY) ?? 0) > Date.now());
  if (hidden) return null;
  const f = FACTS[(index ?? Math.floor(Date.now() / 864e5)) % FACTS.length];
  return (
    <div className="relative flex gap-3 rounded-[22px] bg-white/80 p-4 pr-10 ring-1 ring-[#191714]/[.05]">
      <Lightbulb size={18} strokeWidth={1.7} className="mt-0.5 shrink-0" />
      <div><div className="text-[12px] font-bold text-[#6E675D]">Did you know?</div><div className="text-[13.5px] leading-snug">{f.t}</div>{f.n && <div className="mt-1 text-[10.5px] text-[#6E675D]">{f.n}</div>}</div>
      <button aria-label="Hide for a week" onClick={() => { localStorage.setItem(KEY, String(Date.now() + 7 * 864e5)); setHidden(true); }} className="absolute top-3 right-3 text-[#6E675D]"><X size={16} /></button>
    </div>
  );
}
