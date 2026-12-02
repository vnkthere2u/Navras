import { useEffect, useState, type ReactNode, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { ChevronLeft, X, Check, Copy, Mail, ArrowUpRight } from 'lucide-react';
import { Art, type ArtName } from './Art';
import { useStore } from '../lib/store';
import type { SectionMeta } from '../lib/sections';
import type { SourceRef, Provider } from '../lib/types';

export function Screen({ title, lead, subtitle, accent, back = true, actions, children, hero }: {
  title: string; lead?: string; subtitle?: string; accent?: SectionMeta; back?: boolean; actions?: ReactNode; children: ReactNode; hero?: ReactNode;
}) {
  const goBack = useStore(s => s.back);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 40);
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  return (
    <div className="relative z-10 min-h-dvh" style={{ paddingBottom: 'calc(150px + var(--safe-bottom))' }}>
      <header className={clsx('sticky top-0 z-30 transition-all', scrolled ? 'glass shadow-[0_1px_0_rgba(25,23,20,.06)]' : '')} style={{ paddingTop: 'var(--safe-top)' }}>
        <div className="flex h-14 items-center gap-2 px-4">
          <div className="w-11">
            {back && (
              <button onClick={goBack} className="pressable grid h-10 w-10 place-items-center rounded-full bg-white shadow-[0_4px_14px_-8px_rgba(80,50,30,.4)]" aria-label="Back">
                <ChevronLeft size={20} />
              </button>
            )}
          </div>
          <div className="kicker flex-1 truncate text-center">{scrolled ? `${lead ? lead + ' ' : ''}${title}` : accent?.label ?? ''}</div>
          <div className="flex min-w-11 justify-end gap-2">{actions}</div>
        </div>
      </header>
      <div className="rise px-6 pt-3 pb-5">
        <h1 className="display text-[33px] leading-[1.06]">
          {lead ? <><span className="font-light">{lead}</span><br /><span className="font-extrabold">{title}</span></> : <span className="font-extrabold">{title}</span>}
        </h1>
        {subtitle && <p className="mt-2 text-[13.5px] text-[#6E675D]">{subtitle}</p>}
      </div>
      {hero}
      <div className="space-y-4 px-3">{children}</div>
    </div>
  );
}

/** Pastel square with the section's line icon. */
export function IconTile({ meta, size = 36, className }: { meta: SectionMeta; size?: number; className?: string }) {
  const Icon = meta.icon;
  return (
    <div className={clsx('grid shrink-0 place-items-center', className)} style={{ width: size, height: size, borderRadius: size * 0.34, background: meta.pastel, color: '#191714' }}>
      <Icon size={size * 0.48} strokeWidth={1.7} />
    </div>
  );
}

export function Card({ children, className, onClick, style }: { children: ReactNode; className?: string; onClick?: () => void; style?: CSSProperties }) {
  return (
    <div onClick={onClick} style={style} className={clsx('card rise', onClick && 'pressable cursor-pointer', className)}>
      {children}
    </div>
  );
}

/** Newspaper-style section label: double rule, small caps in vermilion. */
export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="rule-double mx-3 flex items-center justify-between pt-2">
      <h2 className="kicker !text-[#B4441C]">{children}</h2>
      {action && <div className="kicker">{action}</div>}
    </div>
  );
}

/** Pastel summary tile (Blend 1): small-caps label, serif number, optional line art + arrow. */
export function StatTile({ label, value, sub, bg, deep, art, onClick, className, big }: {
  label: string; value: ReactNode; sub?: ReactNode; bg: string; deep?: string; art?: ArtName; onClick?: () => void; className?: string; big?: boolean;
}) {
  return (
    <div onClick={onClick} className={clsx('rise relative overflow-hidden rounded-[28px] p-4', onClick && 'pressable cursor-pointer', className)} style={{ background: bg, minHeight: big ? 150 : 124 }}>
      <div className="kicker !text-[#191714]/60">{label}</div>
      <div className={clsx('serif num mt-1.5 leading-none', big ? 'text-[42px]' : 'text-[32px]')}>{value}</div>
      {sub && <div className={clsx('mt-1.5 text-[12px] font-semibold text-[#191714]/65', art && 'pr-14')}>{sub}</div>}
      {art && <Art name={art} size={big ? 52 : 44} className="absolute right-3 bottom-2.5 opacity-90" />}
      {onClick && !art && deep && <div className="absolute right-3 bottom-3 grid h-9 w-9 place-items-center rounded-full" style={{ background: deep }}><ArrowUpRight size={16} /></div>}
    </div>
  );
}

