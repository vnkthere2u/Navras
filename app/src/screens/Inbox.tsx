import clsx from 'clsx';
import { Check, X, Inbox as InboxIcon } from 'lucide-react';
import { useStore } from '../lib/store';
import { section } from '../lib/sections';
import { senderDomain, senderName } from '../lib/ingest/extract';
import { Screen, Card, IconTile, Pill, Empty, SourceChip } from '../components/ui';
import { relDay } from '../lib/format';

export function Inbox() {
  const pending = useStore(s => s.data.pending);
  const decide = useStore(s => s.decide);
  const bySender = new Map<string, typeof pending>();
  for (const p of pending) {
    const k = p.source.channel === 'email' ? senderDomain(p.source.sender) : p.source.sender ?? 'file';
    bySender.set(k, [...(bySender.get(k) ?? []), p]);
  }

  return (
    <Screen title="Review" subtitle="New senders: confirm once and Navras remembers">
      {pending.length === 0 ? (
        <Empty icon={<InboxIcon size={26} />} title="All caught up" body="When an email arrives from a sender Navras hasn’t seen before, it waits here for one tap." />
      ) : (
        [...bySender.entries()].map(([sender, items], gi) => (
          <div key={sender} className={clsx('rise', `rise-${Math.min(6, gi + 1)}`)}>
            <div className="mb-1.5 flex items-center justify-between px-1">
              <span className="text-[12.5px] font-bold text-slate-700">{senderName(items[0].source.sender)} <span className="font-normal text-slate-400">· {sender}</span></span>
              <SourceChip source={items[0].source} />
            </div>
            <Card className="overflow-hidden">
              {items.map((p, i) => {
                const meta = section(p.section);
                return (
                  <div key={p.id} className={clsx('p-4', i && 'border-t border-slate-100')}>
                    <div className="flex items-start gap-3">
                      <IconTile meta={meta} size={36} />
                      <div className="min-w-0 flex-1">
                        <div className="text-[14.5px] font-semibold">{p.summary}</div>
                        <div className="mt-0.5 truncate text-[12px] text-slate-500">“{p.source.subject}” · {relDay(p.source.receivedAt)}</div>
                        <div className="mt-1.5 flex gap-1.5"><Pill tone="slate">{meta.label}</Pill><Pill tone={p.confidence > 0.8 ? 'green' : p.confidence > 0.5 ? 'amber' : 'slate'}>{Math.round(p.confidence * 100)}% sure</Pill></div>
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-3 gap-2">
                      <button onClick={() => decide(p.id, 'ignore')} className="pressable flex h-10 items-center justify-center gap-1.5 rounded-xl bg-slate-100 text-[13px] font-semibold text-slate-600"><X size={15} /> Ignore</button>
                      <button onClick={() => decide(p.id, 'once')} className="pressable h-10 rounded-xl bg-slate-100 text-[13px] font-semibold text-slate-700">Just this</button>
                      <button onClick={() => decide(p.id, 'track')} className="pressable flex h-10 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 text-[13px] font-semibold text-white"><Check size={15} /> Track</button>
                    </div>
                  </div>
                );
              })}
            </Card>
          </div>
        ))
      )}
      <p className="px-3 text-center text-[11.5px] text-slate-400"><b>Track</b> adds future mails from this sender automatically. <b>Ignore</b> drops them, and the next Gmail filter file you download excludes the sender.</p>
    </Screen>
  );
}
