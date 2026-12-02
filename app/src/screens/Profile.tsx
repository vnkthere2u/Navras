import { useState } from 'react';
import clsx from 'clsx';
import { Trash2, UserPlus, Contact, Siren, UtensilsCrossed, UserRound } from 'lucide-react';
import { useStore } from '../lib/store';
import { randomId } from '../lib/crypto';
import { DEFAULT_MEALS } from '../lib/meds';
import { Screen, Card, SectionTitle, Field, Button } from '../components/ui';
import { ageOf, SosButton } from '../components/Sos';
import type { Gender, MealTimes } from '../lib/types';

export function Profile() {
  const data = useStore(s => s.data);
  const update = useStore(s => s.update);
  const toast = useStore(s => s.toast);
  const id = data.identity;
  const meals: MealTimes = data.settings.mealTimes ?? DEFAULT_MEALS;
  const age = ageOf(id.dob);
  const senior = age != null && age >= 60;
  const contacts = data.sos?.contacts ?? [];
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');

  const setMeal = (k: keyof MealTimes, v: string | number) => update(d => { d.settings.mealTimes = { ...(d.settings.mealTimes ?? DEFAULT_MEALS), [k]: v }; });
  const addContact = (name: string, phone: string) => {
    if (!name.trim() || phone.replace(/\D/g, '').length < 8) { toast('Add a name and a full phone number', 'warn'); return; }
    update(d => { d.sos = { ...(d.sos ?? { contacts: [] }), contacts: [...(d.sos?.contacts ?? []), { id: randomId(), name: name.trim(), phone: phone.trim() }] }; });
    setCName(''); setCPhone('');
  };
  const pick = async () => {
    const nav = navigator as any;
    if (!nav.contacts?.select) { toast('Contact picker isn’t available in this browser — type the number below', 'warn'); return; }
    const list = await nav.contacts.select(['name', 'tel'], { multiple: true });
    for (const c of list) if (c.tel?.[0]) addContact(c.name?.[0] ?? 'Contact', c.tel[0]);
  };

  return (
    <Screen lead="You," title="your profile" subtitle="Personalises reminders, health and safety features.">
      <Card className="space-y-4 p-5">
        <div className="flex items-center gap-3">
          <div className="grid h-12 w-12 place-items-center rounded-full bg-indigo-50 text-indigo-600"><UserRound size={22} /></div>
          <div><div className="text-[17px] font-bold">{id.fullName || 'Your name'}</div><div className="text-[12.5px] text-slate-500">{age != null ? `${age} years` : 'Add your date of birth'}{id.gender ? ` · ${id.gender[0].toUpperCase()}${id.gender.slice(1)}` : ''}</div></div>
        </div>
        <Field label="Full name"><input className="field" defaultValue={id.fullName} onBlur={e => update(d => { d.identity.fullName = e.target.value.trim(); })} /></Field>
        <Field label="Gender" group>
          <div className="grid grid-cols-3 gap-2">
            {(['female', 'male', 'other'] as Gender[]).map(g => (
              <button key={g} onClick={() => update(d => { d.identity.gender = g; })} className={clsx('pressable h-11 rounded-2xl text-[14px] font-semibold capitalize', id.gender === g ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600')}>{g}</button>
            ))}
          </div>
          {id.gender === 'female' && <div className="mt-2 text-[12px] text-rose-600">P-Track is now available under Health.</div>}
        </Field>
        <Field label="Date of birth" hint="Used for your age, statement passwords and safety features. Stays on this phone.">
          <input className="field" type="date" value={id.dob ?? ''} onChange={e => update(d => { d.identity.dob = e.target.value; })} />
        </Field>
      </Card>

      <SectionTitle>Meal times · used for medicine reminders</SectionTitle>
      <Card className="space-y-3 p-5">
        <div className="flex items-center gap-2 text-[12.5px] text-slate-500"><UtensilsCrossed size={15} /> Medicines set to “after lunch” etc. follow these times automatically.</div>
        <div className="grid grid-cols-2 gap-3">
          {(['wake', 'breakfast', 'lunch', 'dinner', 'bedtime'] as const).map(k => (
            <Field key={k} label={k === 'wake' ? 'Wake up' : k[0].toUpperCase() + k.slice(1)}><input className="field" type="time" value={meals[k]} onChange={e => setMeal(k, e.target.value)} /></Field>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="“Before” = minutes before"><input className="field" type="number" min={5} max={90} value={meals.beforeMins} onChange={e => setMeal('beforeMins', Number(e.target.value) || 30)} /></Field>
          <Field label="“After” = minutes after"><input className="field" type="number" min={0} max={90} value={meals.afterMins} onChange={e => setMeal('afterMins', Number(e.target.value) || 0)} /></Field>
        </div>
      </Card>

      <SectionTitle>SOS · emergency alert</SectionTitle>
      <Card className="space-y-4 p-5">
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-red-600 text-white"><Siren size={19} /></div>
          <div className="flex-1">
            <div className="text-[14.5px] font-bold">SOS button on the home screen</div>
            <div className="text-[12px] leading-snug text-slate-500">{senior ? 'Always on for ages 60 and above.' : 'Optional. Always on automatically from age 60.'} Hold it for 2 seconds: it calls your first contact and opens WhatsApp and SMS with your location to all of them at once.</div>
          </div>
          <button disabled={senior} onClick={() => update(d => { d.settings.sosEnabled = !d.settings.sosEnabled; })} className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${senior || data.settings.sosEnabled ? 'bg-red-600' : 'bg-slate-300'} disabled:opacity-60`} aria-label="Toggle SOS">
            <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${senior || data.settings.sosEnabled ? 'left-[22px]' : 'left-0.5'}`} />
          </button>
        </div>
        <div className="card overflow-hidden !shadow-none ring-1 ring-slate-100">
          {contacts.length === 0 && <div className="p-4 text-center text-[13px] text-slate-400">No SOS contacts yet</div>}
          {contacts.map((c, i) => (
            <div key={c.id} className={clsx('flex items-center gap-3 px-4 py-3', i && 'border-t border-slate-100')}>
              <div className="grid h-9 w-9 place-items-center rounded-full bg-red-50 text-[14px] font-bold text-red-600">{i + 1}</div>
              <div className="min-w-0 flex-1"><div className="truncate text-[14px] font-semibold">{c.name}</div><div className="text-[12px] text-slate-500">{c.phone}{i === 0 ? ' · called first' : ''}</div></div>
              <button onClick={() => update(d => { d.sos!.contacts = d.sos!.contacts.filter(x => x.id !== c.id); })} className="grid h-8 w-8 place-items-center rounded-full bg-slate-100 text-slate-500" aria-label="Remove"><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
        <Button full variant="secondary" onClick={pick}><Contact size={16} /> Pick from phone contacts</Button>
        <div className="flex gap-2">
          <input className="field" placeholder="Name" value={cName} onChange={e => setCName(e.target.value)} />
          <input className="field" placeholder="+91 98…" inputMode="tel" value={cPhone} onChange={e => setCPhone(e.target.value)} />
          <button onClick={() => addContact(cName, cPhone)} className="pressable grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-slate-900 text-white" aria-label="Add contact"><UserPlus size={18} /></button>
        </div>
        {(senior || data.settings.sosEnabled) && <SosButton />}
        <p className="text-[11.5px] leading-relaxed text-slate-400">For your safety the phone shows the text and call ready to send, and you tap Send or Call; browsers don't let apps text or dial on their own. The native Android app could send them automatically.</p>
      </Card>
    </Screen>
  );
}