/** One ledger line: serif name + small-caps detail, dotted leader, serif amount. */
export function LedgerRow({ name, detail, amount, amountClass, tag, onClick, trailing, sans }: {
  name: ReactNode; detail?: ReactNode; amount?: ReactNode; amountClass?: string; tag?: ReactNode; onClick?: () => void; trailing?: ReactNode; sans?: boolean;
}) {
  if (sans) {
    // Clean card-style row (Today): same type as the tiles, no leaders.
    return (
      <div onClick={onClick} className={clsx('flex items-center gap-3 border-b border-[#EAE2D7] py-3', onClick && 'pressable cursor-pointer')}>
        <div className="min-w-0 flex-1">
          <div className="display truncate text-[15.5px] font-bold leading-tight">{name}</div>
          {(detail || tag) && <div className="display mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[12.5px] font-medium text-[#6E675D]">{detail}{tag}</div>}
        </div>
        {amount != null && <span className={clsx('display num shrink-0 text-[15.5px] font-bold', amountClass)}>{amount}</span>}
        {trailing}
      </div>
    );
  }
  return (
    <div onClick={onClick} className={clsx('ledger-row', onClick && 'pressable cursor-pointer')}>
      <div className="min-w-0 shrink">
        <div className="serif truncate text-[19px] leading-tight">{name}</div>
        {(detail || tag) && <div className="kicker mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 !text-[9.5px]">{detail}{tag}</div>}
      </div>
      <span className="ledger-leader" />
      {amount != null && <span className={clsx('serif num shrink-0 text-[19px]', amountClass)}>{amount}</span>}
      {trailing}
    </div>
  );
}

export function Ledger({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx('px-3 [&>.ledger-row:last-child]:border-b-0', className)}>{children}</div>;
}

export function Pill({ children, tone = 'slate', className }: { children: ReactNode; tone?: 'slate' | 'red' | 'amber' | 'green' | 'indigo' | 'violet' | 'sky' | 'rose'; className?: string }) {
  const tones: Record<string, string> = {
    slate: 'bg-slate-100 text-slate-600', red: 'bg-red-50 text-red-600', amber: 'bg-amber-50 text-amber-700',
    green: 'bg-emerald-50 text-emerald-700', indigo: 'bg-indigo-50 text-indigo-700', violet: 'bg-violet-50 text-violet-700',
    sky: 'bg-sky-50 text-sky-700', rose: 'bg-rose-50 text-rose-700'
  };
  return <span className={clsx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-semibold', tones[tone], className)}>{children}</span>;
}

export function dueTone(days: number | undefined): 'red' | 'amber' | 'slate' | 'green' {
  if (days == null) return 'slate';
  if (days < 0) return 'red';
  if (days <= 3) return 'red';
  if (days <= 7) return 'amber';
  return 'slate';
}

export function Ring({ value, size = 56, stroke = 6, color = '#6366F1', track = '#EEF0F6', children }: { value: number; size?: number; stroke?: number; color?: string; track?: string; children?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v)} style={{ transition: 'stroke-dashoffset .8s cubic-bezier(.2,.9,.25,1)' }} />
      </svg>
      <div className="absolute inset-0 grid place-items-center">{children}</div>
    </div>
  );
}

export function Donut({ parts, size = 132, stroke = 16, center }: { parts: { value: number; color: string }[]; size?: number; stroke?: number; center?: ReactNode }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="#EEF0F6" strokeWidth={stroke} fill="none" />
        {parts.map((p, i) => {
          const len = (p.value / total) * c;
          const el = <circle key={i} cx={size / 2} cy={size / 2} r={r} stroke={p.color} strokeWidth={stroke} fill="none" strokeDasharray={`${Math.max(0, len - 2)} ${c}`} strokeDashoffset={-acc} strokeLinecap="butt" />;
          acc += len;
          return el;
        })}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{center}</div>
    </div>
  );
}

