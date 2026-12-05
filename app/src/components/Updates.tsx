// "What changed": every email that added or updated something leaves an entry here. Today shows the
// ones not yet dismissed; the Updates screen keeps the full history (6 months).
import { useState } from 'react';
import clsx from 'clsx';
import { Bell, CheckCheck, ChevronRight, Package, Plus, Receipt, RefreshCw, Wallet, X, XCircle, Inbox } from 'lucide-react';
import { useStore, type Route } from '../lib/store';
import { Screen, Card, Segmented } from './ui';
import { section } from '../lib/sections';
import type { UpdateEntry } from '../lib/types';

const KIND: Record<UpdateEntry['kind'], { icon: typeof Bell; tone: string; word: string }> = {
  new: { icon: Plus, tone: '#2F6B2A', word: 'New' },
  changed: { icon: RefreshCw, tone: '#1D4F91', word: 'Updated' },
  paid: { icon: Wallet, tone: '#2F6B2A', word: 'Paid' },
  status: { icon: Package, tone: '#8A5A00', word: 'Status' },
  cancelled: { icon: XCircle, tone: '#B4441C', word: 'Cancelled' },
  review: { icon: Inbox, tone: '#6B3FA0', word: 'Review' }
};

export const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
};

const markSeen = (ids: string[] | 'all') => useStore.getState().update(d => {
  for (const u of d.updates ?? []) if (ids === 'all' || ids.includes(u.id)) u.seen = true;
});

/** Open the screen (and item) an update is about. */
function openUpdate(u: UpdateEntry) {
  markSeen([u.id]);
  if (u.tab) sessionStorage.setItem(u.tab[0], u.tab[1]);
  if (u.itemId) sessionStorage.setItem('navras.focus', u.itemId);
  useStore.getState().go({ name: u.route } as Route);
}

function Row({ u, onDismiss, compact }: { u: UpdateEntry; onDismiss?: () => void; compact?: boolean }) {
  const k = KIND[u.kind] ?? KIND.changed;
  const I = k.icon;
  let pastel = '#EEE8E0';
  try { if (u.route !== 'inbox') pastel = section(u.route as any).pastel; } catch { /* not a section */ }
  return (
    <div className="flex items-start gap-3 py-2.5">
      <button onClick={() => openUpdate(u)} className="pressable flex min-w-0 flex-1 items-start gap-3 text-left">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full" style={{ background: pastel, color: k.tone }}><I size={16} strokeWidth={2.2} /></span>
        <span className="min-w-0 flex-1">
          <span className={clsx('block text-[13.5px] font-semibold leading-snug', compact ? 'line-clamp-2' : '')}>{u.title}</span>
          <span className="mt-0.5 block text-[11.5px] text-[#6E675D]">
            <b style={{ color: k.tone }}>{k.word}</b>{u.detail ? ` · ${u.detail}` : ''} · {ago(u.at)}
          </span>
        </span>
        {!onDismiss && <ChevronRight size={16} className="mt-2.5 shrink-0 text-[#B9B0A4]" />}
      </button>
      {onDismiss && <button onClick={onDismiss} aria-label="Dismiss" className="pressable grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#191714]/[.05] text-[#6E675D]"><X size={14} /></button>}
    </div>
  );
}

/** Today: updates not dismissed yet. */
export function UpdatesCard() {
  const updates = useStore(s => s.data.updates);
  const go = useStore(s => s.go);
  const [more, setMore] = useState(false);
  const fresh = (updates ?? []).filter(u => !u.seen);
  if (!fresh.length) return null;
  const shown = more ? fresh : fresh.slice(0, 3);
  return (
    <div className="rise rounded-[26px] bg-white px-4 pb-2 pt-3.5 shadow-[0_6px_20px_-14px_rgba(80,50,30,.5)]">
      <div className="flex items-center gap-2">
        <Bell size={16} className="text-[#B4441C]" />
        <span className="flex-1 text-[14.5px] font-bold">Latest updates <span className="ml-1 rounded-full bg-[#B4441C] px-1.5 py-0.5 text-[10.5px] font-bold text-white">{fresh.length}</span></span>
        <button onClick={() => markSeen('all')} className="text-[12px] font-semibold text-[#6E675D] underline">Clear</button>
        <button onClick={() => go({ name: 'updates' } as Route)} className="text-[12px] font-semibold underline">History</button>
      </div>
      <div className="mt-1 divide-y divide-[#EFE8DF]">
        {shown.map(u => <Row key={u.id} u={u} compact onDismiss={() => markSeen([u.id])} />)}
      </div>
      {fresh.length > 3 && <button onClick={() => setMore(v => !v)} className="kicker block w-full py-2 text-center">{more ? 'Show fewer' : `+ ${fresh.length - 3} more`}</button>}
    </div>
  );
}

/** Full history of updates, newest first, grouped by day. */
export function UpdatesScreen() {
  const updates = useStore(s => s.data.updates) ?? [];
  const [filter, setFilter] = useState<'all' | 'new'>('all');
  const list = filter === 'new' ? updates.filter(u => !u.seen) : updates;
  const groups: [string, UpdateEntry[]][] = [];
  for (const u of list) {
    const day = new Date(u.at).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
    const g = groups.find(x => x[0] === day);
    if (g) g[1].push(u); else groups.push([day, [u]]);
  }
  return (
    <Screen lead="What’s" title="updated" subtitle="Everything your emails added or changed, newest first. Kept for 6 months.">
      <div className="flex items-center gap-2">
        <div className="flex-1"><Segmented value={filter} onChange={setFilter} options={[{ value: 'all', label: `All (${updates.length})` }, { value: 'new', label: `Not seen (${updates.filter(u => !u.seen).length})` }]} /></div>
        {updates.some(u => !u.seen) && <button onClick={() => markSeen('all')} className="pressable inline-flex items-center gap-1 rounded-2xl bg-[#191714]/[.06] px-3 py-2.5 text-[12.5px] font-semibold"><CheckCheck size={15} /> Mark all seen</button>}
      </div>
      {!list.length && (
        <Card className="p-5 text-center">
          <Receipt size={26} className="mx-auto text-[#B9B0A4]" />
          <div className="mt-2 text-[14.5px] font-bold">{filter === 'new' ? 'You’re all caught up' : 'No updates yet'}</div>
          <p className="mt-1 text-[12.5px] text-[#6E675D]">When an email adds a bill, changes a due date, ships an order or updates a trip, it shows up here.</p>
        </Card>
      )}
      {groups.map(([day, us]) => (
        <div key={day}>
          <div className="kicker mb-1.5 px-2">{day}</div>
          <Card className="divide-y divide-[#EFE8DF] px-4 py-1">
            {us.map(u => <div key={u.id} className={clsx(u.seen && 'opacity-75')}><Row u={u} />{u.from && <div className="-mt-1.5 pb-2 pl-12 text-[10.5px] text-[#9A9184]">from {u.from}</div>}</div>)}
          </Card>
        </div>
      ))}
    </Screen>
  );
}
