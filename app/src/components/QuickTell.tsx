import { useMemo, useState } from 'react';
import { MessageSquareText, ReceiptText, Bell, NotebookPen, Check, Repeat, Search, ChevronRight } from 'lucide-react';
import { searchVault, focusOn } from '../lib/search';
import { parseShareLink } from '../lib/sharelink';
import { receiveShare } from '../lib/receive';
import { section } from '../lib/sections';
import { shortDate } from '../lib/format';
import type { Route } from '../lib/store';
import { REPEAT_LABEL } from '../lib/repeat';
import { useStore } from '../lib/store';
import { parseQuick } from '../lib/ingest/quick';
import { longDate, timeOf } from '../lib/format';
import { Sheet, Button } from './ui';
import { MoneyText } from './Amt';

/** Example instructions; a different one shows each hour so the screen feels fresh. */
export const EXAMPLES = [
  'Pay rent 25000 on 5th every month',
  'Pay electricity bill 2400 by 15th',
  'Remind me to call mom tomorrow 6pm',
  'Passport renewal by 20 March',
  'Car insurance renewal by 12 Feb',
  'Doctor appointment on friday at 11am',
  'Pay school fees 45000 by 10 April',
  'Mobile recharge 799 on 28th every month',
  'Buy medicines tomorrow morning',
  'Credit card bill 18500 due 9th',
  'Note: locker key is in the study drawer',
  'Pay society maintenance 3500 on 1st every month',
  'Renew driving licence by 30 June',
  'Gas cylinder booking in 3 days',
  'Remind me to file taxes by 31 July'
];
/** What people search for (shown alongside the add examples). */
export const SEARCH_EXAMPLES = ['telecom bills', 'birthdays', 'passport', 'PNR', 'insurance', 'electricity', 'Amazon orders', 'home loan', 'FD'];
export const searchExampleNow = (offset = 0) => SEARCH_EXAMPLES[(hourIndex() + offset) % SEARCH_EXAMPLES.length];

const hourIndex = () => Math.floor(Date.now() / 3.6e6);
export const exampleNow = (offset = 0) => EXAMPLES[(hourIndex() + offset) % EXAMPLES.length];

