import { useEffect, useState } from 'react';
import { MailboxWizard, openInBrowser } from '../components/SetupWizard';
import { gmailDisconnectUrl, gmailConnectUrl, gmailCalendarUrl, GMAIL_CONNECT_URL, useGoogleEnabled, googleDisconnect } from '../lib/connect';
import { ContinueWithGoogle, useGoogleConnection } from '../components/ContinueGoogle';
import { isIOS } from '../components/PlatformGuide';
import { inboxReady, inboxStatus } from '../lib/setup';
import clsx from 'clsx';
import { Plus, ChevronRight, ShieldCheck, Loader2, Info, Trash2, ArrowRight } from 'lucide-react';
import { useStore } from '../lib/store';
import { PROVIDERS, guessProvider } from '../lib/filters';
import { shortDate, relDay } from '../lib/format';
import { Screen, Card, Pill, SectionTitle, Button, CopyButton, ProviderBadge, Field, Segmented, SampleTag } from '../components/ui';
import type { Mailbox, Provider } from '../lib/types';

const STATUS: Record<Mailbox['status'], { label: string; tone: 'green' | 'amber' | 'indigo' | 'slate' }> = {
  live: { label: 'Live', tone: 'green' }, silent: { label: 'Quiet', tone: 'amber' }, pending: { label: 'Setting up', tone: 'indigo' }, revoked: { label: 'Disconnected', tone: 'slate' }
};

export function Mailboxes() {
  const mailboxes = useStore(s => s.data.mailboxes);
  const go = useStore(s => s.go);
  const total = mailboxes.reduce((s, m) => s + m.itemCount, 0);
  const byProvider = PROVIDERS.map(p => ({ p, n: mailboxes.filter(m => m.provider === p.provider).length })).filter(x => x.n);

  return (
    <Screen lead="Your linked" title="inboxes" subtitle="Every inbox feeds one private view.">
      <Card className="p-5">
        <div className="flex items-center gap-4">
          <div className="flex -space-x-2">
            {mailboxes.slice(0, 5).map(m => <div key={m.id} className="rounded-[13px] ring-2 ring-white"><ProviderBadge provider={m.provider} size={34} /></div>)}
            {mailboxes.length === 0 && <div className="grid h-[34px] w-[34px] place-items-center rounded-[12px] bg-slate-100 text-slate-400"><Plus size={16} /></div>}
          </div>
          <div className="flex-1">
            <div className="text-[17px] font-bold tracking-[-0.02em]">{mailboxes.length} inbox{mailboxes.length === 1 ? '' : 'es'} linked</div>
            <div className="text-[12.5px] text-slate-500">{total} items pulled in · {byProvider.map(x => `${x.n} ${x.p.name}`).join(' · ') || 'none yet'}</div>
          </div>
        </div>
        <div className="mt-4 flex gap-2 rounded-2xl bg-indigo-50/70 p-3 text-[12px] leading-relaxed text-indigo-900">
          <ShieldCheck size={16} className="mt-0.5 shrink-0 text-indigo-600" />
          Each inbox gets its own private Navras address and key. Everything is combined into one view on this phone, and each item notes which inbox it came from.
        </div>
      </Card>

      <div className="card overflow-hidden">
        {mailboxes.map((m, i) => (
          <div key={m.id} onClick={() => go({ name: 'mailbox', id: m.id })} className={clsx('pressable flex cursor-pointer items-center gap-3 px-4 py-3.5 active:bg-slate-50', i && 'border-t border-slate-100')}>
            <ProviderBadge provider={m.provider} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2"><span className="truncate text-[14.5px] font-semibold">{m.label}</span><Pill tone={inboxStatus(m) === 'live' && !m.itemCount ? 'amber' : STATUS[inboxStatus(m)].tone}>{inboxStatus(m) === 'live' && !m.itemCount ? 'Waiting for mail' : STATUS[inboxStatus(m)].label}</Pill>{m.sample && <SampleTag />}</div>
              <div className="truncate text-[12px] text-slate-500">{m.address} · {m.mode === 'manual' ? 'manual forwarding' : 'automatic'}</div>
            </div>
            <div className="text-right text-[11.5px] text-slate-400"><div className="num font-semibold text-slate-600">{m.itemCount}</div>{m.lastItemAt ? relDay(m.lastItemAt) : '—'}</div>
            <ChevronRight size={17} className="text-slate-300" />
          </div>
        ))}
        <button onClick={() => go({ name: 'addMailbox' })} className={clsx('pressable flex w-full items-center gap-3 px-4 py-3.5 text-left text-indigo-600', mailboxes.length && 'border-t border-slate-100')}>
          <div className="grid h-9 w-9 place-items-center rounded-[12px] bg-indigo-50"><Plus size={18} /></div>
          <span className="text-[14.5px] font-semibold">Add an inbox</span>
        </button>
      </div>
      <p className="px-2 text-center text-[11.5px] text-slate-400">Add as many as you like, in any mix: 4 Gmail, 2 Yahoo, Outlook, iCloud and so on.</p>
    </Screen>
  );
}

