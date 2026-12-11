import { reminderLeads } from '../lib/notify';
import { useState } from 'react';
import clsx from 'clsx';
import { Pin, FileWarning, NotebookPen, Bell, Repeat, Pencil } from 'lucide-react';
import { useStore } from '../lib/store';
import { section } from '../lib/sections';
import { daysUntil, relDay, shortDate, longDate, timeOf, todayIso } from '../lib/format';
import { completeReminder, REPEAT_LABEL, nextOccurrence } from '../lib/repeat';
import { Screen, Card, Pill, Empty, Segmented, Sheet, Button, Field } from '../components/ui';
import { IdsPanel } from './Ids';
import { ShareButton } from '../components/ShareButton';
import { notePackage } from '../lib/sharebuild';
import { InsurancePanel } from './Insurance';
import { DetailSheet } from '../components/Detail';
import type { Note, Repeat as RepeatKind } from '../lib/types';
import { takeFocus } from '../lib/search';
import { NoteBodyField, NoteBodyView } from '../components/NoteBody';
import { bodyPreview, checklistProgress, toggleCheck } from '../lib/checklist';

const NOTE_COLORS: Record<NonNullable<Note['color']>, string> = { plain: '#FFFFFF', amber: '#FEF3C7', sky: '#E0F2FE', rose: '#FFE4E6', emerald: '#D1FAE5', violet: '#EDE9FE' };

export function Notes() {
  const notes = useStore(s => s.data.notes);
  const update = useStore(s => s.update);
  const [open, setOpen] = useState<Note | null>(() => takeFocus(useStore.getState().data.notes));
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Note | null>(null);
  const [tab, setTab] = useState<'notes' | 'ids' | 'insurance'>(() => (sessionStorage.getItem('navras.notesTab') as any) || 'notes');
  const policyCount = useStore(s => s.data.policies?.length ?? 0);
  const idCount = useStore(s => s.data.ids?.length ?? 0);
  const meta = section('notes');
  const filtered = notes.filter(n => !q || `${n.title} ${n.body}`.toLowerCase().includes(q.toLowerCase()));
  const expiring = notes.filter(n => n.expiry && (daysUntil(n.expiry) ?? 999) <= 120).sort((a, b) => a.expiry!.localeCompare(b.expiry!));
  const ordered = [...filtered].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || Number(!!a.done) - Number(!!b.done));

  return (
    <Screen lead="Notes &" title={tab === "ids" ? "your IDs" : tab === "insurance" ? "insurance" : "reminders"} accent={meta} back={false}>
      <Segmented value={tab} onChange={v => { setTab(v); sessionStorage.setItem('navras.notesTab', v); }} options={[{ value: 'notes', label: `Notes ${notes.length}` }, { value: 'ids', label: `IDs ${idCount}` }, { value: 'insurance', label: `Insurance ${policyCount}` }]} />
      {tab === 'ids' ? <IdsPanel /> : tab === 'insurance' ? <InsurancePanel /> : (<>
      <input className="field" placeholder="Search notes" value={q} onChange={e => setQ(e.target.value)} />
      {expiring.length > 0 && (
        <Card className="p-4">
          <div className="mb-2 flex items-center gap-2 text-[13px] font-bold"><FileWarning size={16} className="text-amber-600" /> Documents expiring</div>
          {expiring.map(n => (
            <div key={n.id} className="flex items-center justify-between py-1.5 text-[13.5px]"><span>{n.title}</span><Pill tone={(daysUntil(n.expiry) ?? 99) <= 30 ? 'red' : 'amber'}>{relDay(n.expiry)}</Pill></div>
          ))}
        </Card>
      )}
      {notes.length === 0 ? (
        <Empty icon={<NotebookPen size={26} />} title="No notes yet" body="Use the + button to save notes, reminders and document expiry dates such as passport, licence or insurance." />
      ) : (
        <div className="overflow-hidden rounded-[22px] bg-white shadow-[0_0_0_1px_rgba(25,23,20,.04)]">
          {ordered.map(n => {
            const next = n.remindAt ? nextOccurrence(n.remindAt.slice(0, 10), n.repeat, todayIso(), n.until) : undefined;
            return (
              <button key={n.id} onClick={() => setOpen(n)} className={clsx('pressable flex w-full items-center gap-3 border-b border-[#EAE2D7] px-4 py-2.5 text-left last:border-0', n.done && 'opacity-50')}>
                <span className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-[#191714]/15" style={{ background: NOTE_COLORS[n.color ?? 'plain'] }} />
                <span className="min-w-0 flex-1">
                  <span className={clsx('flex items-center gap-1.5 text-[14.5px] font-semibold', n.done && 'line-through')}><span className="truncate">{n.title}</span>{n.pinned && <Pin size={12} className="shrink-0 text-slate-400" />}{n.repeat && n.repeat !== 'none' && <Repeat size={12} className="shrink-0 text-slate-400" />}</span>
                  {n.body && n.body !== n.title && (() => { const pr = checklistProgress(n.body); return <span className="block truncate text-[12.5px] text-[#6E675D]">{pr && <b className={pr.done === pr.total ? 'text-[#2F6B2A]' : 'text-[#191714]'}>☑ {pr.done}/{pr.total} · </b>}{bodyPreview(n.body)}</span>; })()}
                </span>
                {next ? <span className="shrink-0 text-[11.5px] font-semibold text-[#4F3F9A]"><Bell size={10} className="mr-0.5 inline" />{relDay(next)}</span>
                  : n.expiry ? <span className="shrink-0 text-[11.5px] font-semibold text-[#8A5A12]">by {shortDate(n.expiry)}</span> : null}
              </button>
            );
          })}
        </div>
      )}
      </>)}
      {open && (
        <DetailSheet open onClose={() => setOpen(null)} title={open.title}
          header={open.body && open.body !== open.title ? <NoteBodyView className="mb-4" body={open.body} onToggle={i => { const body = toggleCheck(open.body, i); setOpen({ ...open, body }); update(d => { const n = d.notes.find(x => x.id === open.id); if (n) n.body = body; }); }} /> : undefined}
          rows={[['Reminder', open.remindAt ? `${longDate(open.remindAt)}${open.remindAt.length > 10 ? ` ${timeOf(open.remindAt)}` : ''}` : undefined], ['Repeats', open.repeat && open.repeat !== 'none' ? `${REPEAT_LABEL[open.repeat]}${open.until ? ` · until ${longDate(open.until)}` : ''}` : undefined], ['Also before', open.remindAt && reminderLeads(open).length ? reminderLeads(open).map(b => `${b} day${b > 1 ? 's' : ''}`).join(', ') : undefined], ['Deadline', open.expiry ? longDate(open.expiry) : undefined]]}
          source={open.source}
          move={{ type: 'note', id: open.id, current: 'notes' }}
          actions={<><Button full variant="secondary" onClick={() => { setEditing(open); setOpen(null); }}><Pencil size={15} /> Edit</Button><ShareButton build={() => notePackage(open)} /><div className="grid grid-cols-2 gap-2.5">
            <button className="pressable h-11 rounded-2xl bg-slate-100 text-[14px] font-semibold" onClick={() => { update(d => { const n = d.notes.find(x => x.id === open.id)!; n.pinned = !n.pinned; }); setOpen(null); }}>{open.pinned ? 'Unpin' : 'Pin'}</button>
            <button className="pressable h-11 rounded-2xl bg-indigo-600 text-[14px] font-semibold text-white" onClick={() => { update(d => { const n = d.notes.find(x => x.id === open.id)!; if (n.done) n.done = false; else completeReminder(n, todayIso()); }); setOpen(null); }}>{open.done ? 'Reopen' : open.repeat && open.repeat !== 'none' && open.remindAt ? 'Done for this time' : 'Mark done'}</button>
          </div></>}
          onDelete={() => update(d => { d.notes = d.notes.filter(x => x.id !== open.id); })} />
      )}
      {editing && <NoteEditor note={editing} onClose={() => setEditing(null)} />}
    </Screen>
  );
}

