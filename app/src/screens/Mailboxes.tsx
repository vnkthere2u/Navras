import { useEffect, useState } from 'react';
import { MailboxWizard } from '../components/SetupWizard';
import { inboxReady, inboxStatus } from '../lib/setup';
import clsx from 'clsx';
import { Plus, ChevronRight, ShieldCheck, Loader2, Info, Trash2, ArrowRight } from 'lucide-react';
import { useStore } from '../lib/store';
import { PROVIDERS, guessProvider, gmailFilterXml } from '../lib/filters';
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
  const go = useStore(s => s.go);
  const [confirm, setConfirm] = useState(false);
  // While waiting for the provider's confirmation mail, check for it every 15 s.
  const waiting = !!mb && !inboxReady(mb) && !mb.verification && !!relayUrl;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => { if (!document.hidden) useStore.getState().syncAll(true).catch(() => {}); }, 15000);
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
        <div className="px-1 text-[13px] leading-relaxed text-[#6E675D]">Follow the steps below once. Each one ticks itself off and the next one opens. No password is needed and Navras never reads your inbox.</div>
      )}

      {!relayUrl && (
        <Card className="flex gap-3 p-4 text-[12.5px] leading-relaxed text-slate-600">
          <Info size={18} className="mt-0.5 shrink-0 text-amber-500" />
          <div>No relay server is connected yet, so this address can’t receive mail. Deploy the Navras relay and add its URL in <button className="font-semibold text-indigo-600" onClick={() => go({ name: 'settings' })}>Settings</button>.</div>
        </Card>
      )}

      <MailboxWizard mb={mb} ignored={ignored} />
      {setupDone && <DeliveryCard mb={mb} />}
      <div className="grid grid-cols-2 gap-2.5">
        <Button variant="secondary" onClick={() => update(d => { const m = d.mailboxes.find(x => x.id === id)!; m.mode = m.mode === 'auto' ? 'manual' : 'auto'; })}>Switch to {manual ? 'auto' : 'manual'}</Button>
        <Button variant="danger" onClick={async () => { if (!confirm) { setConfirm(true); return; } await removeMailbox(id); back(); }}><Trash2 size={16} /> {confirm ? 'Tap to confirm' : 'Disconnect'}</Button>
      </div>
      <p className="px-3 text-center text-[11.5px] text-slate-400">Disconnecting deletes this address on the relay, so any further forwards bounce. Items already imported stay on this phone.</p>
    </Screen>
  );
}

/** Did mail reach Navras, and what happened to it? Answers "why didn't my mail show up". */
function DeliveryCard({ mb }: { mb: Mailbox }) {
  const senders = useStore(s => s.data.senders);
  const r = mb.relay;
  const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
  // The relay counts every email, including the provider's one-time confirmation: leave that out.
  const real = r ? Math.max(0, r.received - (mb.verification ? 1 : 0)) : 0;
  const gmail = mb.provider === 'gmail';
  const file = `navras-filter-${mb.label.toLowerCase().replace(/\W+/g, '-') || 'gmail'}.xml`;
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[14.5px] font-bold">Mail received</div>
        <button onClick={() => useStore.getState().syncAll()} className="text-[12.5px] font-semibold underline">Check now</button>
      </div>
      {!r ? (
        <p className="mt-1 text-[12.5px] text-slate-500">Tap Check now to see what has reached Navras.</p>
      ) : real === 0 && mb.itemCount === 0 ? (
        <div className="mt-2 rounded-2xl bg-[#F3D9A4]/60 p-3 text-[12.5px] leading-relaxed text-[#5A3A00]">
          <b>{mb.verification ? (gmail ? 'Only Gmail’s confirmation email has reached Navras' : 'Only the confirmation email has reached Navras') : 'No email has reached Navras from this inbox yet'}</b>, so {gmail ? 'Gmail' : 'your mail service'} isn’t forwarding bills yet. Check, in this order:
          <ol className="mt-1.5 list-decimal space-y-1 pl-4">
            {gmail && <li>Gmail (desktop view) → Settings → <b>Forwarding and POP/IMAP</b>: your Navras address must be listed <b>without</b> “unverified”.</li>}
            {gmail && <li><b>Filters and Blocked Addresses</b>: there must be a Navras filter whose action says <b>Forward to {mb.alias}</b>. If it’s missing, or it doesn’t mention forwarding (it was created before the address was verified), delete it and import the file again.</li>}
            <li>Send the test from a <b>different</b> email account. An email you send to yourself may not be forwarded.</li>
            <li>Use bill-like words in the subject, e.g. <b>“Electricity bill due 10 Jan”</b>. Only emails that arrive after the filter exists are forwarded.</li>
          </ol>
          {gmail && <button onClick={() => { const url = URL.createObjectURL(new Blob([gmailFilterXml(mb.alias, senders.filter(x => x.decision === 'ignore').map(x => x.sender))], { type: 'application/xml' })); const a = document.createElement('a'); a.href = url; a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000); }} className="mt-2 text-[12.5px] font-semibold underline">Download the filter file again</button>}
        </div>
      ) : (
        <p className="mt-1 text-[12.5px] text-slate-500">{real} email{real === 1 ? '' : 's'} reached Navras · last {when(r.last)}{r.rejected ? ` · ${r.rejected} refused (${r.reason === 'too_large' ? 'too large' : 'storage full'})` : ''}</p>
      )}
      {(mb.recent?.length ?? 0) > 0 && (
        <div className="mt-3 border-t border-[#EAE2D7] pt-2">
          <div className="text-[12px] font-semibold text-[#6E675D]">Recent mail on this phone</div>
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