export function AddMailbox() {
  const addMailbox = useStore(s => s.addMailbox);
  const go = useStore(s => s.go);
  const toast = useStore(s => s.toast);
  const [address, setAddress] = useState('');
  const [label, setLabel] = useState('');
  const [provider, setProvider] = useState<Provider | null>(null);
  const [yahooPlus, setYahooPlus] = useState<'free' | 'plus'>('free');
  const [busy, setBusy] = useState(false);
  const p = provider ?? (address.includes('@') ? guessProvider(address) : null);

  const submit = async () => {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) { toast('Enter a valid email address', 'warn'); return; }
    setBusy(true);
    try {
      const mb = await addMailbox({ address: address.trim().toLowerCase(), label: label.trim(), provider: p ?? 'other', mode: p === 'yahoo' && yahooPlus === 'free' ? 'manual' : 'auto' });
      useStore.setState(s => ({ history: s.history, route: { name: 'mailbox', id: mb.id } }));
    } catch (e: any) {
      toast(e.message, 'err');
    } finally { setBusy(false); }
  };
  void go;

  return (
    <Screen lead="Add an" title="inbox" subtitle="Step 1 of 2: which email? Next, Navras walks you through the setup, screen by screen. No password needed.">
      <Card className="space-y-4 p-5">
        <Field label="Your email address" hint="Used only on this phone, to label where items come from.">
          <input className="field" type="email" inputMode="email" autoCapitalize="none" placeholder="you@gmail.com" value={address} onChange={e => { setAddress(e.target.value); setProvider(null); }} />
        </Field>
        <Field label="Label (optional)">
          <input className="field" placeholder="Personal, Work-personal, Old Yahoo…" value={label} onChange={e => setLabel(e.target.value)} />
        </Field>
      </Card>

      <SectionTitle>Provider</SectionTitle>
      <div className="grid grid-cols-3 gap-2.5">
        {PROVIDERS.map(g => (
          <button key={g.provider} onClick={() => setProvider(g.provider)} className={clsx('pressable card flex flex-col items-center gap-2 py-3.5', p === g.provider && 'ring-2 ring-indigo-500')}>
            <ProviderBadge provider={g.provider} size={34} />
            <span className="text-[12px] font-semibold">{g.name}</span>
            {g.autoForward !== 'yes' && <span className="text-[10px] font-semibold text-amber-600">{g.autoForward === 'plus-only' ? 'Auto with Plus only' : 'Not yet tested'}</span>}
          </button>
        ))}
      </div>

      {p === 'yahoo' && (
        <Card className="space-y-3 p-4">
          <div className="text-[13.5px] font-semibold">Which Yahoo plan do you have?</div>
          <Segmented value={yahooPlus} onChange={setYahooPlus} options={[{ value: 'free', label: 'Free Yahoo' }, { value: 'plus', label: 'Yahoo Mail Plus' }]} />
          <p className="text-[12px] leading-relaxed text-slate-500">
            {yahooPlus === 'free'
              ? 'Free Yahoo cannot forward automatically. Navras gives you one search to paste into Yahoo; it lists the mails worth sending. Select them and forward them all at once. Takes about a minute, and we remind you weekly.'
              : 'Yahoo Mail Plus can forward everything automatically. Navras’ firewall on this phone deletes any OTP or login email unread.'}
          </p>
        </Card>
      )}

      <Button full onClick={submit} disabled={busy || !address}>{busy ? <Loader2 size={18} className="spin" /> : <>Create my private Navras address <ArrowRight size={17} /></>}</Button>
    </Screen>
  );
}

