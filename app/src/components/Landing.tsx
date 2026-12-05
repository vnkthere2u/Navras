import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { ArrowRight, Sparkles, ShieldCheck, KeyRound, Lock, EyeOff, Smartphone, Ban, Mail, Wand2, Sun, Check, ChevronDown } from 'lucide-react';
import { SECTIONS } from '../lib/sections';
import { NavrasMark } from './Art';
import { Button } from './ui';

/* ------------------------------------------------------------------------------------------------
 * navras.org landing: the story of nine streams of life admin flowing into one calm brief.
 * Everything shown is fictitious sample data.
 * ---------------------------------------------------------------------------------------------- */

const SPHERES = SECTIONS.filter(s => s.id !== 'today');

/** What each sphere drops into the morning brief in the hero animation (sample data). */
const BRIEF: Record<string, string> = {
  money: 'Card bill ₹18,240 · due Friday',
  investments: 'Portfolio ₹12.4 L · up 1.2% today',
  bills: 'Electricity ₹2,310 · due in 4 days',
  subscriptions: 'Streaming plan renews on the 12th',
  orders: 'Parcel out for delivery · arrives today',
  travel: 'Flight to Goa · Sat 07:10 · PNR saved',
  health: 'Vitamin D · after breakfast',
  people: 'Maa’s birthday Sunday · wish ready',
  notes: 'Car insurance expires in 21 days'
};

/** Plain-language promise for each sphere. */
const PROMISE: Record<string, [string, string]> = {
  money: ['Cards', 'Every statement read for you: amount, minimum and due date, before late fees can happen.'],
  investments: ['Investments', 'Funds, stocks, gold, deposits and loans valued every day, in one number.'],
  bills: ['Bills', 'Electricity, phone, EMIs and premiums, with the due date pulled out of the PDF.'],
  subscriptions: ['Subscriptions', 'See what renews and when, before the next charge lands.'],
  orders: ['Orders', 'Every shipment from every shop in one list. “Arriving today” on your home screen.'],
  travel: ['Travel', 'Flights, trains and stays with PNR, seat and timings for each leg.'],
  health: ['Health', 'Medicine reminders timed to your meals, and check-ups you won’t forget.'],
  people: ['People', 'Birthdays and anniversaries, with a warm wish ready to send.'],
  notes: ['Notes & papers', 'IDs, policies, documents and reminders, locked and searchable.']
};

/* ---------- geometry for the flow animation (SVG viewBox 0 0 400 400) ---------- */
const C = 200, R = 158, STEP = 1150, HOLD = 2600;
const CYCLE = SPHERES.length * STEP + HOLD;
const node = (i: number) => {
  const a = (-90 + (360 / SPHERES.length) * i) * (Math.PI / 180);
  return { x: C + R * Math.cos(a), y: C + R * Math.sin(a), a };
};
const ctrl = (i: number) => { // curve control point, bent sideways so streams swirl in
  const { a } = node(i), r = R * 0.55, b = a + 0.55;
  return { x: C + r * Math.cos(b), y: C + r * Math.sin(b) };
};
const bez = (i: number, t: number) => {
  const p0 = node(i), p1 = ctrl(i), u = 1 - t;
  return { x: u * u * p0.x + 2 * u * t * p1.x + t * t * C, y: u * u * p0.y + 2 * u * t * p1.y + t * t * C };
};
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const ease = (t: number) => 1 - Math.pow(1 - t, 3);

/** The Navras mark (nine squares) whose squares fill with each sphere's colour as its stream arrives. */
function FillingMark({ fills, size }: { fills: number[]; size: number }) {
  const pts: [number, number][] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) pts.push([c, r]);
  return (
    <g transform={`translate(${C - size / 2} ${C - size / 2}) scale(${size / 40})`}>
      <g transform="rotate(45 20 20)">
        {pts.map(([c, r], k) => {
          const center = c === 1 && r === 1;
          const s = center ? 8.4 : 7.4;
          const x = 5.75 + c * 9.5 + (9.5 - s) / 2, y = 5.75 + r * 9.5 + (9.5 - s) / 2;
          const f = fills[k] ?? 0;
          return (
            <g key={k}>
              <clipPath id={`nv-sq-${k}`}><rect x={x} y={y} width={s} height={s} rx={2.6} /></clipPath>
              <rect x={x} y={y} width={s} height={s} rx={2.6} fill="#191714" opacity={0.1} />
              <rect x={x} y={y + s * (1 - f)} width={s} height={s * f} fill={SPHERES[k].color} clipPath={`url(#nv-sq-${k})`} />
              {f >= 1 && <rect x={x} y={y} width={s} height={s} rx={2.6} fill="none" stroke="#191714" strokeOpacity={0.25} strokeWidth={0.4} />}
            </g>
          );
        })}
      </g>
    </g>
  );
}

