import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { ArrowRight, Sparkles, KeyRound, Lock, Smartphone, Ban, Mail, Wand2, ChevronDown, HeartPulse, Siren, ShieldCheck, Check, X } from 'lucide-react';
import { PhoneStage, NeverMiss, CycleRing, SosVisual, DAY, SPHERES } from './LandingStage';
import { NavrasMark } from './Art';
import { Button } from './ui';

/* ------------------------------------------------------------------------------------------------
 * navras.org landing: the story of nine streams of life admin flowing into one calm brief.
 * Everything shown is fictitious sample data.
 * ---------------------------------------------------------------------------------------------- */


/** Plain-language promise for each sphere. */
const PROMISE: Record<string, [string, string]> = {
  money: ['Cards', 'Amount, minimum and due date from every statement.'],
  investments: ['Investments', 'Funds, stocks, gold, deposits and loans, valued daily.'],
  bills: ['Bills', 'Power, phone, EMIs and premiums, due dates pulled out.'],
  subscriptions: ['Subscriptions', 'What renews and when, before you’re charged.'],
  orders: ['Orders', 'Every parcel from every shop. “Arriving today” up top.'],
  travel: ['Travel & Entertainment', 'Flights, stays, movies and events: PNR, seats, QR tickets.'],
  health: ['Health', 'Medicines timed to your meals, and check-ups.'],
  people: ['People', 'Birthdays and anniversaries, with a wish ready.'],
  notes: ['Notes & papers', 'IDs, policies and documents, locked and searchable.']
};

/** Reveal-on-scroll wrapper. */
function Reveal({ children, className, delay = 0 }: { children: React.ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setSeen(true); return; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect(); } }, { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} className={clsx('transition-all duration-700 ease-out', seen ? 'translate-y-0 opacity-100' : 'translate-y-6 opacity-0', className)} style={{ transitionDelay: `${delay}ms` }}>{children}</div>;
}

const Kicker = ({ children, light }: { children: React.ReactNode; light?: boolean }) =>
  <div className={clsx('mb-3 text-[11.5px] font-bold uppercase tracking-[.16em]', light ? 'text-[#F3D9A4]' : 'text-[#8A5A12]')}>{children}</div>;

/** Navras vs AI personal agents, parameter by parameter. Claims kept factual (see the note under the table). */
const COMPARE: { topic: string; them: string; us: string }[] = [
  { topic: 'What it sees', them: 'Your whole inbox, often your calendar, chats and files too', us: 'Only bills, statements, receipts, bookings and orders' },
  { topic: 'Where your life is kept', them: 'On the company’s cloud', us: 'On your phone, locked with your passcode' },
  { topic: 'Without internet', them: 'Stops working', us: 'Everything you’ve saved opens, even in airplane mode' },
  { topic: 'Passwords & OTPs', them: 'Login and OTP mails are part of what it reads', us: 'Never asks for a password. OTP and login mails are destroyed unread' },
  { topic: 'Acting in your name', them: 'Can send emails, buy and book for you', us: 'Can’t pay, buy, log in, reply or delete mail' },
  { topic: 'Who else gets your data', them: 'Outside AI companies process it; it may train their models', us: 'No outside company. Nothing is used for training' },
  { topic: 'If its servers are breached', them: 'Your inbox history and connected accounts can be exposed', us: 'Only locked data. The key stays on your phone' },
  { topic: 'Ads & trackers', them: 'Many are ad-funded or collect usage data', us: 'No ads, no data selling' },
  { topic: 'Price', them: 'Usually a monthly subscription', us: 'Free' }
];

