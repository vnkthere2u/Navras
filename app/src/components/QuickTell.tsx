import { useEffect, useMemo, useRef, useState } from 'react';
import { MessageSquareText, ReceiptText, Bell, NotebookPen, Check, Repeat, Search, ChevronRight, Mic, MicOff, Square, RotateCcw } from 'lucide-react';
import { useVoice, startVoice as startVoiceRaw, stopVoice, resetVoice, setVoiceLang } from '../lib/voice';
/** Starts listening in the language chosen in Settings. */
const startVoice = () => { setVoiceLang(useStore.getState().data.settings.voiceLang); return startVoiceRaw(); };
import { resolveSpoken, voiceCommand, searchTerms, type SpokenChange } from '../lib/ingest/spoken';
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

const CHANGE_LABEL: Record<SpokenChange['what'], string> = { time: 'Time', date: 'Date', amount: 'Amount', repeat: 'Repeat', words: 'Changed', item: 'Item' };

/** "Tell Navras": type (or share from WhatsApp) plain instructions; see what was understood; save. */
export function QuickTell({ initial = '', shared = false, voice = false, onClose }: { initial?: string; shared?: boolean; voice?: boolean; onClose: () => void }) {
  const [text, setText] = useState(initial);
  const [changes, setChanges] = useState<SpokenChange[]>([]);
  const cur = useStore(s => s.data.settings.currency || 'INR');
  const v = useVoice();
  const base = useRef(initial);
  const listening = v.status === 'listening';
  // While speaking, the box shows what was typed before plus the spoken instruction, corrections applied.
  const live = useMemo(() => {
    const raw = `${v.finals} ${v.interim}`.trim();
    if (!raw) return null;
    const r = resolveSpoken(voiceCommand(raw).said);
    return { text: [base.current.trim(), r.text].filter(Boolean).join('\n'), changes: r.changes };
  }, [v.finals, v.interim]);
  const shown = live ? live.text : text;
  const shareLink = useMemo(() => parseShareLink(shown), [shown]);
  const terms = useMemo(() => searchTerms(shown), [shown]);
  const items = useMemo(() => (shareLink || terms.explicit ? [] : parseQuick(shown, undefined, cur)), [shown, shareLink, terms.explicit, cur]);
  const data = useStore(s => s.data);
  // Search uses the text when it is a single short line.
  const query = !shareLink && !shown.includes('\n') && terms.query.length >= 2 && terms.query.length <= 60 ? terms.query : '';
  const hits = useMemo(() => (query ? searchVault(data, query) : []), [data, query]);
  const plainNote = items.length === 1 && items[0].type !== 'bill' && !items[0].data.remindAt && !items[0].data.expiry;
  const open = (h: ReturnType<typeof searchVault>[number]) => { focusOn(h); onClose(); useStore.getState().go({ name: h.route ?? h.section } as Route); };
  const saveText = async (t: string) => {
    const list = parseQuick(t, undefined, cur);
    if (!list.length) return;
    await useStore.getState().addQuick(list, shared ? 'share' : 'manual');
    useStore.getState().toast(`${list.length} saved — ${list.map(i => (i.type === 'bill' ? 'bill' : i.data.remindAt ? 'reminder' : 'note')).join(', ')}`);
    onClose();
  };
  const save = () => saveText(shown);
  const speak = () => {
    if (listening) return stopVoice();
    base.current = text;
    setChanges([]);
    startVoice();
  };
  // "… save it" / "… that's all" spoken at the end.
  useEffect(() => { if (listening && voiceCommand(v.finals).command) stopVoice(); }, [listening, v.finals]);
  // When listening stops, the spoken words become ordinary text that can be edited or spoken over again.
  useEffect(() => {
    if (listening || !v.finals) return;
    const { said, command } = voiceCommand(v.finals);
    const r = resolveSpoken(said);
    const t = [base.current.trim(), r.text].filter(Boolean).join('\n');
    setText(t);
    setChanges(r.changes);
    resetVoice();
    if (command === 'save' && !searchTerms(t).explicit && parseQuick(t, undefined, cur).length) saveText(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listening, v.finals]);
  // Stop the mic when the box closes (deferred, so a remount in development doesn't cut it off).
  useEffect(() => () => { setTimeout(() => { if (!document.querySelector('[data-tell-box]')) resetVoice(); }, 0); }, []);
  const shownChanges = live ? live.changes : changes;
  return (
    <Sheet open onClose={onClose} title={shared ? 'Shared to Navras' : 'Tell Navras'}>
      <p className="mb-2 text-[12.5px] text-[#6E675D]"><b>Add</b> one thing per line, e.g. “{exampleNow(1)}”, “{exampleNow(5)}”. <b>Search</b> anything you have: “{searchExampleNow()}”, “{searchExampleNow(3)}”, a name or a number.</p>
      {listening && (
        <div className="mb-2 rounded-2xl bg-[#191714] px-3.5 py-2.5 text-white" aria-live="polite">
          <div className="flex items-center gap-2 text-[11.5px] font-semibold text-white/70">
            <span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#FF8A65] opacity-75" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#FF8A65]" /></span>
            Listening
          </div>
          <div className="mt-1 min-h-[22px] text-[15px] leading-snug">
            {v.finals || v.interim ? <>{v.finals} <span className="italic text-white/55">{v.interim}</span></> : <span className="text-white/45">…</span>}
          </div>
        </div>
      )}
      <div className="relative" data-tell-box>
        <textarea autoFocus={!voice} readOnly={listening} className="field min-h-[96px] pr-14 text-[15px]" placeholder="Add or search…" value={shown} onChange={e => { setText(e.target.value); setChanges([]); }} />
        <button type="button" onClick={speak} aria-label={listening ? 'Stop listening' : 'Speak'} className={`pressable absolute bottom-2.5 right-2.5 grid h-10 w-10 place-items-center rounded-full ${listening ? 'bg-[#E5533D] text-white shadow-[0_0_0_6px_rgba(229,83,61,.18)]' : 'bg-[#191714] text-white'}`}>
          {listening ? <Square size={14} fill="currentColor" /> : <Mic size={18} strokeWidth={1.9} />}
        </button>
      </div>
      {v.status === 'error' && v.blocked && v.help ? (
        <div className="mt-2 rounded-2xl bg-[#FFE4DC] p-3" role="alert">
          <div className="flex items-center gap-2 text-[13.5px] font-bold"><MicOff size={16} /> {v.blocked === 'dictation' ? 'Dictation is off on this phone' : 'The microphone is off for Navras'}</div>
          <div className="mt-0.5 text-[12px] text-[#3d352f]">Turn it on in {v.help.where} — listening starts by itself once it’s on:</div>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-[12.5px] leading-snug">{v.help.steps.map((t, i) => <li key={i}>{t}</li>)}</ol>
          <Button full className="mt-2.5" onClick={speak}><Mic size={15} /> Try again</Button>
        </div>
      ) : v.status === 'error' && v.error ? <div className="mt-1.5 text-[12px] font-semibold text-[#B3261E]">{v.error}</div> : null}
      {shareLink && (
        <div className="mt-3 rounded-2xl bg-[#CBE4DD] p-3">
          <div className="text-[13.5px] font-bold">A shared Navras link</div>
          <div className="mt-0.5 text-[12px] text-[#3d352f]">Open it here to view it and add it to your Navras with reminders.</div>
          <Button full className="mt-2" onClick={async () => { if (await receiveShare(shareLink)) onClose(); }}>Open shared item</Button>
        </div>
      )}
      {query && (hits.length > 0 || !items.length || plainNote) && (
        <div className="mt-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-[#6E675D]"><Search size={13} /> {hits.length ? `${hits.length}${hits.length === 40 ? '+' : ''} found` : 'Nothing found'}</div>
          {hits.length > 0 && (
            <div className="max-h-[42vh] divide-y divide-[#EDE6DB] overflow-y-auto rounded-2xl bg-[#191714]/[.03]">
              {hits.map(h => (
                <button key={h.key} onClick={() => open(h)} className="pressable flex w-full items-center gap-3 px-3 py-2.5 text-left">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl text-[10px] font-bold" style={{ background: section(h.section).pastel }}>{h.kind.slice(0, 3)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-bold">{h.title}</span>
                    <span className="block truncate text-[11.5px] text-[#6E675D]">{h.route === 'calendar' ? 'Calendar' : section(h.section).label} · {h.kind}{h.sub ? ` · ${h.sub}` : ''}</span>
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
          {shownChanges.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {shownChanges.slice(-4).map((c, i) => (
                <span key={i} className="inline-flex max-w-full items-center gap-1 truncate rounded-full bg-[#FBE7C6] px-2 py-0.5 text-[11.5px] font-semibold"><RotateCcw size={11} /> {CHANGE_LABEL[c.what]}{c.what === 'item' ? ` ${c.to}` : ` → ${c.to}`}</span>
              ))}
            </div>
          )}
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
        <button onClick={save} className="mt-3 w-full text-center text-[12.5px] font-semibold text-[#6E675D] underline">Save “{shown.trim()}” as a note instead</button>
      ) : (
        <Button full className="mt-4" disabled={!items.length || listening} onClick={save}><Check size={16} /> Save {items.length > 1 ? `all ${items.length}` : ''}</Button>
      )}
    </Sheet>
  );
}

export function TellBar({ onOpen }: { onOpen: (voice?: boolean) => void }) {
  return (
    <div className="flex w-full items-center rounded-[22px] bg-white shadow-[0_10px_28px_-20px_rgba(80,50,30,.35)]">
      <button onClick={() => onOpen(false)} className="pressable flex min-w-0 flex-1 items-center gap-3 py-3.5 pl-4 pr-2 text-left">
        <MessageSquareText size={19} strokeWidth={1.7} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate text-[14px] text-[#6E675D]">Add or search… “{hourIndex() % 2 ? exampleNow() : searchExampleNow()}”</span>
      </button>
      <button aria-label="Speak to Navras" onClick={() => { startVoice(); onOpen(true); }} className="pressable mr-2 grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#191714] text-white">
        <Mic size={18} strokeWidth={1.9} />
      </button>
    </div>
  );
}