/** Edit any note or reminder after it was saved: fix typos, add details, change the date/time or repeat. */
function NoteEditor({ note, onClose }: { note: Note; onClose: () => void }) {
  const update = useStore(s => s.update);
  const [title, setTitle] = useState(note.title);
  const [body, setBody] = useState(note.body === note.title ? '' : note.body ?? '');
  const [date, setDate] = useState(note.remindAt?.slice(0, 10) ?? '');
  const [time, setTime] = useState(note.remindAt && note.remindAt.length > 10 ? note.remindAt.slice(11, 16) : '');
  const [repeat, setRepeat] = useState<RepeatKind>(note.repeat ?? 'none');
  const [expiry, setExpiry] = useState(note.expiry?.slice(0, 10) ?? '');
  const save = () => {
    update(d => {
      const n = d.notes.find(x => x.id === note.id);
      if (!n) return;
      n.title = title.trim() || n.title;
      n.body = body.replace(/\s+$/, '');
      n.remindAt = date ? (time ? `${date}T${time}` : date) : undefined;
      n.repeat = date ? repeat : undefined;
      if (!date) n.until = undefined;
      n.expiry = expiry || undefined;
      if (n.remindAt && n.done && n.remindAt.slice(0, 10) >= todayIso()) n.done = false;
    });
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title="Edit note">
      <div className="space-y-3">
        <Field label="Title"><input className="field" value={title} onChange={e => setTitle(e.target.value)} /></Field>
        <Field group label="Details"><NoteBodyField value={body} placeholder="Add anything else to remember" onChange={setBody} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Remind on"><input type="date" className="field" value={date} onChange={e => setDate(e.target.value)} /></Field>
          <Field label="At"><input type="time" className="field" value={time} disabled={!date} onChange={e => setTime(e.target.value)} /></Field>
        </div>
        {date && (
          <Field label="Repeats">
            <select className="field" value={repeat} onChange={e => setRepeat(e.target.value as RepeatKind)}>
              {(Object.keys(REPEAT_LABEL) as RepeatKind[]).map(k => <option key={k} value={k}>{REPEAT_LABEL[k]}</option>)}
            </select>
          </Field>
        )}
        <Field label="Deadline / expiry (optional)"><input type="date" className="field" value={expiry} onChange={e => setExpiry(e.target.value)} /></Field>
        <Button full onClick={save}>Save changes</Button>
      </div>
    </Sheet>
  );
}