/** Plain answers for the curious, collapsed at the end of the page. */
const HOW: { q: string; a: string }[] = [
  { q: 'How do I know my data isn’t in the cloud?', a: 'Turn on airplane mode and open Navras: your cards, bills, trips, notes and documents are all there. They live on your phone, encrypted with a key made from your passcode. Without the passcode nobody can open them, including us, and we can’t reset it for you.' },
  { q: 'What happens to an email when it arrives?', a: 'Your Navras address receives it. Navras’s own reading engine reads it once, in memory, on Navras’s servers, to work out what it is (a statement, a bill, a booking or just a promotion) and to pull out the bank, amount and due date. The email is then locked with a key that only your phone has, and nothing readable is kept. Your phone collects it, checks every figure against the email itself, files it, and the server copy is deleted.' },
  { q: 'Does an outside AI company see my mail?', a: 'No. The reading engine runs on Navras’s own servers. No outside company receives your mail, nobody reads it, and it is never used to train anything.' },
  { q: 'What about passwords, OTPs and locked statements?', a: 'Navras never asks for your bank or email password. Login and OTP emails are destroyed unread. Statement PDFs that banks lock with simple codes (like your name and date of birth) are opened on your phone, using details that never leave it.' },
  { q: 'What does one-tap Gmail setup allow?', a: 'A small Navras script runs inside your own Google account. It looks only for statements, bills, receipts, bookings and orders (never Promotions or Social) and sends copies to your private Navras address. It can’t delete or change mail. Disconnect from Navras at any time; that also removes its access.' },
  { q: 'Can I check the code?', a: 'Yes. Navras’s code is public on GitHub, so anyone can see exactly what it does.' }
];


