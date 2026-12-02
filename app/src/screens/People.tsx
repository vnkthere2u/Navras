import { useRef, useState } from 'react';
import clsx from 'clsx';
import { Cake, Heart, Users, Copy, Check, Shuffle, Download, Contact, CalendarDays, Smartphone } from 'lucide-react';
import { useStore } from '../lib/store';
import { section } from '../lib/sections';
import { todayIso, nextAnnual, daysUntil, relDay, shortDate, ageOn, longDate } from '../lib/format';
import { parseVcf } from '../lib/ingest/vcf';
import { parseIcs, birthdayName } from '../lib/ingest/ics';
import { randomId } from '../lib/crypto';
import { wish, whatsappLink, type Occasion } from '../lib/wishes';
import { Screen, Card, SectionTitle, Empty, Button, Sheet, SourceChip, Segmented } from '../components/ui';
import type { Person } from '../lib/types';

function WhatsAppIcon({ size = 18 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .2-1.3c-.1-.1-.3-.2-.5-.3Z" /></svg>;
}

function occasionOf(p: Person): Occasion { return p.birthday ? 'birthday' : 'anniversary'; }

export function WishSheet({ person, onClose }: { person: Person; onClose: () => void }) {
  const me = useStore(s => s.data.identity.fullName);
  const update = useStore(s => s.update);
  const [variant, setVariant] = useState(0);
  const [signed, setSigned] = useState(!!me);
  const [copied, setCopied] = useState(false);
  const occ = occasionOf(person);
  const date = person.birthday ?? person.anniversary;
  const next = nextAnnual(date)!;
  const years = ageOn(date, next);
  const [text, setText] = useState(() => wish({ name: person.name, relation: person.relation, occasion: occ, years, from: me, variant: 0 }));
  const regen = (v: number, s = signed) => { setVariant(v); setText(wish({ name: person.name, relation: person.relation, occasion: occ, years, from: s ? me : undefined, variant: v })); };
  const pickPhone = async () => {
    const nav = navigator as any;
    if (!nav.contacts?.select) { useStore.getState().toast('Contact picker isn’t available in this browser — type the number instead', 'warn'); return; }
    const [c] = await nav.contacts.select(['tel'], { multiple: false });
    const tel = c?.tel?.[0];
    if (tel) update(d => { d.people.find(x => x.id === person.id)!.phone = tel; });
  };

  return (
    <Sheet open onClose={onClose} title={`Wish ${person.name.split(' ')[0]}`}>
      <div className="mb-3 text-[12.5px] text-slate-500">{occ === 'birthday' ? 'Birthday' : 'Anniversary'} {/^(Today|Tomorrow|in )/.test(relDay(next)) ? relDay(next).toLowerCase() : 'on ' + relDay(next)} · {longDate(next)}{years ? ` · ${occ === 'birthday' ? 'turns' : 'year'} ${years}` : ''}</div>
      <textarea className="field min-h-[120px] text-[15px] leading-relaxed" value={text} onChange={e => setText(e.target.value)} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button onClick={() => regen(variant + 1)} className="pressable inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-[12.5px] font-semibold text-slate-700"><Shuffle size={14} /> Another version</button>
        {me && <label className="flex items-center gap-1.5 text-[12.5px] text-slate-600"><input type="checkbox" checked={signed} onChange={e => { setSigned(e.target.checked); regen(variant, e.target.checked); }} className="accent-indigo-600" /> Sign as {me.split(' ')[0]}</label>}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <Button variant="secondary" onClick={async () => { try { await navigator.clipboard.writeText(text); } catch { /* ignore */ } setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Copied' : 'Copy'}</Button>
        <a href={whatsappLink(text, person.phone)} target="_blank" rel="noreferrer" className="pressable inline-flex h-11 items-center justify-center gap-2 rounded-2xl bg-[#25D366] text-[14.5px] font-semibold text-white"><WhatsAppIcon /> WhatsApp</a>
      </div>
      <div className="mt-3 flex items-center justify-between rounded-2xl bg-slate-50 px-3 py-2 text-[12px] text-slate-500">
        <span>{person.phone ? `Sends to ${person.phone}` : 'No number saved — WhatsApp will ask whom to send it to'}</span>
        <button onClick={pickPhone} className="font-semibold text-indigo-600">{person.phone ? 'Change' : 'Pick contact'}</button>
      </div>
    </Sheet>
  );
}

function ImportSheet({ onClose }: { onClose: () => void }) {
  const update = useStore(s => s.update);
  const toast = useStore(s => s.toast);
  const fileRef = useRef<HTMLInputElement>(null);
  const [src, setSrc] = useState<'google' | 'samsung' | 'iphone' | 'calendar'>('google');
  const steps: Record<typeof src, string[]> = {
    google: ['Open contacts.google.com in your phone browser (or tap the button below).', 'Tap ☰ menu → Export → choose “vCard (for iOS Contacts)” → Export. A .vcf file downloads.', 'Come back here and tap “Choose file”, then pick that .vcf file.'],
    samsung: ['Open the Samsung Contacts app → ☰ menu → Manage contacts → Import or export contacts.', 'Tap Export → Internal storage → Export. A .vcf file is saved in Downloads/Contacts.', 'Come back here, tap “Choose file”, and pick the .vcf file.'],
    iphone: ['Open icloud.com/contacts on any browser and sign in.', 'Select all contacts (⌘A or tap Select) → ⚙ → Export vCard.', 'Tap “Choose file” here and pick the downloaded .vcf file.'],
    calendar: ['Google Calendar on a computer: ⚙ Settings → Import & export → Export. Unzip it.', 'Or Samsung Calendar: share an event calendar as .ics.', 'Tap “Choose file” here and pick the .ics file. Yearly events and “birthday/anniversary” events are imported.']
  };
  const run = async (files: File[]) => {
    let added = 0, skipped = 0;
    const found: { name: string; birthday?: string; anniversary?: string; phone?: string }[] = [];
    for (const f of files) {
      const text = await f.text();
      if (/\.vcf$/i.test(f.name) || /BEGIN:VCARD/i.test(text)) found.push(...parseVcf(text));
      else if (/\.ics$/i.test(f.name) || /BEGIN:VCALENDAR/i.test(text)) {
        for (const ev of parseIcs(text)) {
          const who = birthdayName(ev.summary);
          if (!ev.start || !(who || ev.yearly)) continue;
          if (/anniversary/i.test(ev.summary)) found.push({ name: who ?? ev.summary, anniversary: ev.start });
          else found.push({ name: who ?? ev.summary, birthday: ev.start });
        }
      }
    }
    await update(d => {
      const key = (n: string, dt?: string) => `${n.trim().toLowerCase()}|${(dt ?? '').slice(-5)}`;
      const have = new Set(d.people.map(p => key(p.name, p.birthday ?? p.anniversary)));
      for (const c of found) {
        const dt = c.birthday ?? c.anniversary;
        if (have.has(key(c.name, dt))) { skipped++; continue; }
        have.add(key(c.name, dt));
        d.people.push({ id: randomId(), createdAt: new Date().toISOString(), source: { channel: 'calendar' }, name: c.name, birthday: c.birthday, anniversary: c.anniversary, phone: c.phone, relation: c.anniversary && !c.birthday ? 'Anniversary' : '' });
        added++;
      }
    });
    toast(found.length ? `${added} added${skipped ? `, ${skipped} already here` : ''}` : 'No birthdays or anniversaries found in that file', found.length ? 'ok' : 'warn');
    if (added) onClose();
  };
  return (
    <Sheet open onClose={onClose} title="Import birthdays & anniversaries">
      <p className="mb-3 text-[12.5px] leading-relaxed text-slate-500">Export your contacts once and Navras picks up every saved birthday and anniversary. The file is read on this phone and nothing is uploaded.</p>
      <div className="grid grid-cols-4 gap-2">
        {([['google', 'Google', Contact], ['samsung', 'Samsung', Smartphone], ['iphone', 'iPhone', Smartphone], ['calendar', 'Calendar', CalendarDays]] as const).map(([k, l, I]) => (
          <button key={k} onClick={() => setSrc(k)} className={clsx('pressable flex flex-col items-center gap-1.5 rounded-2xl py-3 text-[12px] font-semibold', src === k ? 'bg-pink-600 text-white' : 'bg-slate-100 text-slate-600')}><I size={18} />{l}</button>
        ))}
      </div>
      <ol className="mt-4 space-y-3">
        {steps[src].map((s, i) => <li key={i} className="flex gap-3 text-[13.5px] leading-relaxed text-slate-700"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-pink-600 text-[12px] font-bold text-white">{i + 1}</span>{s}</li>)}
      </ol>
      <div className="mt-5 space-y-2.5">
        {src === 'google' && <Button full variant="secondary" onClick={() => window.open('https://contacts.google.com/', '_blank')}>Open Google Contacts</Button>}
        <Button full onClick={() => fileRef.current?.click()}><Download size={16} /> Choose file (.vcf / .ics)</Button>
      </div>
      <input ref={fileRef} type="file" multiple accept=".vcf,.ics,text/vcard,text/x-vcard,text/calendar" className="hidden" onChange={e => run([...(e.target.files ?? [])])} />
    </Sheet>
  );
}

export function People() {
  const people = useStore(s => s.data.people);
  const update = useStore(s => s.update);
  const [open, setOpen] = useState<Person | null>(null);
  const [wishFor, setWishFor] = useState<Person | null>(null);
  const [importing, setImporting] = useState(false);
  const [filter, setFilter] = useState<'all' | 'birthday' | 'anniversary'>('all');
  const meta = section('people');
  const t = todayIso();
  const list = people.map(p => ({ p, next: nextAnnual(p.birthday ?? p.anniversary)! })).filter(x => x.next).sort((a, b) => a.next.localeCompare(b.next));
  const shown = list.filter(x => filter === 'all' || (filter === 'birthday' ? x.p.birthday : x.p.anniversary));
  const soon = list.filter(x => (daysUntil(x.next) ?? 99) <= 30);

  return (
    <Screen title="People" subtitle="Birthdays, anniversaries and ready-to-send wishes" accent={meta}>
      <Card onClick={() => setImporting(true)} className="flex items-center gap-3 p-4">
        <div className="grid h-10 w-10 place-items-center rounded-2xl" style={{ background: meta.soft, color: meta.color }}><Download size={18} /></div>
        <div className="flex-1"><div className="text-[14px] font-semibold">Import from contacts or calendar</div><div className="text-[12px] text-slate-500">Google, Samsung or iPhone contacts · Google Calendar</div></div>
      </Card>

      {people.length === 0 ? (
        <Empty icon={<Users size={26} />} title="No one added yet" body="Import your contacts above, or add someone with the + button." />
      ) : (
        <>
          {soon.length > 0 && (
            <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
              {soon.map(({ p, next }, i) => {
                const d = daysUntil(next)!;
                const age = ageOn(p.birthday ?? p.anniversary, next);
                return (
                  <div key={p.id} className={clsx('rise relative w-[160px] shrink-0 overflow-hidden rounded-[24px] p-4 text-white', `rise-${Math.min(6, i + 1)}`)} style={{ background: p.birthday ? 'linear-gradient(150deg,#F472B6,#DB2777 60%,#9D174D)' : 'linear-gradient(150deg,#FB7185,#E11D48)' }}>
                    <div className="absolute -top-6 -right-6 h-24 w-24 rounded-full bg-white/15" />
                    <div className="relative" onClick={() => setOpen(p)}>
                      <div className="grid h-11 w-11 place-items-center rounded-full bg-white/25 text-[17px] font-bold">{p.name[0]}</div>
                      <div className="mt-3 truncate text-[15px] font-bold">{p.name}</div>
                      <div className="text-[11.5px] text-white/85">{p.birthday ? (age ? `Turns ${age}` : 'Birthday') : age ? `${age} years` : 'Anniversary'} · {d === 0 ? 'today 🎉' : /^(Tomorrow|in )/.test(relDay(next)) ? relDay(next).toLowerCase() : relDay(next)}</div>
                    </div>
                    <button onClick={() => setWishFor(p)} className="pressable relative mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-white py-1.5 text-[12px] font-bold text-pink-600"><WhatsAppIcon size={14} /> Wish</button>
                  </div>
                );
              })}
            </div>
          )}
          <Segmented value={filter} onChange={setFilter} options={[{ value: 'all', label: `All (${list.length})` }, { value: 'birthday', label: 'Birthdays' }, { value: 'anniversary', label: 'Anniversaries' }]} />
          <SectionTitle>Upcoming first</SectionTitle>
          <div className="card overflow-hidden">
            {shown.map(({ p, next }, i) => (
              <div key={p.id} className={clsx('flex items-center gap-3 px-4 py-3', i && 'border-t border-slate-100')}>
                <div onClick={() => setOpen(p)} className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-full text-[15px] font-bold" style={{ background: meta.soft, color: meta.color }}>{p.name[0]}</div>
                <div onClick={() => setOpen(p)} className="min-w-0 flex-1 cursor-pointer">
                  <div className="truncate text-[14.5px] font-semibold">{p.name}</div>
                  <div className="flex items-center gap-1.5 text-[12px] text-slate-500">{p.birthday ? <Cake size={12} /> : <Heart size={12} />}{shortDate(next)}{p.relation ? ` · ${p.relation}` : ''} · <span className="font-semibold">{relDay(next)}</span></div>
                </div>
                <button onClick={() => setWishFor(p)} className="pressable grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#25D366]/10 text-[#128C7E]" aria-label="Wish"><WhatsAppIcon size={17} /></button>
              </div>
            ))}
          </div>
        </>
      )}
      {importing && <ImportSheet onClose={() => setImporting(false)} />}
      {wishFor && <WishSheet person={people.find(x => x.id === wishFor.id) ?? wishFor} onClose={() => setWishFor(null)} />}
      {open && (
        <Sheet open onClose={() => setOpen(null)} title={open.name}>
          <div className="space-y-3">
            <label className="block"><div className="mb-1.5 text-[12.5px] font-semibold text-slate-600">Relation (personalises the wish)</div>
              <input className="field" placeholder="Mother, friend, colleague…" defaultValue={open.relation} onBlur={e => update(d => { d.people.find(x => x.id === open.id)!.relation = e.target.value; })} /></label>
            <label className="block"><div className="mb-1.5 text-[12.5px] font-semibold text-slate-600">WhatsApp number</div>
              <input className="field" inputMode="tel" placeholder="+91…" defaultValue={open.phone} onBlur={e => update(d => { d.people.find(x => x.id === open.id)!.phone = e.target.value; })} /></label>
            <div className="rounded-2xl bg-slate-50 p-3 text-[13px]">
              {open.birthday && <div>🎂 Birthday: <b>{longDate(open.birthday.startsWith('--') ? `${t.slice(0, 4)}${open.birthday.slice(1)}` : open.birthday).replace(/, \d{4}$/, open.birthday.startsWith('--') ? '' : ', ' + open.birthday.slice(0, 4))}</b></div>}
              {open.anniversary && <div>💐 Anniversary: <b>{longDate(open.anniversary)}</b></div>}
              <div className="mt-1"><SourceChip source={open.source} /></div>
            </div>
            <Button full onClick={() => { setWishFor(open); setOpen(null); }}><WhatsAppIcon /> Write a wish</Button>
            <Button full variant="danger" onClick={() => { update(d => { d.people = d.people.filter(x => x.id !== open.id); }); setOpen(null); }}>Remove</Button>
          </div>
        </Sheet>
      )}
    </Screen>
  );
}
