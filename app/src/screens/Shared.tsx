import { useState } from 'react';
import { Inbox as InboxIcon, Trash2, Eye, Plus } from 'lucide-react';
import { useStore, type Route } from '../lib/store';
import { deleteBlob } from '../lib/vault';
import { Screen, Empty, Sheet, Button } from '../components/ui';
import { CopyLine, DocFiles, dmy } from '../components/Records';
import type { SharedItem } from '../lib/types';
import { parseShareLink } from '../lib/sharelink';
import { receiveShare } from '../lib/receive';

const KIND: Record<string, string> = { trip: 'Trip', id: 'ID', policy: 'Insurance', note: 'Note', bill: 'Bill', deposit: 'Deposit', loan: 'Loan' };
const ADOPT: Record<string, string> = { trip: 'Travel', id: 'IDs', policy: 'Insurance', note: 'Notes', bill: 'Bills', deposit: 'Deposits', loan: 'Loans' };

/** Read-only items others shared with you. */
export function Shared({ openId }: { openId?: string }) {
  const items = useStore(s => s.data.shared) ?? [];
  const [view, setView] = useState<string | undefined>(openId);
  const open = items.find(x => x.id === view);
  return (
    <Screen lead="Shared" title="with you" subtitle="Read-only. Copy any detail or open the documents.">
      <PasteLink />
      {items.length === 0 ? <Empty icon={<InboxIcon size={26} />} title="Nothing shared yet" body="When someone sends you a Navras link on WhatsApp, it opens here." /> : (
        <div className="space-y-2.5">
          {items.map(x => (
            <button key={x.id} onClick={() => setView(x.id)} className="pressable block w-full rounded-[22px] bg-white p-4 text-left shadow-[0_0_0_1px_rgba(25,23,20,.04)]">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0"><div className="text-[15px] font-bold">{x.title}</div><div className="truncate text-[12.5px] text-[#6E675D]">{KIND[x.kind] ?? 'Item'}{x.subtitle ? ` · ${x.subtitle}` : ''}</div></div>
                <span className="shrink-0 rounded-full bg-[#191714]/[.05] px-2 py-0.5 text-[11px] font-bold text-[#6E675D]">{x.from ? `from ${x.from}` : 'shared'}</span>
              </div>
              <div className="mt-1.5 text-[12px] text-[#6E675D]">{dmy(x.sharedAt)}{x.files.length ? ` · ${x.files.length} document${x.files.length > 1 ? 's' : ''}` : ''}</div>
            </button>
          ))}
        </div>
      )}
      {open && <SharedView item={open} onClose={() => setView(undefined)} />}
    </Screen>
  );
}

function PasteLink() {
  const [v, setV] = useState('');
  const p = parseShareLink(v);
  return (
    <div className="flex gap-2">
      <input className="field min-w-0 flex-1" placeholder="Paste a link someone sent you" value={v} onChange={e => setV(e.target.value)} />
      <Button disabled={!p} onClick={() => p && receiveShare(p).then(ok => ok && setV(''))}>Open</Button>
    </div>
  );
}

export function SharedView({ item, onClose }: { item: SharedItem; onClose: () => void }) {
  const update = useStore(s => s.update);
  const owner = (item.record?.sharedBy as string | undefined) ?? item.from ?? 'Shared';
  return (
    <Sheet open onClose={onClose} title={item.title}>
      <div className="mb-3 flex items-center gap-2 rounded-2xl bg-[#DCD6F7] p-3 text-[12.5px] font-semibold"><Eye size={15} /> Read-only{item.from ? ` · shared by ${item.from}` : ''} · {dmy(item.sharedAt)}</div>
      {item.record && ADOPT[item.kind] && (
        <div className="mb-3 rounded-2xl bg-[#CBE4DD] p-3">
          <div className="text-[13.5px] font-bold">{item.addedAs ? `In your ${ADOPT[item.kind]}` : `Keep track of it in your ${ADOPT[item.kind]}`}</div>
          <div className="mt-0.5 text-[12px] text-[#3d352f]">{item.addedAs ? `Shown as “${owner}'s …” with reminders. If ${item.from ?? 'they'} share an updated version, adding it again updates the same item.` : `Adds it as “${owner}'s ${item.title.replace(`${owner}'s `, '')}” with its dates and reminders, so it never mixes with your own.`}</div>
          <Button full className="mt-2" onClick={async () => {
            const r = await useStore.getState().adoptShared(item.id);
            if (!r) return;
            useStore.getState().toast(r.updated ? `Updated ${owner}'s ${KIND[item.kind]?.toLowerCase() ?? 'item'}` : `Added to your ${ADOPT[item.kind]} as ${owner}'s`);
            onClose(); useStore.getState().go({ name: r.section } as Route);
          }}><Plus size={16} /> {item.addedAs ? 'Update my copy' : 'Add to my Navras — remind me too'}</Button>
        </div>
      )}
      <DocFiles files={item.files} />
      <div className="rounded-2xl bg-white px-4 ring-1 ring-[#191714]/[.06]">{item.fields.map(([k, v], i) => <CopyLine key={i} label={k} value={v} />)}</div>
      <Button full variant="danger" className="mt-4" onClick={() => { if (!item.addedAs) item.files.forEach(f => deleteBlob(f.blobId).catch(() => {})); update(d => { d.shared = (d.shared ?? []).filter(x => x.id !== item.id); }); onClose(); }}><Trash2 size={16} /> Remove from my Navras</Button>
    </Sheet>
  );
}
