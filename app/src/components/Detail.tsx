import type { ReactNode } from 'react';
import { Mail, Trash2, ChevronDown } from 'lucide-react';
import { useStore } from '../lib/store';
import type { SourceRef, EntityType, SectionId } from '../lib/types';
import { MOVABLE } from '../lib/convert';
import { section as sectionMeta } from '../lib/sections';
import { Sheet, Button, providerColor } from './ui';
import { longDate } from '../lib/format';

export function KV({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <div className="overflow-hidden rounded-2xl bg-[#F6F1EC]">
      {rows.filter(([, v]) => v != null && v !== '' && v !== '—').map(([k, v], i) => (
        <div key={k} className={`flex items-center justify-between gap-4 px-4 py-3 ${i ? 'border-t border-[#EAE2D7]' : ''}`}>
          <span className="text-[13px] text-slate-500">{k}</span>
          <span className="num text-right text-[14px] font-semibold">{v}</span>
        </div>
      ))}
    </div>
  );
}

export function SourceBlock({ source }: { source: SourceRef }) {
  const mb = useStore(s => s.data.mailboxes.find(m => m.id === source.mailboxId));
  return (
    <div className="flex items-start gap-3">
      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white" style={{ background: mb ? providerColor(mb.provider) : '#94A3B8' }}><Mail size={16} /></div>
      <div className="min-w-0 text-[12.5px] leading-relaxed">
        <div className="font-semibold text-slate-700">{mb ? `${mb.label} · ${mb.address}` : CHANNEL[source.channel]}{source.sample && <span className="ml-1.5 rounded border border-dashed border-amber-400 bg-amber-50 px-1 text-[11px] text-amber-700">Sample</span>}</div>
        {source.sender && <div className="truncate text-slate-500">From: {source.sender}</div>}
        {source.subject && <div className="truncate text-slate-500">“{source.subject}”</div>}
        {source.receivedAt && <div className="text-slate-400">{longDate(source.receivedAt)}</div>}
      </div>
    </div>
  );
}

const CHANNEL: Record<SourceRef['channel'], string> = { manual: 'Added by you', share: 'Shared to Navras', calendar: 'Calendar import', demo: 'Sample data', email: 'Email' } as any;

/** Where an item came from and "move to another section", folded into one slim line under the
 *  content (tap to open), so the card is about what it says, not its paperwork. */
export function MoreAbout({ source, move, onMoved }: { source?: SourceRef; move?: { type: EntityType; id: string; current: SectionId }; onMoved: () => void }) {
  const mb = useStore(s => s.data.mailboxes.find(m => m.id === source?.mailboxId));
  if (!source && !move) return null;
  const from = source ? (mb ? mb.label : CHANNEL[source.channel]) : undefined;
  const when = source?.receivedAt ? longDate(source.receivedAt).replace(/^\w+,\s*/, '') : undefined;
  return (
    <details className="group mt-3 rounded-2xl bg-[#191714]/[.03] px-4 [&_summary::-webkit-details-marker]:hidden">
      <summary className="flex cursor-pointer list-none items-center gap-2 py-2.5 text-[12.5px] text-slate-500">
        <Mail size={13} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate">{[from, when].filter(Boolean).join(' · ')}{move ? ' · Move to another section' : ''}</span>
        <ChevronDown size={15} className="shrink-0 transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-3 pb-3">
        {source && <SourceBlock source={source} />}
        {move && <MoveTo {...move} onMoved={onMoved} />}
      </div>
    </details>
  );
}

/** "Move to" chips: re-file an item in another section (e.g. bill ↔ subscription). */
export function MoveTo({ type, id, current, onMoved }: { type: EntityType; id: string; current: SectionId; onMoved: () => void }) {
  const move = useStore(s => s.moveItem);
  return (
    <div>
      <div className="mb-2 text-[11px] font-bold tracking-wider text-slate-400 uppercase">Wrong section? Move to</div>
      <div className="flex flex-wrap gap-2">
        {MOVABLE.filter(s => s !== current).map(s => {
          const m = sectionMeta(s);
          return <button key={s} onClick={async () => { await move(type, id, s); onMoved(); }} className="pressable rounded-full px-3 py-1.5 text-[12.5px] font-semibold" style={{ background: m.soft, color: m.color }}>{m.label}</button>;
        })}
      </div>
    </div>
  );
}

export function DetailSheet({ open, onClose, title, header, rows, source, actions, onDelete, move }: {
  open: boolean; onClose: () => void; title: string; header?: ReactNode; rows: [string, ReactNode][]; source?: SourceRef; actions?: ReactNode; onDelete?: () => void;
  move?: { type: EntityType; id: string; current: SectionId };
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {header}
      <KV rows={rows} />
      <MoreAbout source={source} move={move} onMoved={onClose} />
      <div className="mt-5 space-y-2.5">
        {actions}
        {onDelete && <Button full variant="danger" onClick={() => { onDelete(); onClose(); }}><Trash2 size={16} /> Remove</Button>}
      </div>
    </Sheet>
  );
}
