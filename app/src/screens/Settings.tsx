import { useEffect, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { Lock, Download, Upload, Bell, Server, KeyRound, Trash2, ShieldCheck, ShieldX, Smartphone, Cloud, Ban, FileUp, Play, CheckCircle2, BellRing, Eraser, Loader2, ChevronDown } from 'lucide-react';
import { useStore } from '../lib/store';
import { exportVaultFile, importVaultFile, passcodeLength, changePasscode, listRestorePoints, useRestorePoint as restoreFrom, type RestorePoint } from '../lib/vault';
import { planNotifications } from '../lib/notify';
import { enablePush, disablePush, syncPushSchedule, pushSupported, subscribeOwnerAlerts, fetchUsage } from '../lib/push';
import { sampleEmails } from '../lib/demo';
import { passwordCandidates } from '../lib/ingest/passwords';
import { shortDate, timeOf } from '../lib/format';
import { Screen, Card, SectionTitle, Button, Field, Pill } from '../components/ui';
import { PlatformGuide, Steps } from '../components/PlatformGuide';
import type { IngestResult } from '../lib/ingest/pipeline';
import { TICKER_OPTIONS, TICKER_DEFAULT } from '../components/MarketStrip';
import { APP_VERSION } from '../lib/update';
import { linkUrl, linkCode, pendingLink } from '../lib/sync';
import QRCode from 'qrcode';
import { BASE_CURRENCIES, FALLBACK_INR_PER, fmtMoney } from '../lib/money';
import { VOICE_LANGS, autoVoiceLang } from '../lib/voice';
import { OPTIONAL_SECTIONS } from '../lib/sections';
import { SectionToggles } from '../components/SectionPicker';

/** Amounts in other currencies are shown with their equivalent in this one; totals add up in it. */
function CurrencyCard() {
  const data = useStore(s => s.data);
  const update = useStore(s => s.update);
  const base = data.settings.currency || 'INR';
  const rate = (c: string) => data.fx?.inrPer[c] ?? FALLBACK_INR_PER[c];
  const sample = base === 'INR' ? 'USD' : 'INR';
  const oneSample = base === 'INR' ? rate('USD') : 1 / rate(base);
  return (
    <Card className="space-y-2.5 p-5">
      <Field label="Show equivalents and totals in">
        <select className="field" value={base} onChange={e => { const c = e.target.value; update(d => { d.settings.currency = c; }).then(() => useStore.getState().toast(`Equivalents now shown in ${c}`)); }}>
          {BASE_CURRENCIES.map(([c, n]) => <option key={c} value={c}>{c} · {n}</option>)}
        </select>
      </Field>
      <div className="text-[11.5px] leading-relaxed text-slate-500">
        Each amount stays in its own currency, with “~ {fmtMoney(1, base)}…” beside it when it is in another one. Amounts you type without a currency are taken as {base}.
        <span className="mt-1 block font-semibold text-slate-600">1 {sample} = {fmtMoney(oneSample, base, { decimals: oneSample < 10 ? 4 : 2 })} · {data.fx?.source === 'live' && data.fx.at ? `rates of ${shortDate(data.fx.at.slice(0, 10))}` : 'approximate rates until today’s are fetched'}</span>
      </div>
    </Card>
  );
}

/** A Settings group: closed by default, title and a one-line summary on the bar. */
function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  // Another screen can send you straight to one group (e.g. Review → Statement passwords).
  const [open] = useState(() => { const o = sessionStorage.getItem('navras.settingsOpen') === title; if (o) sessionStorage.removeItem('navras.settingsOpen'); return o; });
  return (
    <details open={open} className="group rounded-[22px] bg-white shadow-[0_10px_28px_-22px_rgba(80,50,30,.35)] ring-1 ring-[#191714]/5 open:pb-3">
      <summary className="pressable flex cursor-pointer list-none items-center gap-3 px-4 py-3.5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1"><span className="block text-[15px] font-bold">{title}</span>{hint && <span className="block truncate text-[12px] text-[#6E675D]">{hint}</span>}</span>
        <ChevronDown size={18} className="shrink-0 text-[#6E675D] transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-2.5 px-2">{children}</div>
    </details>
  );
}