/** "Tell Navras": type (or share from WhatsApp) plain instructions; see what was understood; save. */
export function QuickTell({ initial = '', shared = false, onClose }: { initial?: string; shared?: boolean; onClose: () => void }) {
  const [text, setText] = useState(initial);
  const shareLink = useMemo(() => parseShareLink(text), [text]);
  const items = useMemo(() => (shareLink ? [] : parseQuick(text)), [text, shareLink]);
  const data = useStore(s => s.data);
  // Search uses the text when it is a single short line.
  const query = !shareLink && !text.includes('\n') && text.trim().length >= 2 && text.trim().length <= 60 ? text.trim() : '';
  const hits = useMemo(() => (query ? searchVault(data, query) : []), [data, query]);
  const plainNote = items.length === 1 && items[0].type !== 'bill' && !items[0].data.remindAt && !items[0].data.expiry;
  const open = (h: ReturnType<typeof searchVault>[number]) => { focusOn(h); onClose(); useStore.getState().go({ name: h.section } as Route); };
  const save = async () => {
    if (!items.length) return;
    await useStore.getState().addQuick(items, shared ? 'share' : 'manual');
    useStore.getState().toast(`${items.length} saved — ${items.map(i => (i.type === 'bill' ? 'bill' : i.data.remindAt ? 'reminder' : 'note')).join(', ')}`);
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title={shared ? 'Shared to Navras' : 'Tell Navras'}>
      <p className="mb-2 text-[12.5px] text-[#6E675D]"><b>Add</b> one thing per line, e.g. “{exampleNow(1)}”, “{exampleNow(5)}”. <b>Search</b> anything you have: “{searchExampleNow()}”, “{searchExampleNow(3)}”, a name or a number.</p>
      <textarea autoFocus className="field min-h-[96px] text-[15px]" placeholder="Add or search… (or use the mic on your keyboard)" value={text} onChange={e => setText(e.target.value)} />
      {shareLink && (
        <div className="mt-3 rounded-2xl bg-[#CBE4DD] p-3">
          <div className="text-[13.5px] font-bold">A shared Navras link</div>
          <div className="mt-0.5 text-[12px] text-[#3d352f]">Open it here to view it and add it to your Navras with reminders.</div>
          <Button full className="mt-2" onClick={async () => { if (await receiveShare(shareLink)) onClose(); }}>Open shared item</Button>
        </div>
      )}
      {query && (
        <div className="mt-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-[#6E675D]"><Search size={13} /> {hits.length ? `${hits.length}${hits.length === 40 ? '+' : ''} found` : 'Nothing found'}</div>
          {hits.length > 0 && (
            <div className="max-h-[42vh] divide-y divide-[#EDE6DB] overflow-y-auto rounded-2xl bg-[#191714]/[.03]">
              {hits.map(h => (
                <button key={h.key} onClick={() => open(h)} className="pressable flex w-full items-center gap-3 px-3 py-2.5 text-left">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl text-[10px] font-bold" style={{ background: section(h.section).pastel }}>{h.kind.slice(0, 3)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-bold">{h.title}</span>
                    <span className="block truncate text-[11.5px] text-[#6E675D]">{section(h.section).label} · {h.kind}{h.sub ? ` · ${h.sub}` : ''}</span>
                  </span>
                  {h.when && <span className="shrink-0 text-[11.5px] text-[#6E675D]">{shortDate(h.when)}</span>}
                  <ChevronRight size={15} className="shrink-0 text-[#9A9183]" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {items.length > 0 && !(plainNote && hits.length) && (
        <div className="mt-3 space-y-2">
          <div className="text-[12px] font-semibold text-[#6E675D]">{query && hits.length ? 'Or add this' : 'Navras understood'}</div>
          {items.map((it, i) => {
            const Icon = it.type === 'bill' ? ReceiptText : it.data.remindAt ? Bell : NotebookPen;
            const when = it.type === 'bill' ? it.data.dueDate : it.data.expiry ?? it.data.remindAt;
            return (
              <div key={i} className="flex items-start gap-3 rounded-2xl bg-[#191714]/[.04] p-3">
                <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white"><Icon size={17} strokeWidth={1.7} /></div>
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-bold">{it.type === 'bill' ? it.data.payee : it.data.title}</div>
                  <div className="text-[12px] text-[#6E675D]">
                    {it.type === 'bill' ? <>Bill · <MoneyText amount={it.data.amount} currency={it.data.currency} /></> : it.data.remindAt ? 'Reminder' : 'Note'}
                    {when ? ` · ${(it.data.repeat ?? it.data.recurring) && (it.data.repeat ?? it.data.recurring) !== 'none' ? 'from ' : ''}${longDate(when)}${it.data.remindAt && !it.data.expiry ? ` ${timeOf(it.data.remindAt)}` : ''}` : it.type === 'bill' ? ' · no date — add it later' : ''}
                  </div>
                  {(it.data.repeat ?? it.data.recurring) && (it.data.repeat ?? it.data.recurring) !== 'none' && <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-[#DCD6F7] px-2 py-0.5 text-[11.5px] font-semibold"><Repeat size={12} /> {REPEAT_LABEL[(it.data.repeat ?? it.data.recurring) as keyof typeof REPEAT_LABEL]}{it.data.until ? ` · until ${longDate(it.data.until)}` : ''}</div>}
                  <div className="hidden">
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {shareLink ? null : plainNote && hits.length ? (
        <button onClick={save} className="mt-3 w-full text-center text-[12.5px] font-semibold text-[#6E675D] underline">Save “{text.trim()}” as a note instead</button>
      ) : (
        <Button full className="mt-4" disabled={!items.length} onClick={save}><Check size={16} /> Save {items.length > 1 ? `all ${items.length}` : ''}</Button>
      )}
    </Sheet>
  );
}

export function TellBar({ onOpen }: { onOpen: () => void }) {
  return (
    <button onClick={onOpen} className="pressable flex w-full items-center gap-3 rounded-[22px] bg-white px-4 py-3.5 text-left shadow-[0_10px_28px_-20px_rgba(80,50,30,.35)]">
      <MessageSquareText size={19} strokeWidth={1.7} />
      <span className="min-w-0 flex-1 truncate text-[14px] text-[#6E675D]">Add or search… “{hourIndex() % 2 ? exampleNow() : searchExampleNow()}”</span>
      <Search size={16} strokeWidth={1.8} className="shrink-0 text-[#9A9183]" />
    </button>
  );
}
