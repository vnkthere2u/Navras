import { useState } from 'react';
import clsx from 'clsx';
import { Plus, X } from 'lucide-react';
import { useStore } from '../lib/store';
import { randomId } from '../lib/crypto';
import { todayIso, ampm } from '../lib/format';
import { DEFAULT_MEALS, dosesOf, slotTime, daysLabel } from '../lib/meds';
import type { MealSlot, Medicine } from '../lib/types';
import { Field, Button } from './ui';

const MEALS: { key: 'breakfast' | 'lunch' | 'dinner'; label: string; emoji: string }[] = [
  { key: 'breakfast', label: 'Breakfast', emoji: '☕' }, { key: 'lunch', label: 'Lunch', emoji: '🍱' }, { key: 'dinner', label: 'Dinner', emoji: '🍽️' }
];

export function MedicineForm({ initial, onDone }: { initial?: Medicine; onDone: () => void }) {
  const update = useStore(s => s.update);
  const toast = useStore(s => s.toast);
  const meals = useStore(s => s.data.settings.mealTimes) ?? DEFAULT_MEALS;
  const [name, setName] = useState(initial?.name ?? '');
  const [slots, setSlots] = useState<MealSlot[]>(initial?.slots ?? (initial ? [] : ['after_breakfast']));
  const [times, setTimes] = useState<string[]>(initial?.times ?? []);
  const [newTime, setNewTime] = useState('');
  const [days, setDays] = useState<number[]>(initial?.days?.length ? initial.days : [0, 1, 2, 3, 4, 5, 6]);
  const [start, setStart] = useState(initial?.startDate ?? todayIso());
  const [end, setEnd] = useState(initial?.endDate ?? '');
  const [stock, setStock] = useState(initial?.stock != null ? String(initial.stock) : '');

  const toggleSlot = (s: MealSlot) => setSlots(x => (x.includes(s) ? x.filter(y => y !== s) : [...x, s]));
  const toggleDay = (d: number) => setDays(x => (x.includes(d) ? x.filter(y => y !== d) : [...x, d].sort()));
  const preview = dosesOf({ slots, times }, meals);

  const save = async () => {
    if (!name.trim()) { toast('Add the medicine name', 'warn'); return; }
    if (!preview.length) { toast('Pick at least one time', 'warn'); return; }
    if (!days.length) { toast('Pick at least one day', 'warn'); return; }
    await update(d => {
      const fields = { name: name.trim(), slots, times, days: days.length === 7 ? undefined : days, startDate: start, endDate: end || undefined, stock: stock ? Number(stock) : undefined };
      if (initial) Object.assign(d.medicines.find(m => m.id === initial.id)!, fields);
      else d.medicines.push({ id: randomId(), createdAt: new Date().toISOString(), source: { channel: 'manual' }, taken: {}, ...fields });
    });
    toast(initial ? 'Updated' : `Saved — ${preview.length} reminder${preview.length > 1 ? 's' : ''} a day, ${daysLabel(days).toLowerCase()}`);
    onDone();
  };

  return (
    <div className="space-y-4">
      <Field label="Medicine"><input className="field" value={name} onChange={e => setName(e.target.value)} autoFocus={!initial} placeholder="e.g. Metformin" /></Field>

      <Field label="When" group>
        <div className="space-y-2">
          {MEALS.map(m => (
            <div key={m.key} className="flex items-center gap-2">
              <span className="w-[92px] shrink-0 text-[13px] font-semibold text-slate-600">{m.emoji} {m.label}</span>
              {(['before', 'after'] as const).map(w => {
                const s = `${w}_${m.key}` as MealSlot;
                const on = slots.includes(s);
                return (
                  <button key={s} type="button" onClick={() => toggleSlot(s)} className={clsx('pressable flex-1 rounded-xl py-2 text-[12.5px] font-semibold transition-colors', on ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-500')}>
                    {w === 'before' ? 'Before' : 'After'} <span className={clsx('num text-[11px]', on ? 'text-white/80' : 'text-slate-400')}>{slotTime(s, meals)}</span>
                  </button>
                );
              })}
            </div>
          ))}
          <div className="flex gap-2">
            {(['wake', 'bedtime'] as const).map(s => {
              const on = slots.includes(s);
              return <button key={s} type="button" onClick={() => toggleSlot(s)} className={clsx('pressable flex-1 rounded-xl py-2 text-[12.5px] font-semibold', on ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-500')}>{s === 'wake' ? '🌅 On waking' : '🌙 Bedtime'} <span className={clsx('num text-[11px]', on ? 'text-white/80' : 'text-slate-400')}>{slotTime(s, meals)}</span></button>;
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {times.map(t => <span key={t} className="num inline-flex items-center gap-1 rounded-xl bg-rose-600 px-2.5 py-1.5 text-[12.5px] font-semibold text-white">{t}<button type="button" onClick={() => setTimes(x => x.filter(y => y !== t))} aria-label="Remove time"><X size={13} /></button></span>)}
            <input type="time" className="field !w-[120px] !py-1.5" value={newTime} onChange={e => setNewTime(e.target.value)} />
            <button type="button" disabled={!newTime} onClick={() => { setTimes(x => [...new Set([...x, newTime])].sort()); setNewTime(''); }} className="pressable inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-[12.5px] font-semibold text-white disabled:opacity-30"><Plus size={14} /> Exact time</button>
          </div>
          <div className="text-[11.5px] text-slate-400">Meal times come from Profile (breakfast {meals.breakfast}, lunch {meals.lunch}, dinner {meals.dinner}). Change them there and every medicine follows.</div>
        </div>
      </Field>

      <Field label={`Days · ${daysLabel(days)}`} group>
        <div className="flex gap-1.5">
          {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
            <button key={i} type="button" onClick={() => toggleDay(i)} className={clsx('h-10 flex-1 rounded-xl text-[13px] font-bold transition-colors', days.includes(i) ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-400')}>{d}</button>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-2 text-[12px] font-semibold">
          {([['Every day', [0, 1, 2, 3, 4, 5, 6]], ['Weekdays', [1, 2, 3, 4, 5]], ['Weekends', [0, 6]], ['Wed & Sun', [0, 3]]] as [string, number[]][]).map(([l, v]) => (
            <button key={l} type="button" onClick={() => setDays(v)} className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">{l}</button>
          ))}
        </div>
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Start"><input className="field" type="date" value={start} onChange={e => setStart(e.target.value)} /></Field>
        <Field label="End (optional)"><input className="field" type="date" value={end} onChange={e => setEnd(e.target.value)} /></Field>
      </div>
      <Field label="Tablets in stock (optional)" hint="We’ll remind you to refill"><input className="field" inputMode="numeric" value={stock} onChange={e => setStock(e.target.value)} /></Field>

      <div className="rounded-2xl bg-rose-50 p-3 text-[12.5px] text-rose-900">
        <b>Reminders:</b> {preview.length ? preview.map(p => `${ampm(p.time)}${p.slot ? ` (${p.label.toLowerCase()})` : ''}`).join(', ') : 'none yet'} · {daysLabel(days)}
      </div>
      <Button full onClick={save}>{initial ? 'Save changes' : 'Save medicine'}</Button>
    </div>
  );
}