export function Settings() {
  const data = useStore(s => s.data);
  const update = useStore(s => s.update);
  const lock = useStore(s => s.lock);
  const wipe = useStore(s => s.wipe);
  const toast = useStore(s => s.toast);
  const [relay, setRelay] = useState(data.settings.relayUrl ?? '');
  const [id, setId] = useState({ ...data.identity, cards: (data.identity.cardLast4s ?? []).join(', '), phones: (data.identity.mobiles?.length ? data.identity.mobiles : data.identity.mobileLast4 ? [data.identity.mobileLast4] : []).join(', ') });
  const [confirmWipe, setConfirmWipe] = useState(false);
  // Server settings are for the app's owner only: shown after tapping the version line 7 times.
  const [owner, setOwner] = useState(() => sessionStorage.getItem('navras.owner') === '1');
  const taps = useRef(0);
  const tapVersion = () => { if (++taps.current >= 7 && !owner) { sessionStorage.setItem('navras.owner', '1'); setOwner(true); toast('Owner settings shown'); } };
  const fileRef = useRef<HTMLInputElement>(null);

  const saveIdentity = () => update(d => {
    d.identity = { fullName: id.fullName?.trim(), pan: id.pan?.toUpperCase().trim(), dob: id.dob, mobiles: id.phones.split(/[,;]+/).map(x => x.trim()).filter(x => x.replace(/\D/g, '').length >= 4), mobileLast4: id.phones.split(/[,;]+/).map(x => x.replace(/\D/g, '')).find(x => x.length >= 4)?.slice(-4), cardLast4s: id.cards.split(/[,\s]+/).filter(x => /^\d{4}$/.test(x)) };
  }).then(() => toast('Saved. These details stay on this phone only.'));

  return (
    <Screen lead="Settings &" title="security" subtitle="Everything stays on this phone.">
      <div className="space-y-2.5">
      <Group title="Sections" hint={`${OPTIONAL_SECTIONS.length - (data.settings.hiddenSections ?? []).length} of ${OPTIONAL_SECTIONS.length} shown`}>
        <SectionToggles hidden={data.settings.hiddenSections ?? []} onChange={h => update(d => { d.settings.hiddenSections = h; })} />
        <p className="text-[11.5px] leading-relaxed text-slate-500">Switched-off sections disappear from Today, the menu, search and reminders. Their items are kept and still read from your mail, so switching one back on shows everything.</p>
      </Group>

      <Group title="Statement passwords" hint={`${passwordCandidates(data.identity).length} patterns ready`}>
      <Card className="space-y-3.5 p-5">
        <p className="text-[12.5px] leading-relaxed text-slate-500">Banks and fund houses lock statement PDFs with simple passwords built from your PAN, date of birth or name. Navras builds those passwords from these details and opens the PDFs on this phone. These are not login passwords, and they never leave this device.</p>
        <Field label="Full name (as on bank records)"><input className="field" value={id.fullName ?? ''} onChange={e => setId({ ...id, fullName: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="PAN"><input className="field uppercase" maxLength={10} value={id.pan ?? ''} onChange={e => setId({ ...id, pan: e.target.value })} /></Field>
          <Field label="Date of birth"><input className="field" type="date" value={id.dob ?? ''} onChange={e => setId({ ...id, dob: e.target.value })} /></Field>
        </div>
        <Field label="Mobile numbers (separate with commas)"><input className="field" inputMode="tel" placeholder="98100 12345, +971 50 123 4567" value={id.phones} onChange={e => setId({ ...id, phones: e.target.value })} /></Field>
        <Field label="Card last 4s (separate with commas)"><input className="field" inputMode="numeric" placeholder="4417, 9021" value={id.cards} onChange={e => setId({ ...id, cards: e.target.value })} /></Field>
        <div className="flex items-center justify-between">
          <span className="text-[11.5px] text-slate-400">{passwordCandidates(data.identity).length} password patterns ready</span>
          <Button onClick={saveIdentity}><KeyRound size={16} /> Save</Button>
        </div>
      </Card>
      </Group>

      <Group title="Your devices" hint="Link another phone or laptop">
        <DevicesCard />
      </Group>

      <Group title="Passcode" hint="Change it, fingerprint or face">
        <PasscodeCard />
        <BioCard />
      </Group>

      <Group title="Reminders" hint={`Morning brief at ${data.settings.morningBriefTime}`}>
      <PushCard />
      <Card className="space-y-3 p-5">
        <Field label="Morning brief time"><input className="field" type="time" value={data.settings.morningBriefTime} onChange={e => update(d => { d.settings.morningBriefTime = e.target.value; })} /></Field>
        <div className="text-[11.5px] text-slate-400">Next: {planNotifications(data).slice(0, 3).map(p => `${p.title} (${shortDate(p.at.toISOString())} ${timeOf(p.at.toISOString())})`).join(' · ') || 'nothing scheduled'}</div>
      </Card>
      </Group>

      <Group title="Appearance" hint={data.settings.festiveOff ? 'Seasonal touches off' : 'Seasonal touches on'}>
        <Card className="p-5">
          <label className="flex items-center justify-between gap-3">
            <span><span className="block text-[14.5px] font-bold">Seasonal touches</span><span className="block text-[12px] text-slate-500">Gentle snowfall, a holly sprig and twinkling lights in December and the first week of January</span></span>
            <input type="checkbox" className="h-5 w-5 accent-[#191714]" checked={!data.settings.festiveOff} onChange={e => update(d => { d.settings.festiveOff = e.target.checked ? undefined : true; })} />
          </label>
        </Card>
      </Group>

      <Group title="Display currency" hint={data.settings.currency || 'INR'}>
        <CurrencyCard />
      </Group>

      <Group title="Voice" hint="Speech accent">
      <Card className="space-y-2 p-5">
        <Field label="Speech recognition accent">
          <select className="field" value={data.settings.voiceLang ?? 'auto'} onChange={e => { const v = e.target.value; update(d => { d.settings.voiceLang = v; }); }}>
            {VOICE_LANGS.map(([v, n]) => <option key={v} value={v}>{n}{v === 'auto' ? ` — now ${autoVoiceLang()}` : ''}</option>)}
          </select>
        </Field>
        <div className="text-[11.5px] leading-relaxed text-slate-500">Pick the accent closest to yours if words are misheard. Instructions are read in English; Hindi words like “kal” and “aaj” still work.</div>
      </Card>
      </Group>

      <Group title="Market strip" hint={data.settings.ticker?.on ? 'On' : 'Off'}>
        <TickerCard />
      </Group>

      {data.settings.demo || [data.cards, data.bills, data.subscriptions, data.holdings, data.trips, data.people, data.notes, data.medicines].some(l => (l as { source: { sample?: boolean } }[]).some(x => x.source?.sample)) ? (
        <Group title="Sample data" hint="Remove demo items">
          <Card className="flex items-center gap-3 p-4">
            <div className="flex-1 text-[12.5px] leading-snug text-slate-600">Items tagged <b>SAMPLE</b> are demo or test-lab data, not yours. Remove them before you start using Navras for real.</div>
            <Button variant="secondary" onClick={async () => { const n = await useStore.getState().clearSample(); toast(`${n} sample items removed`); }}><Eraser size={16} /> Clear</Button>
          </Card>
        </Group>
      ) : null}

      <Group title="Backup" hint="Locked backup file">
      <Card className="space-y-2.5 p-5">
        <p className="text-[12.5px] text-slate-500">The backup file stays locked. Restoring it needs your passcode, so keep both safe.</p>
        <Button full variant="secondary" onClick={async () => { const b = await exportVaultFile(); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `navras-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click(); }}><Download size={16} /> Export encrypted backup</Button>
        <Button full variant="ghost" onClick={() => fileRef.current?.click()}><Upload size={16} /> Restore from backup</Button>
        <RestorePoints />
        <input ref={fileRef} type="file" accept="application/json" className="hidden" onChange={async e => { const f = e.target.files?.[0]; if (!f) return; try { await importVaultFile(await f.text()); toast('Backup restored. Unlock it with that backup’s passcode.'); lock(true); } catch (err: any) { toast(err.message, 'err'); } }} />
      </Card>
      </Group>

      {owner && <Group title="Advanced (server)" hint="Relay and storage">
        <div className="space-y-3">
      <div className="kicker px-1">Relay server</div>
      <Card className="space-y-3 p-5">
        <p className="text-[12.5px] leading-relaxed text-slate-500">The relay receives forwarded mail at your private addresses and locks it with your phone’s key before storing it. It also serves the public fund price list (NAV). It can’t read your mail.</p>
        <Field label="Relay URL"><input className="field" placeholder="https://relay.navras.app" value={relay} onChange={e => setRelay(e.target.value)} /></Field>
        <Field label="Mail domain"><input className="field" value={data.settings.relayDomain} onChange={e => update(d => { d.settings.relayDomain = e.target.value; })} /></Field>
        <Button full variant="secondary" onClick={() => update(d => { d.settings.relayUrl = relay.trim(); }).then(() => toast('Relay saved'))}><Server size={16} /> Save relay</Button>
      </Card>

      <div className="kicker px-1">Owner · server storage</div>
      <OwnerCard />
        </div>
      </Group>}
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <Button variant="secondary" onClick={() => lock()}><Lock size={16} /> Lock now</Button>
        <Button variant="danger" onClick={() => { if (!confirmWipe) { setConfirmWipe(true); return; } if ((window.prompt('This deletes everything Navras keeps on this phone. Type ERASE to confirm.') ?? '').trim().toUpperCase() === 'ERASE') wipe(); else setConfirmWipe(false); }}><Trash2 size={16} /> {confirmWipe ? 'Tap to erase' : 'Erase all'}</Button>
      </div>
      <p onClick={tapVersion} className="select-none text-center text-[11px] text-slate-400">Navras · version {APP_VERSION} · updates itself automatically<br />Information only, no advice or payments<br /><span className="text-[#191714]/25">Created by Vinayak · © {new Date().getFullYear()} Navras. All rights reserved. No copying, scraping, reverse engineering or AI training.</span></p>
    </Screen>
  );
}

function OwnerCard() {
  const data = useStore(s => s.data);
  const update = useStore(s => s.update);
  const toast = useStore(s => s.toast);
  const [code, setCode] = useState(data.admin?.code ?? '');
  const [busy, setBusy] = useState(false);
  const relay = data.settings.relayUrl;
  const u = data.admin?.lastUsage;
  const load = async (refresh = false, c = code) => {
    if (!relay) return;
    setBusy(true);
    try {
      const r = await fetchUsage(relay, c.trim(), refresh);
      await update(d => { d.admin = { ...(d.admin ?? {}), code: c.trim(), lastUsage: { bytes: r.bytes, at: r.at, limitBytes: r.limitBytes, pct: r.pct, blocked: r.blocked } }; });
    } catch (e: any) { toast(e.message, 'err'); }
    setBusy(false);
  };
  const mb = (b: number) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(2)} GB` : `${(b / 1024 ** 2).toFixed(1)} MB`);
  return (
    <Card className="space-y-3 p-5">
      <p className="text-[12.5px] leading-relaxed text-slate-500">For the app owner. The relay checks storage every hour against your 10 GB plan. It alerts at 50% and then at 60, 70, 80, 90 and 100%, and pauses new data at 95% so the plan is never exceeded.</p>
      {!data.admin?.code ? (
        <div className="flex gap-2">
          <input className="field" placeholder="Owner code (NAV-XXXX-XXXX)" value={code} onChange={e => setCode(e.target.value.toUpperCase())} autoCapitalize="characters" />
          <Button onClick={() => load(false)} disabled={!code || busy}>Pair</Button>
        </div>
      ) : (
        <>
          {u && (
            <div>
              <div className="flex items-end justify-between"><span className="num text-[22px] font-bold">{u.pct}%</span><span className="text-[12px] text-slate-500">{mb(u.bytes)} of {mb(u.limitBytes)} · checked {timeOf(u.at)}</span></div>
              <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: `${Math.max(1, Math.min(100, u.pct))}%`, background: u.pct >= 90 ? '#DC2626' : u.pct >= 50 ? '#F59E0B' : '#10B981' }} /></div>
              {u.blocked && <div className="mt-2 text-[12px] font-semibold text-red-600">New data is paused (storage above 95%).</div>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="secondary" disabled={busy} onClick={() => load(true, data.admin!.code!)}>Check now</Button>
            <Button variant={data.admin?.alertsOnThisPhone ? 'ghost' : 'primary'} disabled={busy} onClick={async () => {
              try { await subscribeOwnerAlerts(relay!, data.admin!.code!); await update(d => { d.admin = { ...d.admin, alertsOnThisPhone: true }; }); toast('Storage alerts will come to this phone'); } catch (e: any) { toast(e.message, 'err'); }
            }}>{data.admin?.alertsOnThisPhone ? 'Alerts on ✓' : 'Alert this phone'}</Button>
          </div>
        </>
      )}
    </Card>
  );
}

function PushCard() {
  const data = useStore(s => s.data);
  const update = useStore(s => s.update);
  const toast = useStore(s => s.toast);
  const [busy, setBusy] = useState(false);
  const on = !!data.push?.enabled;
  const relay = data.settings.relayUrl;
  const toggle = async () => {
    if (!relay) { toast('Reminders on this phone aren’t available right now. Try again later.', 'warn'); return; }
    setBusy(true);
    try {
      if (on) {
        await disablePush(relay, data.push!.deviceId, data.push!.token);
        await update(d => { d.push = undefined; d.settings.remindersOff = true; });
        toast('Locked-screen reminders turned off');
      } else {
        const r = await enablePush(relay);
        await update(d => { d.push = { deviceId: r.deviceId, token: r.token, endpoint: r.endpoint, enabled: true }; d.settings.remindersOff = undefined; });
        const n = await syncPushSchedule(useStore.getState().data, [], true);
        await update(d => { if (d.push) d.push.lastSync = new Date().toISOString(); });
        toast(`On. ${n} reminders scheduled for the next 2 weeks`);
      }
    } catch (e: any) { toast(e.message, 'err'); }
    setBusy(false);
  };
  const test = async () => {
    setBusy(true);
    try {
      await syncPushSchedule(useStore.getState().data, [{ id: 'test', at: new Date(Date.now() + 75e3), title: '🔔 Navras test reminder', body: 'If you see this with the screen locked, reminders work.' }], true);
      toast('Test scheduled — lock your phone now; it should ring in about a minute');
    } catch (e: any) { toast(e.message, 'err'); }
    setBusy(false);
  };
  return (
    <Card className="p-5">
      <div className="flex items-start gap-3">
        <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-2xl ${on ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-500'}`}><BellRing size={19} /></div>
        <div className="flex-1">
          <div className="text-[14.5px] font-bold">Reminders on locked phone</div>
          <div className="text-[12px] leading-snug text-slate-500">Medicines, dues, renewals and birthdays ring like any app notification, even when Navras is closed. Each reminder is encrypted on this phone, so the server only knows <i>when</i> to deliver it.</div>
        </div>
        <button disabled={busy || !pushSupported()} onClick={toggle} className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? 'bg-emerald-500' : 'bg-slate-300'} disabled:opacity-50`} aria-label="Toggle push">
          <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
        </button>
      </div>
      {!pushSupported() && <div className="mt-3 rounded-xl bg-amber-50 p-3 text-[12px] text-amber-900">This browser can’t receive push. On iPhone, open Navras from the Home Screen icon (Share → Add to Home Screen) and try again.</div>}
      {on && (
        <>
          <div className="mt-3 rounded-xl bg-slate-50 p-3 text-[12px] leading-snug text-slate-600">
            {data.push?.pending != null ? <><b>{data.push.pending}</b> reminders waiting on the server</> : 'Status not checked yet'}
            {data.push?.lastSent ? <> · last delivered {new Date(data.push.lastSent).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</> : null}
            {data.push?.note ? <div className="mt-1 text-amber-700">{data.push.note}</div> : null}
            <button className="mt-1.5 block font-semibold text-slate-900 underline" disabled={busy} onClick={async () => { setBusy(true); const r = await useStore.getState().repairPush(true); toast(r ?? 'Reminders are scheduled and healthy'); setBusy(false); }}>Check & repair now</button>
          </div>
          <label className="mt-3 flex items-center gap-3 rounded-xl bg-slate-50 p-3">
            <div className="flex-1 text-[12.5px] leading-snug text-slate-600"><b className="text-slate-900">New email alerts</b><br />A notification when an email reaches Navras, and one for each update it makes (new bill, due date changed, order shipped…). The server only knows that an email arrived, never what it says.</div>
            <input type="checkbox" className="h-5 w-5 accent-emerald-600" checked={data.settings.newMailAlerts !== false} onChange={async e => { const v = e.target.checked; await useStore.getState().update(d => { d.settings.newMailAlerts = v; }); syncPushSchedule(useStore.getState().data, [], true).catch(() => {}); }} />
          </label>
          <Button full variant="secondary" className="mt-3" disabled={busy} onClick={test}>{busy ? <Loader2 size={16} className="spin" /> : <Bell size={16} />} Send a test in 1 minute</Button>
          <Button full variant="ghost" className="mt-2" onClick={async () => {
            // Shows a notification straight from this phone: if this doesn't appear, the phone's settings are blocking Navras.
            const reg = await navigator.serviceWorker?.getRegistration();
            if (!reg || Notification.permission !== 'granted') { toast('Notifications are blocked for Navras on this phone — see the steps below', 'err'); return; }
            await reg.showNotification('🔔 Navras test (this phone)', { body: 'If you can see this, this phone shows Navras notifications.', icon: '/icon-192.png', badge: '/badge-96.png', tag: 'local-test' } as NotificationOptions);
          }}>Test on this phone now</Button>
          <div className="mt-3"><PlatformGuide title="Make sure it rings"
            android={<Steps items={[<>Settings → Apps → <b>Chrome</b> (or Navras if installed) → Notifications → allow, sound on, “Alert” style.</>, <>Chrome → ⋮ → Settings → Site settings → Notifications → <b>navras.org: Allowed</b>.</>, <>Settings → Apps → Chrome → Battery → <b>Unrestricted</b>; remove Chrome from “Sleeping apps” (Samsung).</>, <>Do Not Disturb / Modes: allow Chrome or Navras.</>, <>Open Navras about once a week so the next 2 weeks stay scheduled.</>]} />}
            ios={<Steps items={[<>Needs iOS 16.4 or later, and Navras added to the Home Screen (Safari → Share → <b>Add to Home Screen</b>).</>, <>Open Navras <b>from that icon</b>, then turn this switch on and allow notifications.</>, <>iPhone Settings → Notifications → <b>Navras</b> → Allow, Lock Screen, Sounds.</>, <>Focus modes: add Navras to allowed apps.</>, <>Open Navras about once a week so the next 2 weeks stay scheduled.</>]} />}
          /></div>
        </>
      )}
    </Card>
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
    <Screen lead="Privacy," title="in plain words">
      <div className="rise overflow-hidden rounded-[28px] bg-[#D9E0C8] p-5 [&_.text-white\/85]:text-[#191714]/75">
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
          { icon: Cloud, t: 'Navras servers', d: 'Random addresses and locked mail (deleted once your phone collects it, or after 30 days). Navras’s own reading engine reads each email once, in memory, to sort it and pull out the details; nothing readable is kept', tone: 'indigo' },
          { icon: ShieldX, t: 'Nobody else', d: 'No outside company reads your mail. No ads, no ad SDKs, no selling or training on your data', tone: 'slate' }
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
    <Screen lead="Test" title="lab" subtitle="See how the pipeline handles real-world emails.">
      <Card className="space-y-3 p-5">
        <div className="text-[13.5px] font-bold">Pretend these arrived in</div>
        <select className="field" value={mbId} onChange={e => setMbId(e.target.value)}>
          <option value="">No inbox (direct)</option>
          {mailboxes.map(m => <option key={m.id} value={m.id}>{m.label} · {m.address}</option>)}
        </select>
        <div className="grid gap-2">
          {sampleEmails().map(s => (
            <button key={s.label} disabled={busy} onClick={async () => { setBusy(true); const r = await ingestEmail(s.raw, mbId || undefined, true); setResults(x => [{ label: s.label, r }, ...x]); setBusy(false); }} className="pressable flex items-center gap-3 rounded-2xl bg-slate-50 px-4 py-3 text-left text-[13.5px] font-semibold">
              <Play size={15} className="text-indigo-600" /> {s.label}
            </button>
          ))}
        </div>
      </Card>
      <Card className="p-5">
        <div className="text-[13.5px] font-bold">Import your own file</div>
        <p className="mt-1 text-[12px] text-slate-500">.eml emails, statement or CAS PDFs (password-locked is fine), or .ics calendars. Everything is processed on this phone. On Android you can also share files to Navras from any app.</p>
        <Button full variant="secondary" className="mt-3" onClick={() => fileRef.current?.click()}><FileUp size={16} /> Choose files</Button>
        <input ref={fileRef} multiple type="file" accept=".eml,.pdf,.ics,.vcf,.xlsx,.csv,message/rfc822,application/pdf,text/calendar,text/csv" className="hidden" onChange={async e => {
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

function PasscodeCard() {
  const toast = useStore(s => s.toast);
  const [len, setLen] = useState(4);
  const [cur, setCur] = useState(''); const [n1, setN1] = useState(''); const [n2, setN2] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { passcodeLength().then(setLen); }, []);
  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 6);
  const save = async () => {
    if (!/^\d{4}$/.test(n1)) { toast('The new passcode must be 4 digits', 'warn'); return; }
    if (n1 !== n2) { toast('The two new passcodes don’t match', 'warn'); return; }
    setBusy(true);
    try { await changePasscode(cur, n1); setLen(4); setCur(''); setN1(''); setN2(''); toast('Passcode changed to 4 digits'); }
    catch { toast('Current passcode is wrong', 'err'); }
    setBusy(false);
  };
  return (
    <Card className="space-y-3 p-5">
      <p className="text-[12.5px] leading-relaxed text-slate-500">Your passcode is {len} digits.{len !== 4 ? ' You can switch to a 4-digit one here.' : ''} After 5 wrong tries the lock screen makes you wait, longer each time.</p>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Current"><input className="field text-center tracking-[.3em]" type="password" inputMode="numeric" value={cur} onChange={e => setCur(digits(e.target.value))} /></Field>
        <Field label="New (4)"><input className="field text-center tracking-[.3em]" type="password" inputMode="numeric" value={n1} onChange={e => setN1(digits(e.target.value).slice(0, 4))} /></Field>
        <Field label="Again"><input className="field text-center tracking-[.3em]" type="password" inputMode="numeric" value={n2} onChange={e => setN2(digits(e.target.value).slice(0, 4))} /></Field>
      </div>
      <Button full variant="secondary" disabled={busy || !cur || n1.length !== 4} onClick={save}>{busy ? <Loader2 size={16} className="spin" /> : <Lock size={16} />} Change passcode</Button>
    </Card>
  );
}

function BioCard() {
  const toast = useStore(s => s.toast);
  const [avail, setAvail] = useState<boolean | null>(null);
  const [on, setOn] = useState(false);
  const [asking, setAsking] = useState(false);
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { import('../lib/bio').then(async m => { setAvail(await m.bioAvailable()); setOn(await m.bioEnabled()); }); }, []);
  const enable = async () => {
    setBusy(true);
    try {
      const m = await import('../lib/bio');
      await m.enableBio(pass);
      setOn(true); setAsking(false); setPass('');
      toast('Fingerprint / Face ID unlock is on');
    } catch (e: any) {
      toast(e?.name === 'OperationError' || /decrypt/i.test(e?.message ?? '') ? 'Passcode is wrong' : e?.name === 'NotAllowedError' ? 'Cancelled' : e?.message ?? 'Couldn’t turn it on', 'err');
    }
    setBusy(false);
  };
  const disable = async () => { const m = await import('../lib/bio'); await m.disableBio(); setOn(false); toast('Fingerprint / Face ID unlock is off'); };
  return (
    <Card className="space-y-3 p-5">
      <div className="flex items-start gap-3">
        <div className="flex-1">
          <div className="text-[14.5px] font-bold">Unlock with fingerprint / Face ID</div>
          <div className="text-[12px] leading-snug text-slate-500">{avail === false ? 'This phone or browser can’t do it (needs Android with Chrome, or iPhone with iOS 18 or later).' : 'Uses your phone’s own lock. Your fingerprint or face never leaves the phone; the passcode still works too.'}</div>
        </div>
        <button disabled={!avail || busy} onClick={() => (on ? disable() : setAsking(true))} className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? 'bg-emerald-500' : 'bg-slate-300'} disabled:opacity-50`} aria-label="Toggle biometric unlock">
          <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
        </button>
      </div>
      {asking && !on && (
        <div className="flex gap-2">
          <input className="field text-center tracking-[.3em]" type="password" inputMode="numeric" placeholder="Passcode" value={pass} onChange={e => setPass(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          <Button disabled={busy || pass.length < 4} onClick={enable}>{busy ? <Loader2 size={16} className="spin" /> : 'Turn on'}</Button>
        </div>
      )}
    </Card>
  );
}

function TickerCard() {
  const t = useStore(s => s.data.settings.ticker);
  const update = useStore(s => s.update);
  const on = !!t?.on;
  const ids = t?.ids ?? TICKER_DEFAULT;
  const set = (next: { on: boolean; ids: string[] }) => update(d => { d.settings.ticker = next; }).then(() => useStore.getState().refreshTicker(true));
  return (
    <Card className="space-y-3 p-5">
      <label className="flex items-center justify-between gap-3">
        <span className="min-w-0"><span className="block text-[14.5px] font-bold">Show prices on Today</span><span className="block text-[12px] text-[#6E675D]">A small strip under the totals. Change vs previous close, refreshed every 30 minutes.</span></span>
        <input type="checkbox" className="h-5 w-5 shrink-0 accent-[#191714]" checked={on} onChange={e => set({ on: e.target.checked, ids })} />
      </label>
      {on && (
        <div>
          <div className="mb-1.5 text-[12px] font-semibold text-[#6E675D]">What to track ({ids.length})</div>
          <div className="flex flex-wrap gap-1.5">
            {TICKER_OPTIONS.map(o => {
              const sel = ids.includes(o.id);
              return <button key={o.id} onClick={() => set({ on, ids: sel ? ids.filter(x => x !== o.id) : [...ids, o.id] })}
                className={clsx('rounded-full border px-3 py-1.5 text-[12.5px] font-semibold', sel ? 'border-[#191714] bg-[#191714] text-white' : 'border-[#DED5C7] text-[#6E675D]')}>{o.label}</button>;
            })}
          </div>
          <div className="mt-2 text-[11px] text-[#9A9183]">Gold and silver are international spot prices converted to AED; shop rates add a small premium.</div>
        </div>
      )}
    </Card>
  );
}

function DevicesCard() {
  const sync = useStore(s => s.data.sync);
  const st = useStore.getState;
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState(() => pendingLink() ?? '');
  const [qr, setQr] = useState<string>();
  const [show, setShow] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  useEffect(() => { if (sync && show) QRCode.toDataURL(linkUrl(sync as any), { margin: 1, width: 360 }).then(setQr).catch(() => setQr(undefined)); }, [sync, show]);
  const run = async (f: () => Promise<unknown>) => { setBusy(true); try { await f(); } catch (e: any) { st().toast(e?.message ?? 'Failed', 'err'); } setBusy(false); };
  const join = () => run(async () => { const err = await st().joinSync(code); if (err) st().toast(err, 'err'); else { setCode(''); st().toast('Linked. This device now shows the same data as your others.'); } });
  const ago = (iso?: string) => { if (!iso) return 'never'; const m = Math.round((Date.now() - Date.parse(iso)) / 60e3); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };

  return (
    <Card className="space-y-3 p-5">
      <div className="flex items-start gap-3">
        <Smartphone size={20} className="mt-0.5 shrink-0" />
        <div className="min-w-0 text-[13px] text-[#6E675D]">Use Navras on your phone, iPad and laptop with the same data. Everything is encrypted on your device before it is sent; the link holds the key, so only devices you link can read it. Each device keeps its own passcode.</div>
      </div>
      {sync ? (
        <>
          <div className={clsx('rounded-2xl px-3 py-2.5 text-[13px]', sync.error ? 'bg-[#FBE3DA] text-[#B4441C]' : 'bg-[#E3EEDF] text-[#2F6B2A]')}>
            {sync.error ? sync.error : <>Linked · last synced {ago(sync.lastSync)}</>}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" disabled={busy} onClick={() => run(() => st().syncDevices(false))}>{busy ? <Loader2 size={16} className="spin" /> : <Cloud size={16} />} Sync now</Button>
            <Button variant="secondary" onClick={() => setShow(v => !v)}><Smartphone size={16} /> {show ? 'Hide link' : 'Add a device'}</Button>
          </div>
          {show && (
            <div className="space-y-2 rounded-2xl bg-[#191714]/[.04] p-3">
              <div className="text-[13px] font-bold">On the other device</div>
              <ol className="list-decimal space-y-0.5 pl-4 text-[12.5px] text-[#6E675D]">
                <li>Scan this code with its camera, or open the link there.</li>
                <li>Already has Navras installed? Open Navras → Settings → Your devices, and paste the code.</li>
                <li>Set a passcode for that device. Your data appears in a few seconds.</li>
              </ol>
              {qr && <img src={qr} alt="Link code" className="mx-auto h-44 w-44 rounded-xl bg-white p-1" />}
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" onClick={() => navigator.clipboard.writeText(linkCode(sync as any)).then(() => st().toast('Code copied — paste it on the other device'))}>Copy code</Button>
                {'share' in navigator ? <Button variant="secondary" onClick={() => navigator.share({ title: 'Link Navras', url: linkUrl(sync as any) }).catch(() => {})}>Share link</Button>
                  : <Button variant="secondary" onClick={() => navigator.clipboard.writeText(linkUrl(sync as any)).then(() => st().toast('Link copied'))}>Copy link</Button>}
              </div>
              <div className="text-[11.5px] text-[#B4441C]">Treat this like a house key: anyone with it can see your Navras. Save it in a password manager — it also restores everything if you lose all your devices.</div>
            </div>
          )}
          <div className="flex justify-between gap-3 pt-1 text-[12.5px] font-semibold">
            <button className="text-[#6E675D] underline" onClick={() => run(() => st().disableSync(false)).then(() => st().toast('This device is unlinked; your other devices keep syncing'))}>Unlink this device</button>
            <button className="text-[#B4441C] underline" onClick={() => (confirmOff ? run(() => st().disableSync(true)).then(() => { setConfirmOff(false); st().toast('Linking switched off and the encrypted copy erased'); }) : setConfirmOff(true))}>{confirmOff ? 'Tap again to switch off everywhere' : 'Switch off for all devices'}</button>
          </div>
        </>
      ) : (
        <>
          <Button full disabled={busy} onClick={() => run(async () => { await st().enableSync(); setShow(true); })}>{busy ? <Loader2 size={16} className="spin" /> : <Smartphone size={16} />} Link another device</Button>
          <div className="text-center text-[12px] text-[#9A9183]">or, if another device gave you a code</div>
          <div className="flex gap-2">
            <input className="field min-w-0 flex-1" placeholder="Paste the code or link" value={code} onChange={e => setCode(e.target.value)} />
            <Button disabled={busy || !code.trim()} onClick={join}>Link</Button>
          </div>
          <div className="text-[11.5px] text-[#9A9183]">Linking merges this device’s data with the other device’s — nothing is lost.</div>
        </>
      )}
    </Card>
  );
}

/** Share the sender choices this phone learned, so they can be built into Navras for everyone. */

/** Earlier copies of the vault kept on this phone (daily, and before any big drop): one tap back. */
function RestorePoints() {
  const [list, setList] = useState<RestorePoint[]>();
  const [ask, setAsk] = useState<string>();
  const lock = useStore(s => s.lock);
  const toast = useStore(s => s.toast);
  useEffect(() => { listRestorePoints().then(setList).catch(() => setList([])); }, []);
  if (!list?.length) return null;
  return (
    <div className="rounded-2xl bg-slate-50 p-3">
      <div className="mb-1.5 text-[12.5px] font-semibold text-slate-700">Earlier copies on this phone</div>
      {list.map(p => (
        <div key={p.at} className="flex items-center gap-2 border-t border-slate-200/70 py-2 first:border-0">
          <div className="min-w-0 flex-1 text-[12.5px] text-slate-600">
            <span className="font-semibold text-slate-800">{shortDate(p.at.slice(0, 10))} · {timeOf(p.at)}</span>
            {p.items ? ` · ${p.items} items` : ''}{p.reason === 'drop' ? ' · kept before a big change' : ''}
          </div>
          {ask === p.at
            ? <Button variant="secondary" onClick={async () => { try { await restoreFrom(p.at); toast('Earlier copy restored. Unlock with your passcode.'); lock(true); } catch (e: any) { toast(e.message, 'err'); } }}>Yes, go back</Button>
            : <Button variant="ghost" onClick={() => setAsk(p.at)}>Restore</Button>}
        </div>
      ))}
    </div>
  );
}