export function Sparkline({ points, color = '#fff', width = 120, height = 36, fill = true }: { points: number[]; color?: string; width?: number; height?: number; fill?: boolean }) {
  if (points.length < 2) return null;
  const min = Math.min(...points), max = Math.max(...points);
  const sx = (i: number) => (i / (points.length - 1)) * width;
  const sy = (v: number) => height - 3 - ((v - min) / (max - min || 1)) * (height - 6);
  const d = points.map((v, i) => `${i ? 'L' : 'M'}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`).join(' ');
  return (
    <svg width={width} height={height} className="overflow-visible">
      {fill && <path d={`${d} L${width},${height} L0,${height} Z`} fill={color} opacity={0.15} />}
      <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={sx(points.length - 1)} cy={sy(points[points.length - 1])} r={3} fill={color} />
    </svg>
  );
}

export function Bar({ value, color, className }: { value: number; color: string; className?: string }) {
  return (
    <div className={clsx('h-1.5 w-full overflow-hidden rounded-full bg-slate-100', className)}>
      <div className="h-full rounded-full" style={{ width: `${Math.max(2, Math.min(100, value * 100))}%`, background: color, transition: 'width .8s cubic-bezier(.2,.9,.25,1)' }} />
    </div>
  );
}

export function Row({ icon, title, subtitle, right, onClick, className }: { icon?: ReactNode; title: ReactNode; subtitle?: ReactNode; right?: ReactNode; onClick?: () => void; className?: string }) {
  return (
    <div onClick={onClick} className={clsx('flex items-center gap-3 px-4 py-3.5', onClick && 'pressable cursor-pointer active:bg-slate-50', className)}>
      {icon}
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-semibold tracking-[-0.01em]">{title}</div>
        {subtitle && <div className="truncate text-[12.5px] text-slate-500">{subtitle}</div>}
      </div>
      {right}
    </div>
  );
}

export function Divider() { return <div className="mx-4 h-px bg-slate-100" />; }

export function Empty({ icon, title, body, action }: { icon: ReactNode; title: string; body: string; action?: ReactNode }) {
  return (
    <Card className="flex flex-col items-center px-6 py-10 text-center">
      <div className="mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-slate-50 text-slate-400">{icon}</div>
      <div className="text-[16px] font-semibold">{title}</div>
      <p className="mt-1 max-w-[260px] text-[13px] text-slate-500">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </Card>
  );
}

export function Button({ children, onClick, variant = 'primary', className, disabled, type = 'button', full }: {
  children: ReactNode; onClick?: () => void; variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; className?: string; disabled?: boolean; type?: 'button' | 'submit'; full?: boolean;
}) {
  const v = {
    primary: 'text-white bg-[#191714] shadow-[0_10px_22px_-12px_rgba(25,23,20,.8)]',
    secondary: 'bg-white text-[#191714] ring-1 ring-[#191714]/12',
    ghost: 'bg-[#191714]/5 text-[#191714]',
    danger: 'bg-red-50 text-red-600'
  }[variant];
  return (
    <button type={type} disabled={disabled} onClick={onClick} className={clsx('pressable inline-flex h-11 items-center justify-center gap-2 rounded-2xl px-5 text-[14.5px] font-semibold display disabled:opacity-50', v, full && 'w-full', className)}>
      {children}
    </button>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.body.dataset.sheet = 'open';
    return () => { document.body.style.overflow = prev; delete document.body.dataset.sheet; };
  }, [open]);
  if (!open) return null;
  // Rendered into <body> so it always sits above the tab bar, whatever the screen's stacking.
  return createPortal(
    <div className="fixed inset-0 z-[70]">
      <div className="fade absolute inset-0 bg-slate-900/35 backdrop-blur-[2px]" onClick={onClose} />
      <div className="sheet absolute inset-x-0 bottom-0 mx-auto flex max-h-[90dvh] max-w-lg flex-col rounded-t-[28px] bg-white">
        <div className="shrink-0 px-5 pt-3">
          <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-200" />
          {title && (
            <div className="mb-4 flex items-center justify-between gap-3">
              <h3 className="display min-w-0 truncate text-[21px] font-extrabold">{title}</h3>
              <button onClick={onClose} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-500" aria-label="Close"><X size={17} /></button>
            </div>
          )}
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-5" style={{ paddingBottom: 'calc(28px + max(var(--safe-bottom), 16px))' }}>
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}

