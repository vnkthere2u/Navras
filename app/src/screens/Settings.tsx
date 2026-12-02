import { useRef, useState } from 'react';
import clsx from 'clsx';
import { Lock, Download, Upload, Bell, Server, KeyRound, Trash2, ShieldCheck, ShieldX, Smartphone, Cloud, Ban, FileUp, Play, CheckCircle2 } from 'lucide-react';
import { useStore } from '../lib/store';
import { exportVaultFile, importVaultFile } from '../lib/vault';
import { requestPermission, scheduleAll, planNotifications } from '../lib/notify';
import { sampleEmails } from '../lib/demo';
import { passwordCandidates } from '../lib/ingest/passwords';
import { shortDate, timeOf } from '../lib/format';
import { Screen, Card, SectionTitle, Button, Field, Pill } from '../components/ui';
import type { IngestResult } from '../lib/ingest/pipeline';

export function Settings() {
  const data = useStore(s => s.data);
  const update = useStore(s => s.update);
  const lock = useStore(s => s.lock);
  const wipe = useStore(s => s.wipe);
  const toast = useStore(s => s.toast);
  const [relay, setRelay] = useState(data.settings.relayUrl ?? '');
  const [id, setId] = useState({ ...data.identity, cards: (data.identity.cardLast4s ?? []).join(', ') });
  const [confirmWipe, setConfirmWipe] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const saveIdentity = () => update(d => {
    d.identity = { fullName: id.fullName?.trim(), pan: id.pan?.toUpperCase().trim(), dob: id.dob, mobileLast4: id.mobileLast4?.trim(), cardLast4s: id.cards.split(/[,\s]+/).filter(x => /^\d{4}$/.test(x)) };
  }).then(() => toast('Saved. These details stay on this phone only.'));

  return (
    <Screen title="Settings" subtitle="Everything stays on this phone">
      <SectionTitle>Statement passwords</SectionTitle>
      <Card className="space-y-3.5 p-5">
        <p className="text-[12.5px] leading-relaxed text-slate-500">Banks and fund houses lock statement PDFs with simple passwords built from your PAN, date of birth or name. Navras builds those passwords from these details and opens the PDFs on this phone. These are not login passwords, and they never leave this device.</p>
        <Field label="Full name (as on bank records)"><input className="field" value={id.fullName ?? ''} onChange={e => setId({ ...id, fullName: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="PAN"><input className="field uppercase" maxLength={10} value={id.pan ?? ''} onChange={e => setId({ ...id, pan: e.target.value })} /></Field>
          <Field label="Date of birth"><input className="field" type="date" value={id.dob ?? ''} onChange={e => setId({ ...id, dob: e.target.value })} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Mobile (last 4)"><input className="field" inputMode="numeric" maxLength={4} value={id.mobileLast4 ?? ''} onChange={e => setId({ ...id, mobileLast4: e.target.value })} /></Field>
          <Field label="Card last 4s"><input className="field" inputMode="numeric" placeholder="4417, 9021" value={id.cards} onChange={e => setId({ ...id, cards: e.target.value })} /></Field>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[11.5px] text-slate-400">{passwordCandidates(data.identity).length} password patterns ready</span>
          <Button onClick={saveIdentity}><KeyRound size={16} /> Save</Button>
        </div>
      </Card>

      <SectionTitle>Reminders</SectionTitle>
      <Card className="space-y-3 p-5">
        <Field label="Morning brief time"><input className="field" type="time" value={data.settings.morningBriefTime} onChange={e => update(d => { d.settings.morningBriefTime = e.target.value; })} /></Field>
        <Button full variant="secondary" onClick={async () => { const ok = await requestPermission(); if (ok) { const n = await scheduleAll(useStore.getState().data); toast(`${n} reminders scheduled`); } else toast('Notifications were not allowed', 'warn'); }}><Bell size={16} /> Allow notifications</Button>
        <div className="text-[11.5px] text-slate-400">Next: {planNotifications(data).slice(0, 3).map(p => `${p.title} (${shortDate(p.at.toISOString())} ${timeOf(p.at.toISOString())})`).join(' · ') || 'nothing scheduled'}</div>
      </Card>

      <SectionTitle>Relay server</SectionTitle>
      <Card className="space-y-3 p-5">
        <p className="text-[12.5px] leading-relaxed text-slate-500">The relay receives forwarded mail at your private addresses and locks it with your phone’s key before storing it. It also serves the public fund price list (NAV). It can’t read your mail.</p>
        <Field label="Relay URL"><input className="field" placeholder="https://relay.navras.app" value={relay} onChange={e => setRelay(e.target.value)} /></Field>
        <Field label="Mail domain"><input className="field" value={data.settings.relayDomain} onChange={e => update(d => { d.settings.relayDomain = e.target.value; })} /></Field>
        <Button full variant="secondary" onClick={() => update(d => { d.settings.relayUrl = relay.trim(); }).then(() => toast('Relay saved'))}><Server size={16} /> Save relay</Button>
      </Card>

      <SectionTitle>Backup</SectionTitle>
      <Card className="space-y-2.5 p-5">
        <p className="text-[12.5px] text-slate-500">The backup file stays locked. Restoring it needs your passcode, so keep both safe.</p>
        <Button full variant="secondary" onClick={async () => { const b = await exportVaultFile(); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `navras-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click(); }}><Download size={16} /> Export encrypted backup</Button>
        <Button full variant="ghost" onClick={() => fileRef.current?.click()}><Upload size={16} /> Restore from backup</Button>
        <input ref={fileRef} type="file" accept="application/json" className="hidden" onChange={async e => { const f = e.target.files?.[0]; if (!f) return; try { await importVaultFile(await f.text()); toast('Backup restored. Unlock it with that backup’s passcode.'); lock(); } catch (err: any) { toast(err.message, 'err'); } }} />
      </Card>

      <div className="grid grid-cols-2 gap-2.5">
        <Button variant="secondary" onClick={lock}><Lock size={16} /> Lock now</Button>
        <Button variant="danger" onClick={() => (confirmWipe ? wipe() : setConfirmWipe(true))}><Trash2 size={16} /> {confirmWipe ? 'Tap to erase' : 'Erase all'}</Button>
      </div>
      <p className="text-center text-[11px] text-slate-400">Navras v0.1 · information only, no advice or payments</p>
    </Screen>
  );
}

export function Privacy() {
  const data = useStore(s => s.data);
  const blocked = data.log.filter(l => l.kind === 'blocked').length;
  const counts = [
    ['Cards', data.cards.length], ['Bills', data.bills.length], ['Subscriptions', data.subscriptions.length], ['Holdings', data.holdings.length],
    ['Trips', data.trips.length], ['Medicines', data.medicines.length], ['People', data.people.length], ['Notes', data.notes.length]
  ] as const;
  return (
    <Screen title="Privacy centre" subtitle="Exactly what Navras can and cannot do">
      <div className="rise overflow-hidden rounded-[26px] p-5 text-white" style={{ background: 'radial-gradient(120% 140% at 0% 0%,#34D399 0%,transparent 55%),#047857' }}>
        <ShieldCheck size={28} />
        <div className="mt-3 text-[22px] font-bold tracking-[-0.02em]">Your data is locked on this phone</div>
        <div className="mt-1 text-[13px] text-white/85">AES-256 encrypted with a key from your passcode. {blocked} authentication email{blocked === 1 ? '' : 's'} blocked so far.</div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Card className="p-4">
          <div className="mb-2 text-[12px] font-bold tracking-wide text-emerald-700 uppercase">Navras does</div>
          {['Read forwarded bills & statements', 'Open statement PDFs on this phone', 'Download public price lists', 'Remind you of dates'].map(t => <div key={t} className="flex gap-1.5 py-1 text-[12.5px]"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-500" />{t}</div>)}
        </Card>
        <Card className="p-4">
          <div className="mb-2 text-[12px] font-bold tracking-wide text-red-600 uppercase">Navras never</div>
          {['Asks for bank or email passwords', 'Reads SMS (no permission at all)', 'Keeps OTP or login emails', 'Makes payments or gives advice'].map(t => <div key={t} className="flex gap-1.5 py-1 text-[12.5px]"><Ban size={14} className="mt-0.5 shrink-0 text-red-500" />{t}</div>)}
        </Card>
      </div>
      <Card className="p-5">
        <div className="mb-3 text-[13.5px] font-bold">Where things live</div>
        {[
          { icon: Smartphone, t: 'This phone', d: 'All your data, sender choices, statement-password details, mailbox keys', tone: 'green' },
          { icon: Cloud, t: 'Relay server', d: 'Random addresses, public keys, locked mail it can’t read (deleted after your phone collects it, or after 30 days)', tone: 'indigo' },
          { icon: ShieldX, t: 'Nobody else', d: 'No analytics, no ad SDKs, no cloud AI', tone: 'slate' }
        ].map(({ icon: Icon, t, d }) => (
          <div key={t} className="flex gap-3 py-2"><Icon size={18} className="mt-0.5 text-slate-500" /><div><div className="text-[13.5px] font-semibold">{t}</div><div className="text-[12px] text-slate-500">{d}</div></div></div>
        ))}
      </Card>
      <Card className="p-5">
        <div className="mb-2 text-[13.5px] font-bold">Stored on this phone</div>
        <div className="grid grid-cols-4 gap-2 text-center">{counts.map(([k, v]) => <div key={k} className="rounded-xl bg-slate-50 p-2"><div className="num text-[17px] font-bold">{v}</div><div className="text-[10.5px] text-slate-500">{k}</div></div>)}</div>
      </Card>
      <SectionTitle>Activity log</SectionTitle>
      <div className="card overflow-hidden">
        {data.log.length === 0 && <div className="p-5 text-center text-[13px] text-slate-400">No activity yet</div>}
        {data.log.slice(0, 30).map((l, i) => (
          <div key={i} className={clsx('flex gap-3 px-4 py-3 text-[12.5px]', i && 'border-t border-slate-100')}>
            <Pill tone={l.kind === 'blocked' ? 'red' : l.kind === 'error' ? 'amber' : 'slate'}>{l.kind === 'blocked' ? 'Blocked' : l.kind === 'error' ? 'Issue' : 'Info'}</Pill>
            <span className="flex-1 text-slate-600">{l.text}</span>
            <span className="text-slate-400">{shortDate(l.at)}</span>
          </div>
        ))}
      </div>
    </Screen>
  );
}

export function Lab() {
  const ingestEmail = useStore(s => s.ingestEmail);
  const ingestFiles = useStore(s => s.ingestFiles);
  const mailboxes = useStore(s => s.data.mailboxes);
  const go = useStore(s => s.go);
  const [mbId, setMbId] = useState(mailboxes[0]?.id ?? '');
  const [results, setResults] = useState<{ label: string; r: IngestResult }[]>([]);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const describe = (r: IngestResult) => {
    if (r.verification) return { tone: 'indigo' as const, text: `Confirmation code captured: ${r.verification.code ?? 'link'}` };
    if (r.blocked.length) return { tone: 'red' as const, text: 'Destroyed by OTP firewall' };
    if (r.duplicates) return { tone: 'slate' as const, text: 'Duplicate merged' };
    if (r.lockedPdf?.length) return { tone: 'amber' as const, text: 'PDF locked — add statement details in Settings' };
    const items = [...r.items, ...r.autoCommit];
    if (items.length) return { tone: 'green' as const, text: `${items.length} item${items.length > 1 ? 's' : ''}: ${items.map(i => i.summary).join(' · ')}${r.items.length ? ' → waiting in Review' : ' → added'}` };
    if (r.ignored) return { tone: 'slate' as const, text: 'Ignored sender' };
    return { tone: 'slate' as const, text: r.log.join(' ') || 'Nothing extracted' };
  };

  return (
    <Screen title="Test lab" subtitle="See how the pipeline handles real-world emails">
      <Card className="space-y-3 p-5">
        <div className="text-[13.5px] font-bold">Pretend these arrived in</div>
        <select className="field" value={mbId} onChange={e => setMbId(e.target.value)}>
          <option value="">No inbox (direct)</option>
          {mailboxes.map(m => <option key={m.id} value={m.id}>{m.label} · {m.address}</option>)}
        </select>
        <div className="grid gap-2">
          {sampleEmails().map(s => (
            <button key={s.label} disabled={busy} onClick={async () => { setBusy(true); const r = await ingestEmail(s.raw, mbId || undefined); setResults(x => [{ label: s.label, r }, ...x]); setBusy(false); }} className="pressable flex items-center gap-3 rounded-2xl bg-slate-50 px-4 py-3 text-left text-[13.5px] font-semibold">
              <Play size={15} className="text-indigo-600" /> {s.label}
            </button>
          ))}
        </div>
      </Card>
      <Card className="p-5">
        <div className="text-[13.5px] font-bold">Import your own file</div>
        <p className="mt-1 text-[12px] text-slate-500">.eml emails, statement or CAS PDFs (password-locked is fine), or .ics calendars. Everything is processed on this phone. On Android you can also share files to Navras from any app.</p>
        <Button full variant="secondary" className="mt-3" onClick={() => fileRef.current?.click()}><FileUp size={16} /> Choose files</Button>
        <input ref={fileRef} multiple type="file" accept=".eml,.pdf,.ics,message/rfc822,application/pdf,text/calendar" className="hidden" onChange={async e => {
          const files = [...(e.target.files ?? [])]; if (!files.length) return;
          setBusy(true); const rs = await ingestFiles(files); setResults(x => [...rs.map((r, i) => ({ label: files[i].name, r })), ...x]); setBusy(false);
        }} />
      </Card>
      {results.length > 0 && (
        <>
          <SectionTitle action={<button className="text-[12.5px] font-semibold text-indigo-600" onClick={() => go({ name: 'inbox' })}>Open Review</button>}>Results</SectionTitle>
          <div className="card overflow-hidden">
            {results.map((x, i) => { const d = describe(x.r); return (
              <div key={i} className={clsx('px-4 py-3', i && 'border-t border-slate-100')}>
                <div className="text-[13.5px] font-semibold">{x.label}</div>
                <div className="mt-1"><Pill tone={d.tone}>{d.text}</Pill></div>
              </div>
            ); })}
          </div>
        </>
      )}
    </Screen>
  );
}