function useCycleTime() {
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [t, setT] = useState(reduced ? SPHERES.length * STEP + 400 : 0);
  useEffect(() => {
    if (reduced) return;
    let raf = 0, start = performance.now();
    const tick = (now: number) => {
      setT((now - start) % CYCLE);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []); // eslint-disable-line
  return t;
}

/** Hero: nine sphere icons on a ring, each sending a stream of data into the Navras mark. */
function NineStreams() {
  const t = useCycleTime();
  const fade = t > CYCLE - 500 ? (CYCLE - t) / 500 : 1; // gentle reset at the end of a cycle
  const fills = SPHERES.map((_, i) => clamp((t - i * STEP - 700) / 650) * fade);
  const sending = SPHERES.map((_, i) => t >= i * STEP && t < i * STEP + 1350);
  const done = fills.every(f => f >= 1);
  const arrived = SPHERES.map((s, i) => ({ s, i, at: i * STEP + 1250 })).filter(x => t >= x.at && fade === 1).reverse();

  return (
    <div className="relative mx-auto w-full max-w-[460px]">
      <svg viewBox="0 0 400 400" className="block w-full" role="img" aria-label="Nine areas of life flowing into Navras">
        <defs>
          <radialGradient id="nv-glow"><stop offset="0%" stopColor="#F3D9A4" stopOpacity={0.9} /><stop offset="100%" stopColor="#F3D9A4" stopOpacity={0} /></radialGradient>
        </defs>
        {/* faint orbit and stream guides */}
        <circle cx={C} cy={C} r={R} fill="none" stroke="#191714" strokeOpacity={0.06} strokeDasharray="2 6" />
        {SPHERES.map((s, i) => {
          const p = node(i), q = ctrl(i);
          return <path key={s.id} d={`M ${p.x} ${p.y} Q ${q.x} ${q.y} ${C} ${C}`} fill="none" stroke={s.deep} strokeOpacity={sending[i] ? 0.8 : 0.22} strokeWidth={sending[i] ? 1.6 : 1} strokeDasharray="3 5" style={{ transition: 'stroke-opacity .4s' }} />;
        })}
        {/* the glow that grows as Navras fills */}
        <circle cx={C} cy={C} r={70 + 30 * (fills.reduce((a, b) => a + b, 0) / SPHERES.length)} fill="url(#nv-glow)" opacity={done ? 1 : 0.65} />
        {/* juice drops travelling along the streams */}
        {SPHERES.map((s, i) => Array.from({ length: 6 }, (_, k) => {
          const local = (t - i * STEP - k * 110) / 900;
          if (local <= 0 || local >= 1) return null;
          const { x, y } = bez(i, ease(local));
          return <circle key={`${s.id}-${k}`} cx={x} cy={y} r={k === 0 ? 5.2 : 4.2 - k * 0.4} fill={s.color} stroke="#fff" strokeWidth={k === 0 ? 1.4 : 0} opacity={1 - local * 0.35} />;
        }))}
        {/* centre tile */}
        <rect x={C - 54} y={C - 54} width={108} height={108} rx={34} fill="#fff" style={{ filter: 'drop-shadow(0 14px 28px rgba(80,50,30,.22))' }} />
        <FillingMark fills={fills} size={84} />
        {/* the nine spheres */}
        {SPHERES.map((s, i) => {
          const p = node(i), Icon = s.icon, on = sending[i], sent = fills[i] >= 1;
          const sc = on ? 1.12 : 1;
          return (
            <g key={s.id} transform={`translate(${p.x} ${p.y}) scale(${sc})`} style={{ transition: 'transform .35s cubic-bezier(.2,.9,.3,1.3)' }}>
              <rect x={-24} y={-24} width={48} height={48} rx={15} fill={s.pastel} stroke={on ? s.deep : '#fff'} strokeWidth={on ? 2 : 1.5} />
              <Icon x={-11} y={-11} width={22} height={22} strokeWidth={1.7} color="#191714" />
              {sent && <g transform="translate(17 -17)"><circle r={7.5} fill="#2F6B2A" stroke="#fff" strokeWidth={1.5} /><Check x={-4.5} y={-4.5} width={9} height={9} strokeWidth={3.4} color="#fff" /></g>}
            </g>
          );
        })}
      </svg>
      {/* the brief that assembles as each stream lands */}
      <div className="glass relative mx-auto -mt-2 w-full max-w-[360px] rounded-[22px] p-3.5 shadow-[0_18px_40px_-24px_rgba(80,50,30,.45)] ring-1 ring-[#191714]/[.06]">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[12px] font-bold"><Sun size={14} /> Your morning brief</span>
          <span className={clsx('rounded-full px-2 py-0.5 text-[10.5px] font-bold transition-colors', done ? 'bg-[#2F6B2A] text-white' : 'bg-[#191714]/[.06] text-[#6E675D]')}>{done ? 'All nine, sorted' : `${arrived.length} of 9 sorted`}</span>
        </div>
        <ul className="h-[104px] space-y-1.5 overflow-hidden">
          {arrived.slice(0, 4).map(({ s, i }) => {
            const Icon = s.icon;
            return (
              <li key={`${s.id}-${i}`} className="nv-drop flex items-center gap-2 text-[12.5px]">
                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-md" style={{ background: s.pastel }}><Icon size={12} /></span>
                <span className="truncate">{BRIEF[s.id]}</span>
              </li>
            );
          })}
          {!arrived.length && <li className="text-[12.5px] text-[#9A9184]">Reading today’s mail…</li>}
        </ul>
      </div>
    </div>
  );
}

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

const NOISE = [
  ['Card services', 'Your statement for card ending 4417 is ready'],
  ['Shop', 'Your order #40-1182 has been shipped'],
  ['Airline', 'E-ticket confirmation · PNR 6XK2QP'],
  ['Insurer', 'Renewal notice for policy ending 0921'],
  ['Power company', 'Bill for November is generated'],
  ['Fund house', 'Consolidated account statement'],
  ['Streaming', 'Your plan will renew automatically']
];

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
      <Button onClick={onStart} className={clsx('sm:min-w-[190px]', dark && '!bg-[#F3D9A4] !text-[#191714]')}>Get started, free <ArrowRight size={18} /></Button>
      <Button variant="secondary" onClick={onDemo} className="sm:min-w-[190px]"><Sparkles size={17} /> Try it with sample data</Button>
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
      <section className="relative z-10 mx-auto grid max-w-6xl items-center gap-x-10 gap-y-2 px-5 lg:grid-cols-[1.05fr_1fr]" style={{ paddingTop: 'calc(84px + var(--safe-top))' }}>
        <div className="rise lg:col-start-1 lg:row-start-1 lg:self-end">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1.5 text-[12px] font-semibold ring-1 ring-[#191714]/[.06]">
            <ShieldCheck size={14} className="text-[#2F6B2A]" /> Private by design · lives only on your phone
          </div>
          <h1 className="display text-[40px] leading-[1.02] sm:text-[54px]">
            <span className="font-light">Nine parts of your life.</span><br />
            <span className="font-extrabold">One quiet assistant.</span>
          </h1>
        </div>
        <div className="rise rise-2 lg:col-start-2 lg:row-span-2 lg:row-start-1"><NineStreams /></div>
        <div className="rise rise-3 lg:col-start-1 lg:row-start-2 lg:self-start">
          <p className="mt-2 max-w-[520px] lg:mt-4 text-[16px] leading-relaxed text-[#4a433b]">
            Navras reads the bills, statements, tickets and receipts that land in your email, and turns them into one calm summary each morning. It works like a personal assistant you would pay for, except it’s free and your data never leaves your phone.
          </p>
          <div className="mt-6">{ctas()}</div>
          <p className="mt-3 text-[12px] text-[#6E675D]">No password needed · no OTPs · no SMS · about 5 minutes to set up</p>
        </div>
      </section>
      <div className="relative z-10 mt-6 flex justify-center text-[#9A9184]"><ChevronDown size={20} className="animate-bounce" /></div>

      {/* 2 · the name */}
      <section className="relative z-10 mx-auto max-w-3xl px-5 py-16 text-center sm:py-24">
        <Reveal>
          <Kicker>Why “Navras”</Kicker>
          <div className="display text-[34px] font-extrabold leading-tight sm:text-[44px]">नवरस <span className="font-light text-[#6E675D]">· nav + ras</span></div>
          <p className="mx-auto mt-4 max-w-[600px] text-[16px] leading-relaxed text-[#4a433b]">
            In Hindi, <b>nav</b> means nine and <b>ras</b> means juice, the essence of something. Every life runs on nine streams of admin: cards, investments, bills, subscriptions, orders, travel, health, people and papers. Navras pulls the essence out of all nine and gives it back to you as one clear summary.
          </p>
        </Reveal>
        <Reveal delay={150} className="mx-auto mt-9 grid max-w-[520px] grid-cols-9 gap-1.5 sm:gap-2.5">
          {SPHERES.map((s, i) => {
            const Icon = s.icon;
            return <div key={s.id} className="nv-float grid aspect-square place-items-center rounded-xl" style={{ background: s.pastel, animationDelay: `${i * 0.18}s` }} title={s.label}><Icon size={18} strokeWidth={1.7} /></div>;
          })}
        </Reveal>
      </section>

      {/* 3 · the problem, before and after */}
      <section className="relative z-10 bg-white/60 py-16 sm:py-24">
        <div className="mx-auto max-w-6xl px-5">
          <Reveal className="mx-auto max-w-2xl text-center">
            <Kicker>The problem</Kicker>
            <h2 className="display text-[30px] font-extrabold leading-tight sm:text-[40px]">Life admin is scattered across forty senders.</h2>
            <p className="mt-3 text-[15.5px] leading-relaxed text-[#4a433b]">A card due date is buried in a PDF. A renewal hides in a promotional email. The PNR is three scrolls down. Nobody misses a payment on purpose. It happens because the important line is lost in the noise.</p>
          </Reveal>
          <div className="mt-10 grid items-center gap-5 lg:grid-cols-[1fr_auto_1fr]">
            <Reveal className="rounded-[26px] bg-white p-4 shadow-[0_20px_50px_-30px_rgba(80,50,30,.5)] ring-1 ring-[#191714]/[.06]">
              <div className="mb-3 flex items-center justify-between"><span className="flex items-center gap-2 text-[13px] font-bold"><Mail size={15} /> Your inbox today</span><span className="rounded-full bg-[#B4441C] px-2 py-0.5 text-[11px] font-bold text-white">47 unread</span></div>
              <ul className="divide-y divide-[#EAE2D7]">
                {NOISE.map(([f, s]) => (
                  <li key={s} className="py-2"><div className="text-[12.5px] font-bold">{f}</div><div className="truncate text-[12.5px] text-[#6E675D]">{s}</div></li>
                ))}
              </ul>
            </Reveal>
            <Reveal delay={150} className="flex justify-center">
              <div className="grid h-14 w-14 rotate-90 place-items-center rounded-full bg-[#191714] text-white lg:rotate-0"><ArrowRight size={22} /></div>
            </Reveal>
            <Reveal delay={300} className="rounded-[26px] bg-[#191714] p-5 text-white shadow-[0_24px_60px_-30px_rgba(25,23,20,.8)]">
              <div className="mb-1 text-[12px] font-semibold text-white/60">Good morning, Priya</div>
              <div className="display mb-4 text-[24px] font-extrabold leading-tight">Here’s your day, sorted.</div>
              <ul className="space-y-2.5">
                {(['money', 'orders', 'travel', 'people', 'notes'] as const).map(id => {
                  const s = SPHERES.find(x => x.id === id)!, Icon = s.icon;
                  return (
                    <li key={id} className="flex items-center gap-3 rounded-2xl bg-white/[.07] px-3 py-2.5">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl text-[#191714]" style={{ background: s.pastel }}><Icon size={16} /></span>
                      <span className="text-[13.5px]">{BRIEF[id]}</span>
                    </li>
                  );
                })}
              </ul>
            </Reveal>
          </div>
        </div>
      </section>

      {/* 4 · nine spheres */}
      <section className="relative z-10 mx-auto max-w-6xl px-5 py-16 sm:py-24">
        <Reveal className="mx-auto max-w-2xl text-center">
          <Kicker>What it looks after</Kicker>
          <h2 className="display text-[30px] font-extrabold leading-tight sm:text-[40px]">Nine streams, handled the way a professional would.</h2>
          <p className="mt-3 text-[15.5px] leading-relaxed text-[#4a433b]">Each one is read, filed, totalled and reminded. You see only what matters, when it matters.</p>
        </Reveal>
        <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SPHERES.map((s, i) => {
            const Icon = s.icon, [t, d] = PROMISE[s.id];
            return (
              <Reveal key={s.id} delay={(i % 3) * 90} className="transition-transform hover:-translate-y-1">
                <div className="h-full rounded-[24px] p-5" style={{ background: s.pastel }}>
                  <div className="mb-4 flex items-center justify-between">
                    <span className="grid h-11 w-11 place-items-center rounded-2xl bg-white/80"><Icon size={21} strokeWidth={1.7} /></span>
                    <span className="text-[11px] font-bold text-[#191714]/40">0{i + 1}</span>
                  </div>
                  <div className="text-[17px] font-extrabold tracking-[-0.02em]">{t}</div>
                  <p className="mt-1 text-[13.5px] leading-snug text-[#191714]/75">{d}</p>
                </div>
              </Reveal>
            );
          })}
        </div>
      </section>

      {/* 5 · safety */}
      <section className="relative z-10 overflow-hidden bg-[#191714] py-16 text-white sm:py-24">
        <div className="pointer-events-none absolute -right-24 -top-24 opacity-[.06]"><NavrasMark size={420} color="#fff" /></div>
        <div className="relative mx-auto max-w-6xl px-5">
          <Reveal className="max-w-2xl">
            <Kicker light>Your safety comes first</Kicker>
            <h2 className="display text-[32px] font-extrabold leading-tight sm:text-[44px]">Nothing readable ever leaves your phone.</h2>
            <p className="mt-4 text-[16px] leading-relaxed text-white/75">Your safety and privacy are our top priority, and that decided how Navras is built. There is no Navras account, no cloud database of your life, and nobody at Navras who can open your data, ever.</p>
          </Reveal>
          <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { icon: Smartphone, t: 'Lives only on your phone', d: 'Everything is stored on your device, encrypted with your passcode. No passcode, no data. Not even for us.' },
              { icon: KeyRound, t: 'Never asks for a password', d: 'No email password, no bank login, no OTP. You set a forward in your own email settings and can switch it off any time.' },
              { icon: Lock, t: 'Sealed the moment it arrives', d: 'A forwarded email is locked to your phone’s key as it reaches the relay, collected by your phone, then deleted. We hold only data we can’t read.' },
              { icon: EyeOff, t: 'OTPs and logins are ignored', d: 'Only bills, statements, tickets and receipts are forwarded. One-time passwords and login alerts are discarded unread.' },
              { icon: Ban, t: 'No ads, no trackers, no cloud AI', d: 'No analytics SDKs, no selling or sharing of data. Navras reads your mail on your phone, not on someone else’s server.' },
              { icon: ShieldCheck, t: 'Information only', d: 'Navras never moves money and gives no investment advice. It shows you what’s due and lets you decide.' }
            ].map(({ icon: Icon, t, d }, i) => (
              <Reveal key={t} delay={(i % 3) * 90} className="rounded-[22px] bg-white/[.06] p-5 ring-1 ring-white/10">
                <Icon size={22} strokeWidth={1.7} className="text-[#F3D9A4]" />
                <div className="mt-3 text-[16px] font-bold">{t}</div>
                <p className="mt-1 text-[13.5px] leading-snug text-white/65">{d}</p>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* 6 · how it works */}
      <section className="relative z-10 mx-auto max-w-6xl px-5 py-16 sm:py-24">
        <Reveal className="mx-auto max-w-2xl text-center">
          <Kicker>How it works</Kicker>
          <h2 className="display text-[30px] font-extrabold leading-tight sm:text-[40px]">Set it up once. It runs by itself.</h2>
        </Reveal>
        <div className="mt-10 grid gap-4 lg:grid-cols-3">
          {[
            { icon: Mail, n: '1', t: 'Connect your email', d: 'Add one forwarding rule in Gmail, Outlook, Yahoo or iCloud, guided step by step. About five minutes, no password.' },
            { icon: Wand2, n: '2', t: 'It learns your senders', d: 'In the first week Navras asks you to confirm new senders with one tap. Once it knows a pattern, it files them on its own.' },
            { icon: Sun, n: '3', t: 'Wake up to one summary', d: 'What’s due, arriving, renewing or worth knowing, every morning, with reminders on your lock screen when needed.' }
          ].map(({ icon: Icon, n, t, d }, i) => (
            <Reveal key={n} delay={i * 120} className="relative rounded-[26px] bg-white p-6 shadow-[0_20px_50px_-34px_rgba(80,50,30,.5)] ring-1 ring-[#191714]/[.06]">
              <div className="display absolute right-5 top-3 text-[64px] font-extrabold leading-none text-[#191714]/[.05]">{n}</div>
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-[#F3D9A4]"><Icon size={20} /></span>
              <div className="mt-4 text-[17px] font-extrabold">{t}</div>
              <p className="mt-1 text-[13.5px] leading-snug text-[#6E675D]">{d}</p>
            </Reveal>
          ))}
        </div>
      </section>

      {/* 7 · the promise */}
      <section className="relative z-10 bg-white/60 py-16 sm:py-24">
        <Reveal className="mx-auto max-w-3xl px-5 text-center">
          <Kicker>The promise</Kicker>
          <h2 className="display text-[30px] font-extrabold leading-tight sm:text-[40px]">The care of a paid personal assistant. For everyone.</h2>
          <p className="mx-auto mt-4 max-w-[620px] text-[15.5px] leading-relaxed text-[#4a433b]">
            Built by finance and technology professionals who wanted the discipline of a well-run office at home: every due date tracked, every renewal caught, every paper in its place. That is about a hundred hours a year handed back to you.
          </p>
          <div className="mx-auto mt-8 grid max-w-[560px] grid-cols-3 gap-3">
            {[['9', 'areas of life'], ['~100 h', 'saved a year'], ['₹0', 'free to use']].map(([v, l]) => (
              <div key={l} className="rounded-2xl bg-white p-4 ring-1 ring-[#191714]/[.06]"><div className="display text-[26px] font-extrabold">{v}</div><div className="text-[12px] text-[#6E675D]">{l}</div></div>
            ))}
          </div>
        </Reveal>
      </section>

      {/* 8 · final call */}
      <section className="relative z-10 mx-auto max-w-3xl px-5 pb-12 pt-16 text-center sm:pt-24" style={{ paddingBottom: 'calc(40px + var(--safe-bottom))' }}>
        <Reveal>
          <div className="mx-auto mb-5 grid h-16 w-16 place-items-center rounded-[22px] bg-white shadow-[0_14px_30px_-16px_rgba(80,50,30,.5)]"><NavrasMark size={40} /></div>
          <h2 className="display text-[32px] font-extrabold leading-tight sm:text-[44px]">Let the nine streams flow into one.</h2>
          <p className="mt-3 text-[15px] text-[#6E675D]">Start fresh, or look around with sample data first. Nothing is sent anywhere until you connect an inbox.</p>
          <div className="mt-7 flex justify-center">{ctas()}</div>
          <div className="mt-6 space-y-2">
            <button onClick={onLink} className="block w-full text-center text-[13px] font-semibold underline">Already use Navras on another device? Link this one</button>
            <button onClick={onPasteShare} className="block w-full text-center text-[13px] font-semibold text-[#6E675D] underline">Someone sent you a Navras link? Paste it</button>
          </div>
          <p className="mt-8 text-[11.5px] text-[#9A9184]">Shows information only. No investment advice and no payments. Examples on this page use sample data.</p>
        </Reveal>
      </section>
    </div>
  );
}