export function MailboxDetail({ id }: { id: string }) {
  const mb = useStore(s => s.data.mailboxes.find(m => m.id === id));
  const senders = useStore(s => s.data.senders);
  const settings = useStore(s => s.data.settings);
  const relayUrl = settings.relayUrl;
  const removeMailbox = useStore(s => s.removeMailbox);
  const update = useStore(s => s.update);
  const back = useStore(s => s.back);
  const [confirm, setConfirm] = useState(false);
  // While waiting for the provider's confirmation mail, check for it every 30 s, for 10 minutes.
  const waiting = !!mb && !inboxReady(mb) && !!relayUrl;
  useEffect(() => {
    if (!waiting) return;
    const until = Date.now() + 10 * 60e3;
    const t = setInterval(() => { if (Date.now() > until) return clearInterval(t); if (!document.hidden) useStore.getState().syncAll(true).catch(() => {}); }, 30000);
    return () => clearInterval(t);
  }, [waiting]);
  if (!mb) return <Screen title="Inbox"><Card className="p-5">This inbox was removed.</Card></Screen>;
  const ignored = senders.filter(s => s.decision === 'ignore').map(s => s.sender);
  const manual = mb.mode === 'manual';

  const setupDone = inboxReady(mb);

  return (
    <Screen title={mb.label} subtitle={mb.address}>
      {setupDone ? (
      <div className="rise relative overflow-hidden rounded-[26px] p-5 text-white hero-gradient">
        <div className="grid-sheen absolute inset-0" />
        <div className="relative">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-white/75">Your private Navras address for this inbox</span>
            <Pill className="bg-white/20 text-white">{inboxStatus(mb) === 'live' && !mb.itemCount ? 'Waiting for mail' : STATUS[inboxStatus(mb)].label}</Pill>
          </div>
          <div className="mt-2 font-mono text-[17px] font-semibold break-all">{mb.alias}</div>
          <div className="mt-3 flex gap-2">
            <CopyButton text={mb.alias} label="Copy address" />
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 text-[11px]">
            <div className="rounded-xl p-2" style={{ background: 'rgba(255,255,255,.14)' }}><div className="text-white/70">Received</div><div className="num text-[15px] font-bold">{mb.itemCount}</div></div>
            <div className="rounded-xl p-2" style={{ background: 'rgba(255,255,255,.14)' }}><div className="text-white/70">Last item</div><div className="text-[13px] font-bold">{mb.lastItemAt ? shortDate(mb.lastItemAt) : '—'}</div></div>
            <div className="rounded-xl p-2" style={{ background: 'rgba(255,255,255,.14)' }}><div className="text-white/70">Mode</div><div className="text-[13px] font-bold">{manual ? 'Manual' : 'Auto'}</div></div>
          </div>
        </div>
      </div>

      ) : (
        <div className="px-1 text-[13px] leading-relaxed text-[#6E675D]">Follow the steps below once. Each one ticks itself off and the next one opens. No password is needed.</div>
      )}

      {!relayUrl && (
        <Card className="flex gap-3 p-4 text-[12.5px] leading-relaxed text-slate-600">
          <Info size={18} className="mt-0.5 shrink-0 text-amber-500" />
          <div>This address isn’t ready to receive mail yet. Please check again in a little while.</div>
        </Card>
      )}

      <MailboxWizard mb={mb} ignored={ignored} />
      {setupDone && <DeliveryCard mb={mb} />}
      {(mb.connected?.via === 'gmail-script' || mb.connected?.via === 'google') && <ConnectedCard mb={mb} />}
      {mb.provider === 'gmail' && GMAIL_CONNECT_URL && !mb.sample && <CalendarCard mb={mb} />}
      <div className="grid grid-cols-2 gap-2.5">
        <Button variant="secondary" onClick={() => update(d => { const m = d.mailboxes.find(x => x.id === id)!; m.mode = m.mode === 'auto' ? 'manual' : 'auto'; })}>Switch to {manual ? 'auto' : 'manual'}</Button>
        <Button variant="danger" onClick={async () => { if (!confirm) { setConfirm(true); return; } await removeMailbox(id); back(); }}><Trash2 size={16} /> {confirm ? 'Tap to confirm' : 'Disconnect'}</Button>
      </div>
      <p className="px-3 text-center text-[11.5px] text-slate-400">{mb.connected?.via === 'gmail-script' ? 'Tap Stop above first, so Gmail stops sending. ' : ''}Disconnecting deletes this address on the relay, so any further forwards bounce. Items already imported stay on this phone.</p>
    </Screen>
  );
}

