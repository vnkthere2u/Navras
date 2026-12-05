import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { Check, Paperclip, Phone, MessageCircle, MapPin } from 'lucide-react';
import { SECTIONS } from '../lib/sections';
import { NavrasMark } from './Art';

/* ------------------------------------------------------------------------------------------------
 * Landing visuals. All values are fictitious sample data.
 * ---------------------------------------------------------------------------------------------- */

export const SPHERES = SECTIONS.filter(s => s.id !== 'today');

/** The raw email each sphere receives, and the line Navras turns it into. */
const FLOW: Record<string, { from: string; subject: string; file?: string; title: string; detail: string }> = {
  money: { from: 'Card services', subject: 'Your statement is ready', file: 'Statement_Nov.pdf', title: 'Card bill ₹18,240', detail: 'Due Friday · minimum ₹910' },
  investments: { from: 'Fund house', subject: 'Consolidated account statement', file: 'CAS.pdf', title: 'Portfolio ₹12.4 L', detail: 'Up 1.2% today' },
  bills: { from: 'Power company', subject: 'November bill generated', file: 'Bill.pdf', title: 'Electricity ₹2,310', detail: 'Due in 4 days' },
  subscriptions: { from: 'Streaming', subject: 'Your plan renews automatically', title: 'Streaming plan', detail: 'Renews on the 12th · ₹649' },
  orders: { from: 'Shop', subject: 'Order #40-1182 is out for delivery', title: 'Parcel arriving today', detail: 'By 2 pm' },
  travel: { from: 'Airline', subject: 'E-ticket · PNR 6XK2QP', file: 'Ticket.pdf', title: 'Flight to Goa', detail: 'Sat 07:10 · seat 14A' },
  health: { from: 'Pharmacy', subject: 'Your prescription order', title: 'Vitamin D', detail: 'After breakfast' },
  people: { from: 'Contacts', subject: 'Birthday: Maa', title: 'Maa’s birthday', detail: 'Sunday · wish ready' },
  notes: { from: 'Insurer', subject: 'Motor policy renewal notice', file: 'Policy.pdf', title: 'Car insurance', detail: 'Expires in 21 days' }
};

/* Stage coordinates: 420 × 580. The phone sits in the middle; emails fly in from both sides. */
const W = 420, H = 580;
const PX = 95, PY = 20, PW = 230, PH = 480;          // phone frame
const ISLAND = { x: PX + PW / 2, y: PY + 26 };          // where emails are swallowed
const STEP = 1250, FLY = 1700, HOLD = 3400;
const CYCLE = SPHERES.length * STEP + HOLD;
const START: [number, number, number][] = [           // x, y, tilt for each incoming email
  [-6, 120, -9], [330, 70, 8], [-14, 300, 6], [334, 250, -7], [-4, 450, -5], [326, 420, 9], [-10, 210, 8], [338, 520, -6], [0, 40, -6]
];
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const easeIn = (t: number) => t * t * t;
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

