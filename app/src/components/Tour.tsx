import { useEffect, useState } from 'react';
import { useStore, type Route } from '../lib/store';
import { section, isShown } from '../lib/sections';

/** One-time guided tour for new users: walks through Today and all 9 sections. */
const STEPS: { route: Route['name']; title: string; text: string }[] = [
  { route: 'today', title: 'Today', text: 'Your day at a glance: what’s due, medicines, birthdays and the next 5 days. Type anything into “Tell Navras” (“Pay rent on 5th every month”) and it’s saved.' },
  { route: 'today', title: 'The bar at the bottom', text: 'Today, Cards and Notes are one tap away. The big + adds anything by hand. “All” opens every section.' },
  { route: 'money', title: 'Cards', text: 'Every credit card statement, read for you: amount due, minimum, due date. Tap a card for details; mark it paid when done.' },
  { route: 'investments', title: 'Investments', text: 'Stocks and mutual funds with gain/loss, priced daily after market close. Switch to Deposits for FD/RD maturity, or Loans for EMIs and what’s left.' },
  { route: 'bills', title: 'Bills', text: 'Electricity, water, internet, rent and more, with due dates. Repeating bills remind you every month or quarter.' },
  { route: 'subscriptions', title: 'Subscriptions', text: 'What you pay for and until when. A heads-up comes 2 days before each renewal.' },
  { route: 'orders', title: 'Orders', text: 'Parcels from any store or courier, with live status. Anything arriving today also shows on Today.' },
  { route: 'travel', title: 'Travel & Entertainment', text: 'Flights and trains with PNR, seats, baggage and tickets attached; movie and event tickets with their QR code. Later emails update them.' },
  { route: 'health', title: 'Health', text: 'Medicine reminders around your meals, and SOS for emergencies.' },
  { route: 'people', title: 'People', text: 'Birthdays and anniversaries, with a ready-to-send wish.' },
  { route: 'notes', title: 'Notes, IDs & Insurance', text: 'Notes and reminders; IDs and insurance policies with a copy button on every detail, for filling forms in seconds.' }
];

export function Tour() {
  const done = useStore(s => s.data.settings.tourDone);
  const update = useStore(s => s.update);
  const data = useStore(s => s.data);
  // Only the sections the user kept on.
  const quick = ['Today', isShown(data, 'money') && 'Cards', isShown(data, 'notes') && 'Notes'].filter(Boolean) as string[];
  const steps = STEPS.filter(x => isShown(data, x.route as any)).map(x => (x.title === 'The bar at the bottom' ? { ...x, text: x.text.replace('Today, Cards and Notes are', `${quick.length > 1 ? `${quick.slice(0, -1).join(', ')} and ${quick.at(-1)} are` : 'Today is'}`) } : x));
  const [i, setI] = useState(0);
  const step = steps[Math.min(i, steps.length - 1)];
  useEffect(() => { if (!done) useStore.setState({ route: { name: step.route } as Route, history: [] }); }, [i, done]); // eslint-disable-line
  if (done) return null;
  const finish = () => update(d => { d.settings.tourDone = true; d.settings.tourReplay = false; }).then(() => useStore.setState({ route: { name: 'today' }, history: [] }));
  const meta = step.route === 'today' ? undefined : section(step.route as any);
  return (
    <div className="fixed inset-x-0 z-[70] mx-auto max-w-lg px-3" style={{ bottom: 'calc(96px + max(var(--safe-bottom), 6px))' }}>
      <div className="rise rounded-[26px] bg-[#191714] p-5 text-white shadow-[0_20px_40px_-16px_rgba(0,0,0,.6)]">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-semibold text-white/60">Quick tour · {i + 1} of {steps.length}</span>
          <button onClick={finish} className="text-[13px] font-semibold text-white/80 underline">Skip</button>
        </div>
        <div className="mt-2 flex items-center gap-2 text-[19px] font-bold">{meta && <span className="h-3 w-3 rounded-full" style={{ background: meta.pastel }} />}{step.title}</div>
        <p className="mt-1.5 text-[14px] leading-snug text-white/85">{step.text}</p>
        <div className="mt-4 flex items-center gap-2">
          <div className="flex flex-1 gap-1">{steps.map((_, k) => <span key={k} className={`h-1.5 flex-1 rounded-full ${k <= i ? 'bg-white' : 'bg-white/20'}`} />)}</div>
          {i > 0 && <button onClick={() => setI(i - 1)} className="pressable rounded-xl bg-white/10 px-3.5 py-2 text-[13px] font-semibold">Back</button>}
          <button onClick={() => (i === steps.length - 1 ? finish() : setI(i + 1))} className="pressable rounded-xl bg-[#F3D9A4] px-4 py-2 text-[13px] font-bold text-[#191714]">{i === steps.length - 1 ? 'Done' : 'Next'}</button>
        </div>
      </div>
    </div>
  );
}