/** Did mail reach Navras, and what happened to it? Answers "why didn't my mail show up". */
function DeliveryCard({ mb }: { mb: Mailbox }) {
  const r = mb.relay;
  const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
  // The relay counts every email, including the provider's one-time confirmation: leave that out.
  const real = r ? Math.max(0, r.received - (mb.verification ? 1 : 0)) : 0;
  const syncing = useStore(s => s.syncing);
  const prog = useStore(s => s.syncProgress);
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[14.5px] font-bold">Mail received</div>
        <button onClick={() => useStore.getState().syncAll()} disabled={syncing} className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold underline disabled:no-underline disabled:opacity-70">{syncing && <Loader2 size={13} className="spin" />}{syncing ? 'Checking…' : 'Check now'}</button>
      </div>
      {prog && prog.total > 0 && (
        <div className="mt-2">
          <div className="text-[12.5px] font-semibold">Reading your mail on this phone: {prog.done} of {prog.total}</div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#191714]/[.07]"><div className="h-full rounded-full bg-[#2F6B2A] transition-all" style={{ width: `${(prog.done / prog.total) * 100}%` }} /></div>
          <div className="mt-1 text-[11.5px] text-[#6E675D]">Keep Navras open until it finishes. If you close it, it carries on from here next time.</div>
        </div>
      )}
      {!r ? (
        <p className="mt-1 text-[12.5px] text-slate-500">Tap Check now to see what has reached Navras.</p>
      ) : real === 0 && mb.itemCount === 0 ? (
        <p className="mt-1 text-[12.5px] text-slate-500">No emails yet{mb.verification ? ' (apart from the confirmation)' : ''}.</p>
      ) : (
        <p className="mt-1 text-[12.5px] text-slate-500">{real} email{real === 1 ? '' : 's'} reached Navras · last {when(r.last)}{r.rejected ? ` · ${r.rejected} refused (${r.reason === 'too_large' ? 'too large' : 'storage full'})` : ''}</p>
      )}
      {(mb.recent?.length ?? 0) > 0 && (
        <div className="mt-3 border-t border-[#EAE2D7] pt-2">
          <div className="flex items-baseline justify-between gap-2 text-[12px] font-semibold text-[#6E675D]"><span>Recent mail on this phone</span>{mb.connected?.via === 'google' && <CheckedAgo />}</div>
          {mb.recent!.slice(0, 8).map((x, i) => (
            <div key={i} className="border-b border-[#EAE2D7] py-2 last:border-0">
              <div className="truncate text-[13px] font-semibold">{x.subject}</div>
              <div className="text-[11.5px] text-[#6E675D]">{when(x.at)} · {x.outcome}</div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

/** Google Calendar (read-only) through Navras Connect: meetings to Today and the calendar, birthdays to People. */
function CalendarCard({ mb }: { mb: Mailbox }) {
  const viaScript = mb.connected?.via === 'gmail-script';
  const viaGoogle = mb.connected?.via === 'google';
  const relay = useStore(st => st.data.settings.relayUrl);
  const googleOn = useGoogleEnabled(relay);
  const waiting = !mb.calendarAt && (viaGoogle ? !!mb.connected?.calendar : mb.calendarAsked && Date.now() - Date.parse(mb.calendarAsked) < 30 * 60e3);
  const on = !!mb.calendarAt;
  // With Google sign-in the calendar comes with the Gmail connection: nothing extra to tap before that.
  if (googleOn && !mb.connected) return null;
  return (
    <Card className="space-y-2.5 p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[14.5px] font-bold">Google Calendar</div>
          <div className="text-[12px] text-[#6E675D]">{on ? `On · last update ${relDay(mb.calendarAt!.slice(0, 10)).toLowerCase()}` : waiting ? 'On · waiting for the first events' : 'Meetings on Today, birthdays in People. Read-only.'}</div>
        </div>
        {on || waiting ? (viaGoogle ? null : <button type="button" className="shrink-0 text-[12.5px] font-semibold text-[#B4441C] underline" onClick={() => openInBrowser(gmailDisconnectUrl(), isIOS())}>Stop</button>)
          : googleOn ? <ContinueWithGoogle mb={mb} label="Add" />
          : <Button onClick={() => openInBrowser(viaScript ? gmailConnectUrl(mb.alias) : gmailCalendarUrl(mb.alias), isIOS())}>Add</Button>}
      </div>
      {(on || waiting) && (viaScript || viaGoogle) && <p className="text-[11.5px] text-[#6E675D]">{viaGoogle ? 'Comes with your Google connection. Disconnecting Google stops both.' : 'Stop ends both Gmail and Calendar for this account.'}</p>}
    </Card>
  );
}

/** Connected through Google (or the older one-tap script): who, and a way to stop. */
function ConnectedCard({ mb }: { mb: Mailbox }) {
  const relay = useStore(st => st.data.settings.relayUrl);
  const update = useStore(st => st.update);
  const toast = useStore(st => st.toast);
  const [confirm, setConfirm] = useState(false);
  useGoogleConnection(mb, false);
  const google = mb.connected?.via === 'google';
  const stop = async () => {
    if (!google) { openInBrowser(gmailDisconnectUrl(), isIOS()); return; }
    if (!confirm) { setConfirm(true); return; }
    await googleDisconnect(relay!, mb).catch(() => {});
    await update(d => { const m = d.mailboxes.find(x => x.id === mb.id); if (m) { m.connected = undefined; m.calendarAt = undefined; m.setup = (m.setup ?? []).filter(k => k !== 'connect'); } });
    toast('Google disconnected. Navras no longer has access.');
  };
  return (
    <Card className="flex items-center justify-between gap-3 p-4 text-[12.5px] leading-relaxed text-[#6E675D]">
      <div>{google
        ? mb.connected?.error ? <><b className="text-[#B4441C]">Google access stopped.</b> Connect again to keep bills coming in.</>
          : <><b className="text-[#191714]">Connected with Google{mb.connected?.account ? ` as ${mb.connected.account}` : ''}.</b> New bills and statements arrive within minutes.</>
        : <><b className="text-[#191714]">Connected with one tap.</b> Gmail sends bills and receipts here every 5 minutes.</>}</div>
      {google && mb.connected?.error ? <ContinueWithGoogle mb={mb} label="Reconnect" />
        : <button type="button" className="shrink-0 font-semibold text-[#B4441C] underline" onClick={stop}>{confirm ? 'Tap to disconnect' : 'Disconnect'}</button>}
    </Card>
  );
}

/** "Checked just now" — Gmail is looked at every minute while Navras is open. */
function CheckedAgo() {
  const at = useStore(s => s.mailChecked);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 20000); return () => clearInterval(t); }, []);
  if (!at) return null;
  const min = Math.floor((Date.now() - at) / 60000);
  return <span className="font-normal">Checked {min < 1 ? 'just now' : `${min} min ago`} · every minute while open</span>;
}