function useClock(cycle: number, still: number) {
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [t, setT] = useState(reduced ? still : 0);
  useEffect(() => {
    if (reduced) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => { setT((now - start) % cycle); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []); // eslint-disable-line
  return t;
}

/** Scales a fixed-size stage to the width available. */
function useFit(w: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => setK(Math.min(1.15, el.clientWidth / w));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [w]);
  return { ref, k };
}

/** Hero: nine liquid orbs circle a phone; raw emails fly in, get swallowed, and come out as a tidy brief. */
export function PhoneStage() {
  const t = useClock(CYCLE, SPHERES.length * STEP + 1200);
  const { ref, k } = useFit(W);
  const landed = SPHERES.map((_, i) => t >= i * STEP + FLY);
  const n = landed.filter(Boolean).length;
  const done = n === SPHERES.length;
  const reading = SPHERES.findIndex((_, i) => t >= i * STEP + FLY * 0.75 && t < i * STEP + FLY + 380);
  const reset = t > CYCLE - 450 ? (CYCLE - t) / 450 : 1;
  const notif = done && t > SPHERES.length * STEP + 500;

  return (
    <div ref={ref} className="relative mx-auto w-full max-w-[480px]" style={{ height: H * k }}>
      <div className="absolute left-1/2 top-0 origin-top" style={{ width: W, height: H, transform: `translateX(-50%) scale(${k})` }}>
        {/* nine juices: soft orbs drifting around the phone, brightening as their stream lands */}
        <div className="nv-orbit pointer-events-none absolute inset-0">
          {SPHERES.map((s, i) => {
            const a = (i / SPHERES.length) * Math.PI * 2;
            const on = landed[i] && reset === 1;
            return (
              <div key={s.id} className="nv-bob absolute rounded-full" style={{
                left: W / 2 + Math.cos(a) * 185 - 42, top: H / 2 - 20 + Math.sin(a) * 230 - 42, width: 76, height: 76,
                background: `radial-gradient(circle at 35% 30%, #fff9, ${s.deep} 55%, ${s.color}55)`,
                filter: 'blur(7px)', opacity: on ? 0.9 : 0.35, transition: 'opacity .6s', animationDelay: `${i * -0.7}s`
              }} />
            );
          })}
        </div>

        {/* phone */}
        <div className="absolute rounded-[42px] bg-[#191714] p-[9px] shadow-[0_40px_80px_-30px_rgba(40,25,10,.55),0_0_0_1px_rgba(255,255,255,.08)_inset]" style={{ left: PX, top: PY, width: PW, height: PH }}>
          <div className="relative h-full overflow-hidden rounded-[34px] bg-[#F6F1EA]">
            {/* status bar */}
            <div className="flex items-center justify-between px-5 pt-2.5 text-[10.5px] font-bold"><span>7:40</span><span className="tracking-widest">•••</span></div>
            {/* dynamic island that reads each email */}
            <div className="absolute left-1/2 top-[7px] flex -translate-x-1/2 items-center gap-1.5 overflow-hidden rounded-full bg-[#191714] text-white transition-all duration-300"
              style={{ width: reading >= 0 ? 168 : 74, height: reading >= 0 ? 26 : 20, boxShadow: reading >= 0 ? `0 0 0 3px ${SPHERES[reading].deep}` : 'none' }}>
              {reading >= 0 && (
                <div className="flex w-full items-center gap-1.5 whitespace-nowrap px-2 text-[9.5px] font-semibold">
                  <span className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-white"><NavrasMark size={11} /></span>
                  <span className="truncate">Reading · {FLOW[SPHERES[reading].id].from}</span>
                </div>
              )}
            </div>
            {/* brief */}
            <div className="px-3.5 pt-5" style={{ opacity: reset }}>
              <div className="text-[10px] font-semibold text-[#6E675D]">Monday · good morning, Priya</div>
              <div className="mt-0.5 flex items-end justify-between">
                <div className="display text-[19px] font-extrabold leading-tight">Your day,<br />sorted.</div>
                <MiniMark fills={landed} />
              </div>
              <div className="mt-1.5 flex items-center gap-1.5 text-[9.5px] font-bold text-[#6E675D]">
                <span className={clsx('rounded-full px-1.5 py-0.5', done ? 'bg-[#2F6B2A] text-white' : 'bg-[#191714]/[.07]')}>{done ? '✓ All 9 handled' : `${n} of 9 handled`}</span>
                <span>· 0 emails to open</span>
              </div>
              <div className="relative mt-2.5 space-y-1.5">
                {SPHERES.map((s, i) => ({ s, i })).filter(x => landed[x.i]).reverse().slice(0, 6).map(({ s, i }, pos) => {
                  const f = FLOW[s.id], Icon = s.icon;
                  return (
                    <div key={`${s.id}-${i}`} className="nv-card flex items-center gap-2 rounded-[14px] bg-white px-2 py-1.5 shadow-[0_6px_14px_-10px_rgba(60,40,20,.5)]" style={{ opacity: pos > 4 ? 0.35 : 1 }}>
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[9px]" style={{ background: s.pastel }}><Icon size={14} strokeWidth={1.8} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[11px] font-bold leading-tight">{f.title}</span>
                        <span className="block truncate text-[9.5px] text-[#6E675D]">{f.detail}</span>
                      </span>
                      <Check size={12} strokeWidth={3} className="shrink-0 text-[#2F6B2A]" />
                    </div>
                  );
                })}
              </div>
            </div>
            {/* lock-screen style nudge once everything is sorted */}
            <div className="absolute inset-x-2.5 top-9 rounded-[16px] bg-white/[.97] ring-1 ring-[#191714]/[.06] p-2.5 shadow-[0_12px_30px_-12px_rgba(0,0,0,.45)] transition-all duration-500"
              style={{ transform: notif && reset === 1 ? 'translateY(0)' : 'translateY(-140%)', opacity: notif ? reset : 0 }}>
              <div className="flex items-center gap-2">
                <span className="grid h-6 w-6 place-items-center rounded-[7px] bg-white shadow-sm"><NavrasMark size={15} /></span>
                <span className="text-[10px] font-bold">NAVRAS</span><span className="ml-auto text-[9px] text-[#6E675D]">now</span>
              </div>
              <div className="mt-1 text-[11px] font-bold">Card bill ₹18,240 is due Friday</div>
              <div className="text-[10px] text-[#4a433b]">Plus a parcel by 2 pm and Maa’s birthday on Sunday.</div>
            </div>
          </div>
        </div>

        {/* raw emails flying in */}
        {SPHERES.map((s, i) => {
          const p = (t - i * STEP) / FLY;
          if (p < -0.25 || p > 1) return null;
          const appear = clamp((p + 0.25) / 0.2);
          const q = clamp(p);
          const [sx, sy, tilt] = START[i];
          const e = easeIn(q), side = sx < W / 2 ? -1 : 1;
          const cx = (sx + ISLAND.x) / 2 + side * 70, cy = Math.min(sy, ISLAND.y) - 40;
          const u = 1 - e;
          const x = u * u * sx + 2 * u * e * cx + e * e * (ISLAND.x - 64);
          const y = u * u * sy + 2 * u * e * cy + e * e * ISLAND.y - 20;
          const f = FLOW[s.id];
          return (
            <div key={s.id} className="absolute w-[128px] rounded-[12px] bg-white p-2 text-[9.5px] shadow-[0_14px_30px_-14px_rgba(40,25,10,.55)] ring-1 ring-[#191714]/[.06]"
              style={{ left: x, top: y, opacity: appear * (1 - easeIn(clamp((q - 0.7) / 0.3))), transform: `rotate(${tilt * (1 - easeOut(q))}deg) scale(${1 - 0.65 * e})`, transformOrigin: 'center' }}>
              <div className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full" style={{ background: s.color }} /><span className="truncate font-bold">{f.from}</span></div>
              <div className="mt-0.5 line-clamp-2 leading-tight text-[#4a433b]">{f.subject}</div>
              {f.file && <div className="mt-1 flex items-center gap-1 truncate rounded-md bg-[#F6F1EA] px-1.5 py-0.5 text-[8.5px] font-semibold text-[#6E675D]"><Paperclip size={9} /> {f.file}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** The Navras mark whose nine squares light up in each sphere's colour as its email is handled. */
function MiniMark({ fills }: { fills: boolean[] }) {
  const pts: [number, number][] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) pts.push([c, r]);
  return (
    <svg width={38} height={38} viewBox="0 0 40 40" aria-hidden>
      <g transform="rotate(45 20 20)">
        {pts.map(([c, r], k) => {
          const s = c === 1 && r === 1 ? 8.4 : 7.4;
          const x = 5.75 + c * 9.5 + (9.5 - s) / 2, y = 5.75 + r * 9.5 + (9.5 - s) / 2;
          return <rect key={k} x={x} y={y} width={s} height={s} rx={2.6} fill={fills[k] ? SPHERES[k].color : '#191714'} fillOpacity={fills[k] ? 1 : 0.1} style={{ transition: 'fill .4s, fill-opacity .4s' }} />;
        })}
      </g>
    </svg>
  );
}

/** Rotating words: "Never miss a ___ again." */
const MISS = [['card due date', 'money'], ['delivery', 'orders'], ['renewal', 'subscriptions'], ['birthday', 'people'], ['flight', 'travel'], ['dose', 'health'], ['bill', 'bills'], ['policy expiry', 'notes'], ['dividend', 'investments']] as const;
export function NeverMiss() {
  const [i, setI] = useState(0);
  useEffect(() => { const h = setInterval(() => setI(v => (v + 1) % MISS.length), 1900); return () => clearInterval(h); }, []);
  const s = SPHERES.find(x => x.id === MISS[i][1])!;
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2">
      <span>Never miss a</span>
      <span key={i} className="nv-word inline-block rounded-xl px-2.5 font-extrabold" style={{ background: s.pastel, color: s.color }}>{MISS[i][0]}</span>
      <span>again.</span>
    </span>
  );
}

/** P-Track visual: a cycle ring with the current day marked. */
export function CycleRing() {
  const segs = [['#E11D48', 5], ['#7C3AED', 6], ['#0EA5E9', 5], ['#0284C7', 1], ['#F59E0B', 11]] as const;
  const total = 28, r = 62, c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <svg viewBox="0 0 160 160" width={150} height={150} className="h-[150px] w-[150px] shrink-0" aria-hidden>
      <circle cx={80} cy={80} r={r} fill="none" stroke="#fff" strokeWidth={16} />
      {segs.map(([col, d], i) => {
        const len = (d / total) * c - 2.5, off = -(acc / total) * c;
        acc += d;
        return <circle key={i} cx={80} cy={80} r={r} fill="none" stroke={col} strokeWidth={16} strokeLinecap="round" strokeDasharray={`${len} ${c}`} strokeDashoffset={off} transform="rotate(-90 80 80)" opacity={0.85} />;
      })}
      <g className="nv-spin-slow" style={{ transformOrigin: '80px 80px' }}>
        <circle cx={80 + r * Math.cos((14 / 28) * 2 * Math.PI - Math.PI / 2)} cy={80 + r * Math.sin((14 / 28) * 2 * Math.PI - Math.PI / 2)} r={10} fill="#fff" stroke="#0284C7" strokeWidth={4} />
      </g>
      <text x={80} y={74} textAnchor="middle" fontSize="11" fontWeight="700" fill="#6E675D">Day</text>
      <text x={80} y={98} textAnchor="middle" fontSize="28" fontWeight="800" fill="#191714">14</text>
    </svg>
  );
}

/** SOS visual: the big red button with pulses and the three channels it fires. */
export function SosVisual() {
  return (
    <div className="relative grid h-[150px] w-full place-items-center">
      <span className="nv-ping absolute h-24 w-24 rounded-full bg-red-500/30" />
      <span className="nv-ping absolute h-24 w-24 rounded-full bg-red-500/25" style={{ animationDelay: '.8s' }} />
      <span className="relative grid h-24 w-24 place-items-center rounded-full bg-red-600 text-[22px] font-black tracking-wider text-white shadow-[0_14px_30px_-10px_rgba(220,38,38,.9)]">SOS</span>
      {[{ I: Phone, l: 'Call', x: '8%', y: '12%' }, { I: MessageCircle, l: 'WhatsApp', x: '70%', y: '8%' }, { I: MessageCircle, l: 'SMS to all', x: '4%', y: '70%' }, { I: MapPin, l: 'Live location', x: '66%', y: '74%' }].map(({ I, l, x, y }, i) => (
        <span key={l} className="nv-bob absolute flex items-center gap-1 rounded-full bg-white px-2 py-1 text-[10.5px] font-bold shadow-sm" style={{ left: x, top: y, animationDelay: `${i * -0.6}s` }}><I size={11} className="text-red-600" /> {l}</span>
      ))}
    </div>
  );
}

/** A day with Navras: what your assistant does for you, hour by hour. */
export const DAY = [
  { time: '7:40 am', id: 'money', head: 'Over chai, one glance.', body: 'Your card bill is ₹18,240, due Friday. The electricity bill is in. A parcel lands by 2 pm. You didn’t open a single email.' },
  { time: '9:00 am', id: 'travel', head: 'Saturday’s trip, ready.', body: 'PNR, seat 14A and the 07:10 departure are on the card, leg by leg. Check-in reminder set.' },
  { time: '1:30 pm', id: 'health', head: '“Vitamin D, after lunch.”', body: 'Reminders follow your meal times, not a random alarm.' },
  { time: '6:15 pm', id: 'subscriptions', head: 'A renewal, caught in time.', body: 'The streaming plan renews on the 12th for ₹649. Keep it or cancel it, you decide before you’re charged.' },
  { time: '9:00 pm', id: 'people', head: 'Maa’s birthday is Sunday.', body: 'A warm wish is written and ready to send on WhatsApp.' }
] as const;