export function Field({ label, children, hint, group }: { label: string; children: ReactNode; hint?: string; group?: boolean }) {
  // `group` = a set of buttons: render a <div> so tapping the caption doesn't press the first button.
  const Tag = group ? 'div' : 'label';
  return (
    <Tag className="block">
      <div className="mb-1.5 text-[12.5px] font-semibold text-slate-600">{label}</div>
      {children}
      {hint && <div className="mt-1 text-[11.5px] text-slate-400">{hint}</div>}
    </Tag>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex rounded-2xl bg-[#191714]/[.06] p-1">
      {options.map(o => (
        <button key={o.value} onClick={() => onChange(o.value)} className={clsx('flex-1 rounded-xl py-2 text-[13px] font-semibold transition-all', value === o.value ? 'bg-[#191714] text-white shadow-sm' : 'text-[#6E675D]')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      onClick={async e => { e.stopPropagation(); try { await navigator.clipboard.writeText(text); } catch { /* ignore */ } setDone(true); setTimeout(() => setDone(false), 1400); }}
      className="pressable inline-flex items-center gap-1.5 rounded-xl bg-[#191714] px-3 py-1.5 text-[12.5px] font-semibold text-white"
    >
      {done ? <Check size={14} /> : <Copy size={14} />} {done ? 'Copied' : label}
    </button>
  );
}

const PROVIDER_COLORS: Record<Provider, string> = { gmail: '#EA4335', outlook: '#0A64D8', yahoo: '#6001D2', icloud: '#3693F3', zoho: '#E42527', rediff: '#D7141A', other: '#64748B' };
export const providerColor = (p: Provider) => PROVIDER_COLORS[p];

export function ProviderBadge({ provider, size = 36 }: { provider: Provider; size?: number }) {
  const letter = { gmail: 'G', outlook: 'O', yahoo: 'Y!', icloud: '', zoho: 'Z', rediff: 'r', other: '' }[provider];
  return (
    <div className="grid shrink-0 place-items-center rounded-[12px] font-bold text-white" style={{ width: size, height: size, background: PROVIDER_COLORS[provider], fontSize: size * 0.4 }}>
      {letter || <Mail size={size * 0.5} />}
    </div>
  );
}

/** Tiny provenance chip: which mailbox an item came from. */
export function SampleTag() {
  return <span className="inline-flex shrink-0 items-center rounded-md border border-dashed border-amber-400 bg-amber-50 px-1.5 py-px text-[9.5px] font-bold tracking-wider text-amber-700 uppercase">Sample</span>;
}

/** Tiny provenance chip: which mailbox an item came from (and a SAMPLE tag for demo data). */
export function SourceChip({ source }: { source: SourceRef }) {
  const mb = useStore(s => s.data.mailboxes.find(m => m.id === source.mailboxId));
  const tag = source.sample ? <SampleTag /> : null;
  if (!mb) {
    const label = { manual: 'Added by you', share: 'Imported file', calendar: 'Calendar', demo: 'Sample', email: 'Email' }[source.channel];
    return <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">{tag}{label}</span>;
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
      {tag}
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: PROVIDER_COLORS[mb.provider] }} />
      {mb.label}
    </span>
  );
}

export function Toasts() {
  const toasts = useStore(s => s.toasts);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[60] flex flex-col items-center gap-2 px-4" style={{ paddingTop: 'calc(12px + var(--safe-top))' }}>
      {toasts.map(t => (
        <div key={t.id} className={clsx('rise glass pointer-events-auto max-w-sm rounded-2xl px-4 py-2.5 text-[13.5px] font-medium shadow-lg ring-1 ring-slate-900/5', t.tone === 'err' ? 'text-red-700' : t.tone === 'warn' ? 'text-amber-800' : 'text-slate-800')}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