export function SaferByDesign() {
  return (
    <section className="relative z-10 mx-auto max-w-6xl px-5 pt-12 sm:pt-16">
      <Reveal className="mx-auto max-w-2xl text-center">
        <div className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-[#E3EFE0] px-3 py-1 text-[12px] font-bold text-[#2F6B2A]"><ShieldCheck size={14} /> Navras vs AI personal agents</div>
        <h2 className="display text-[28px] font-extrabold leading-tight sm:text-[38px]">They take your whole inbox. Navras takes only what matters.</h2>
        <p className="mt-3 text-[15px] leading-relaxed text-[#4a433b]">The same help with bills, cards and trips, without handing your life to someone else’s cloud.</p>
      </Reveal>
      <Reveal delay={80} className="mt-7 overflow-hidden rounded-[24px] bg-white shadow-[0_18px_40px_-30px_rgba(60,40,20,.6)] ring-1 ring-[#191714]/[.06]">
        <div className="grid grid-cols-[1fr_1fr] text-[11.5px] font-bold uppercase tracking-[.1em] sm:grid-cols-[170px_1fr_1fr]">
          <div className="hidden px-4 py-3 text-[#9A9184] sm:block" />
          <div className="bg-[#F6F1EC] px-4 py-3 text-[#8A7F70]">AI personal agents</div>
          <div className="bg-[#191714] px-4 py-3 text-[#F3D9A4]">Navras</div>
        </div>
        {COMPARE.map(r => (
          <div key={r.topic} className="border-t border-[#191714]/[.06]">
            <div className="px-4 pt-3 text-[12.5px] font-extrabold sm:hidden">{r.topic}</div>
            <div className="grid grid-cols-[1fr_1fr] sm:grid-cols-[170px_1fr_1fr]">
              <div className="hidden px-4 py-3.5 text-[13.5px] font-extrabold sm:block">{r.topic}</div>
              <div className="flex gap-2 px-4 py-3 text-[12.5px] leading-snug text-[#6E675D] sm:py-3.5 sm:text-[13.5px]"><X size={15} className="mt-0.5 shrink-0 text-[#B4441C]" />{r.them}</div>
              <div className="flex gap-2 bg-[#F7FBF5] px-4 py-3 text-[12.5px] font-semibold leading-snug text-[#191714] sm:py-3.5 sm:text-[13.5px]"><Check size={15} className="mt-0.5 shrink-0 text-[#2F6B2A]" />{r.us}</div>
            </div>
          </div>
        ))}
      </Reveal>
      <p className="mt-3 text-center text-[11.5px] text-[#9A9184]">Compared with how AI agents that connect to your whole email account commonly work. Features and settings vary by app.</p>
    </section>
  );
}

export interface LandingProps { onStart: () => void; onDemo: () => void; onLink: () => void; onPasteShare: () => void }

export function Landing({ onStart, onDemo, onLink, onPasteShare }: LandingProps) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 40);
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);

  const ctas = (dark?: boolean) => (
    <div className="flex flex-col gap-2.5 sm:flex-row">
      <Button onClick={onStart} className={clsx('sm:min-w-[190px]', dark && '!bg-[#F3D9A4] !text-[#191714]')}>Get my assistant, free <ArrowRight size={18} /></Button>
      <Button variant="secondary" onClick={onDemo} className="sm:min-w-[190px]"><Sparkles size={17} /> See it with sample data</Button>
    </div>
  );

  return (
    <div className="aurora relative min-h-dvh overflow-x-hidden text-[#191714]">
      {/* top bar */}
      <header className={clsx('fixed inset-x-0 top-0 z-40 transition-all', scrolled ? 'glass shadow-[0_6px_20px_-14px_rgba(0,0,0,.4)]' : '')} style={{ paddingTop: 'var(--safe-top)' }}>
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3">
          <div className="flex items-center gap-2.5">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-white shadow-[0_8px_20px_-12px_rgba(80,50,30,.5)]"><NavrasMark size={24} /></div>
            <span className="text-[19px] font-bold tracking-[-0.03em]">Navras</span>
          </div>
          <button onClick={onStart} className={clsx('pressable rounded-full bg-[#191714] px-4 py-2 text-[13px] font-bold text-white transition-opacity', scrolled ? 'opacity-100' : 'pointer-events-none opacity-0 sm:pointer-events-auto sm:opacity-100')}>Get started</button>
        </div>
      </header>

      {/* 1 · hero */}
      <section className="relative z-10 mx-auto grid max-w-6xl items-center gap-x-10 gap-y-3 px-5 lg:grid-cols-[1.02fr_1fr]" style={{ paddingTop: 'calc(80px + var(--safe-top))' }}>
        <div className="rise lg:col-start-1 lg:row-start-1 lg:self-end">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full bg-[#191714] py-1.5 pl-1.5 pr-3 text-[12px] font-semibold text-white">
            <span className="grid h-5 w-5 place-items-center rounded-full bg-white"><NavrasMark size={13} /></span> Meet your personal assistant
          </div>
          <h1 className="display text-[44px] font-extrabold leading-[0.98] tracking-[-0.035em] sm:text-[60px] xl:text-[64px]">
            <span className="sm:whitespace-nowrap">Remember nothing.</span><br /><span className="bg-gradient-to-r from-[#3B4290] via-[#8E2E57] to-[#9A3F1E] bg-clip-text text-transparent">Miss nothing.</span>
          </h1>
          <div className="display mt-4 text-[20px] font-medium leading-snug sm:text-[24px]"><NeverMiss /></div>
        </div>
        <div className="rise rise-2 lg:col-start-2 lg:row-span-2 lg:row-start-1"><PhoneStage /></div>
        <div className="rise rise-3 lg:col-start-1 lg:row-start-2 lg:self-start">
          <p className="max-w-[540px] text-[16.5px] leading-relaxed text-[#3d352f]">
            Somewhere in your inbox is a card bill due Friday, a policy that lapses next month and a parcel arriving at noon. <b className="text-[#191714]">Navras finds them before they find you.</b>
          </p>
          <p className="mt-3 max-w-[540px] text-[16.5px] leading-relaxed text-[#3d352f]">
            Think of it as the sharp personal secretary you never had. It reads your bills, tickets and statements, keeps birthdays, medicines and papers in order, and each morning tells you just what needs you.
          </p>
          <div className="mt-6">{ctas()}</div>
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-[12px] font-semibold text-[#6E675D]">
            {['Free', 'No passwords or OTPs', 'Works in airplane mode', 'One-tap Gmail setup'].map(x => <span key={x} className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-[#2F6B2A]" />{x}</span>)}
          </div>
        </div>
      </section>
      <div className="relative z-10 mt-4 flex justify-center text-[#9A9184]"><ChevronDown size={20} className="animate-bounce" /></div>

      {/* 1b · safer by design */}
      <SaferByDesign />

      {/* 2 · a day with Navras */}
      <section className="relative z-10 mx-auto max-w-6xl px-5 py-14 sm:py-20">
        <Reveal className="text-center">
          <Kicker>A day with Navras</Kicker>
          <h2 className="display text-[28px] font-extrabold leading-tight sm:text-[38px]">Someone has your back, all day.</h2>
        </Reveal>
        <div className="-mx-5 mt-8 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 pb-2 [scrollbar-width:none] lg:mx-0 lg:grid lg:grid-cols-5 lg:overflow-visible lg:px-0">
          {DAY.map((d, i) => {
            const sp = SPHERES.find(x => x.id === d.id)!, Icon = sp.icon;
            return (
              <Reveal key={d.time} delay={i * 80} className="w-[230px] shrink-0 snap-start lg:w-auto">
                <div className="h-full rounded-[22px] bg-white p-4 shadow-[0_18px_40px_-30px_rgba(60,40,20,.6)] ring-1 ring-[#191714]/[.05]">
                  <div className="flex items-center justify-between">
                    <span className="grid h-9 w-9 place-items-center rounded-xl" style={{ background: sp.pastel }}><Icon size={17} strokeWidth={1.8} /></span>
                    <span className="text-[11px] font-bold uppercase tracking-[.1em]" style={{ color: sp.color }}>{d.time}</span>
                  </div>
                  <div className="mt-3 text-[15px] font-extrabold leading-snug">{d.head}</div>
                  <p className="mt-1 text-[12.5px] leading-snug text-[#6E675D]">{d.body}</p>
                </div>
              </Reveal>
            );
          })}
        </div>
        <Reveal className="mt-6 text-center"><div className="display text-[18px] font-bold sm:text-[22px]">And you never opened a single email.</div></Reveal>
      </section>

      {/* 3 · nine essences */}
      <section className="relative z-10 bg-white/60 py-14 sm:py-20">
        <div className="mx-auto max-w-6xl px-5">
          <Reveal className="mx-auto max-w-2xl text-center">
            <Kicker>Why “Navras”</Kicker>
            <h2 className="display text-[28px] font-extrabold leading-tight sm:text-[38px]">नवरस: nine essences, one app.</h2>
            <p className="mt-3 text-[15px] leading-relaxed text-[#4a433b]">In Hindi, <b>nav</b> is nine and <b>ras</b> is essence. Navras distils the nine streams of everyday life into one clear view.</p>
          </Reveal>
          <div className="mt-8 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {SPHERES.map((s, i) => {
              const Icon = s.icon, [t, d] = PROMISE[s.id];
              return (
                <Reveal key={s.id} delay={(i % 3) * 70}>
                  <div className="flex h-full items-start gap-3 rounded-[20px] p-3.5" style={{ background: s.pastel }}>
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/80"><Icon size={19} strokeWidth={1.7} /></span>
                    <div><div className="text-[15px] font-extrabold">{t}</div><p className="text-[12.5px] leading-snug text-[#191714]/75">{d}</p></div>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* 4 · looks after you */}
      <section className="relative z-10 mx-auto max-w-6xl px-5 py-14 sm:py-20">
        <Reveal className="mx-auto max-w-2xl text-center">
          <Kicker>More than reminders</Kicker>
          <h2 className="display text-[28px] font-extrabold leading-tight sm:text-[38px]">It looks after you, too.</h2>
        </Reveal>
        <div className="mt-8 grid gap-3 lg:grid-cols-2">
          <Reveal className="overflow-hidden rounded-[26px] bg-gradient-to-br from-[#FFE4E6] via-[#EDE9FE] to-[#E0F2FE] p-5 sm:p-6">
            <div className="flex items-center gap-4">
              <div className="hidden sm:block"><CycleRing /></div>
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-full bg-white/80 px-2.5 py-1 text-[11.5px] font-bold text-[#9F1239]"><HeartPulse size={13} /> P-Track</div>
                <div className="display mt-2 text-[21px] font-extrabold leading-tight">A period tracker that tells no one.</div>
                <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#3d352f]">Learns your cycle and predicts your next period, fertile window and ovulation. Your most personal data stays encrypted on your phone.</p>
              </div>
            </div>
          </Reveal>
          <Reveal delay={100} className="overflow-hidden rounded-[26px] bg-gradient-to-br from-[#FEE2E2] via-[#FFF1F2] to-[#FFEDD5] p-5 sm:p-6">
            <div className="flex items-center gap-4">
              <div className="hidden w-[190px] shrink-0 sm:block"><SosVisual /></div>
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-full bg-white/80 px-2.5 py-1 text-[11.5px] font-bold text-red-700"><Siren size={13} /> SOS</div>
                <div className="display mt-2 text-[21px] font-extrabold leading-tight">Help with one press, even when locked.</div>
                <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#3d352f]">Calls, SMS and WhatsApp to your family with your live location, without unlocking. On by default for parents over 60.</p>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* 5 · safety */}
      <section className="relative z-10 overflow-hidden bg-[#191714] py-14 text-white sm:py-20">
        <div className="pointer-events-none absolute -right-24 -top-24 opacity-[.06]"><NavrasMark size={420} color="#fff" /></div>
        <div className="relative mx-auto max-w-6xl px-5">
          <Reveal className="max-w-2xl">
            <Kicker light>Your safety comes first</Kicker>
            <h2 className="display text-[30px] font-extrabold leading-tight sm:text-[40px]">Your data is your business, not ours.</h2>
            <p className="mt-3 text-[15px] leading-relaxed text-white/70">Switch on airplane mode and open Navras: everything is still there. That’s because it lives on your phone, not in someone’s cloud.</p>
          </Reveal>
          <div className="mt-8 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: Smartphone, t: 'Works in airplane mode', d: 'Your cards, bills and papers live on your phone, locked with your passcode.' },
              { icon: KeyRound, t: 'No passwords, no OTPs', d: 'We never ask for one. Login and OTP mails are destroyed unread.' },
              { icon: Lock, t: 'Nobody can read it', d: 'Not us, not anyone. Without your passcode it’s just locked data.' },
              { icon: Ban, t: 'No ads, no selling', d: 'No outside company sees your mail. Information only: no payments, no advice.' }
            ].map(({ icon: Icon, t, d }, i) => (
              <Reveal key={t} delay={i * 70} className="rounded-[20px] bg-white/[.06] p-4 ring-1 ring-white/10">
                <Icon size={20} strokeWidth={1.7} className="text-[#F3D9A4]" />
                <div className="mt-2.5 text-[15px] font-bold">{t}</div>
                <p className="mt-1 text-[12.5px] leading-snug text-white/65">{d}</p>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* 6 · start */}
      <section className="relative z-10 mx-auto max-w-5xl px-5 pt-14 text-center sm:pt-20" style={{ paddingBottom: 'calc(36px + var(--safe-bottom))' }}>
        <Reveal>
          <h2 className="display text-[30px] font-extrabold leading-tight sm:text-[42px]">Your personal assistant is ready.</h2>
          <p className="mx-auto mt-2 max-w-[560px] text-[15px] text-[#6E675D]">The care of a paid assistant, built by finance and technology professionals. Free for everyone.</p>
          <div className="mx-auto mt-7 grid max-w-3xl gap-2.5 text-left sm:grid-cols-3">
            {[
              { icon: Smartphone, t: 'Install', d: 'Add Navras to your home screen.' },
              { icon: Mail, t: 'Connect Gmail', d: 'One tap. No password.' },
              { icon: Wand2, t: 'Relax', d: 'Bills and statements file themselves from day one.' }
            ].map(({ icon: Icon, t, d }, i) => (
              <div key={t} className="flex items-center gap-3 rounded-[18px] bg-white p-3.5 ring-1 ring-[#191714]/[.06]">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#F3D9A4]"><Icon size={18} /></span>
                <div><div className="text-[14px] font-extrabold">{i + 1}. {t}</div><div className="text-[12.5px] leading-snug text-[#6E675D]">{d}</div></div>
              </div>
            ))}
          </div>
          <div className="mt-7 flex justify-center">{ctas()}</div>
          <div className="mt-5 flex flex-col items-center gap-1.5 text-[13px] font-semibold">
            <button onClick={onLink} className="underline">Already use Navras on another device? Link this one</button>
            <button onClick={onPasteShare} className="text-[#6E675D] underline">Someone sent you a Navras link? Paste it</button>
          </div>
          <div className="mx-auto mt-10 max-w-3xl text-left">
            <div className="mb-2 text-center text-[12px] font-bold uppercase tracking-[.14em] text-[#8A7F70]">For the curious</div>
            {HOW.map(h => (
              <details key={h.q} className="group border-t border-[#191714]/10 py-3 last:border-b">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[14px] font-bold [&::-webkit-details-marker]:hidden">{h.q}<ChevronDown size={16} className="shrink-0 text-[#9A9184] transition-transform group-open:rotate-180" /></summary>
                <p className="mt-2 text-[13.5px] leading-relaxed text-[#4a433b]">{h.a}</p>
              </details>
            ))}
          </div>
          <p className="mt-6 text-[11.5px] text-[#9A9184]">Shows information only. No investment advice and no payments. Examples use sample data.</p>
          <p className="mt-2 text-[11px] tracking-wide text-[#191714]/25">Created by Vinayak</p>
          <p className="mt-1 text-[10.5px] leading-snug text-[#191714]/30">© {new Date().getFullYear()} Navras. All rights reserved. Copying, scraping or reverse engineering Navras, or using it to train AI, is not permitted.</p>
        </Reveal>
      </section>
    </div>
  );
}
