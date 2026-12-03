import { useEffect, useState } from 'react';
import { PlatformGuide, Steps } from '../components/PlatformGuide';
import { gmailClientId, preloadGoogle, requestGmailAccess, revokeGmailAccess, addForwardingAddress, forwardingStatus, ensureForwardFilter, relayConfirm } from '../lib/gmail';
import clsx from 'clsx';
import { Plus, ChevronRight, Download, ExternalLink, ShieldCheck, CheckCircle2, AlertTriangle, Hand, Loader2, Info, Trash2, KeyRound, ArrowRight } from 'lucide-react';
import { useStore } from '../lib/store';
import { PROVIDERS, providerGuide, guessProvider, gmailFilterXml, gmailQuery, RULE_KEYWORDS, RULE_EXCEPTIONS, yahooSearch } from '../lib/filters';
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
              <div className="flex items-center gap-2"><span className="truncate text-[14.5px] font-semibold">{m.label}</span><Pill tone={STATUS[m.status].tone}>{STATUS[m.status].label}</Pill>{m.sample && <SampleTag />}</div>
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
    <Screen lead="Add an" title="inbox" subtitle="No password needed. You stay in control.">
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

function downloadText(name: string, text: string, type = 'application/xml') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function MailboxDetail({ id }: { id: string }) {
  const mb = useStore(s => s.data.mailboxes.find(m => m.id === id));
  const senders = useStore(s => s.data.senders);
  const relayUrl = useStore(s => s.data.settings.relayUrl);
  const removeMailbox = useStore(s => s.removeMailbox);
  const update = useStore(s => s.update);
  const back = useStore(s => s.back);
  const go = useStore(s => s.go);
  const [confirm, setConfirm] = useState(false);
  // While waiting for the provider's confirmation mail, check for it every 15 s.
  const waiting = !!mb && mb.status === 'pending' && !mb.verification && !!relayUrl;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => { if (!document.hidden) useStore.getState().syncAll(true).catch(() => {}); }, 15000);
    return () => clearInterval(t);
  }, [waiting]);
  if (!mb) return <Screen title="Inbox"><Card className="p-5">This inbox was removed.</Card></Screen>;
  const g = providerGuide(mb.provider);
  const ignored = senders.filter(s => s.decision === 'ignore').map(s => s.sender);
  const manual = mb.mode === 'manual';

  // Shown for every provider (not folded away): the confirmation the provider sent to Navras.
  const verifyBlock = mb.connected ? null : (
    <>
      {mb.status === 'pending' && relayUrl && !mb.verification && (
        <Card className="p-4">
          <div className="flex items-center gap-3">
            <div className="flex-1 text-[12.5px] leading-relaxed text-slate-600">After you add the address in {g.name}, tap <b>Check now</b>. The confirmation appears here.</div>
            <Button onClick={() => useStore.getState().syncAll()}>Check now</Button>
          </div>
          {mb.provider === 'gmail' && <p className="mt-2 text-[12px] leading-relaxed text-slate-500">Got a <b>blank screen</b> after tapping Proceed/Confirm on iPhone? It usually worked anyway: close that blank tab and tap <b>Check now</b>.</p>}
        </Card>
      )}
      {mb.verification && (
        <Card className="p-5">
          <div className="flex items-center gap-2 text-[14px] font-bold text-emerald-700"><CheckCircle2 size={18} /> Confirmation received</div>
          {mb.verification.link && (
            <>
              <p className="mt-1 text-[12.5px] text-slate-500">{g.name} sent a confirmation to your Navras address. Navras can confirm it for you:</p>
              <Button full className="mt-3" onClick={async () => {
                const ok = relayUrl ? await relayConfirm(relayUrl, mb.verification!.link!) : false;
                useStore.getState().toast(ok ? 'Confirmed. Refresh Gmail’s Forwarding page — the address should now be verified.' : 'Couldn’t confirm automatically — opening Google’s page; tap Confirm there.', ok ? 'ok' : 'warn');
                if (!ok) window.open(mb.verification!.link, '_blank');
              }}><CheckCircle2 size={16} /> Confirm it for me</Button>
            </>
          )}
          {mb.verification.code && <><p className="mt-3 text-[12.5px] text-slate-500">Or type this code into {g.name}’s “Verify” box:</p><div className="mt-2 flex items-center justify-between rounded-2xl bg-slate-50 p-3"><span className="num font-mono text-[22px] font-bold tracking-widest">{mb.verification.code}</span><CopyButton text={mb.verification.code} /></div></>}
        </Card>
      )}
    </>
  );

  const manualBlock = (
    <>

      <SectionTitle>{manual ? 'How to send mail from this inbox' : `Set up forwarding in ${g.name}`}</SectionTitle>
      <Card className="p-5">
        <ol className="space-y-4">
          {g.steps.filter((_, i) => mb.provider !== 'yahoo' || (manual ? i > 0 : i === 0)).map((s, i) => (
            <li key={i} className="flex gap-3">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-indigo-600 text-[12px] font-bold text-white">{i + 1}</span>
              <span className="text-[13.5px] leading-relaxed text-slate-700">{s}</span>
            </li>
          ))}
        </ol>
        {g.note && <div className="mt-4 flex gap-2 rounded-2xl bg-amber-50 p-3 text-[12px] leading-relaxed text-amber-900"><AlertTriangle size={15} className="mt-0.5 shrink-0" />{g.note}</div>}
        {mb.provider === 'gmail' && <div className="mt-3"><PlatformGuide title="On a phone"
          android={<Steps items={[<>Open gmail.com in <b>Chrome → ⋮ → Desktop site</b> (the Gmail app has no forwarding settings).</>, <>After “Add a forwarding address”, Gmail may ask you to sign in again, then shows <b>Proceed</b>.</>, <>The confirmation then appears here automatically.</>]} />}
          ios={<Steps items={[<>Open gmail.com in <b>Safari → aA → Request Desktop Website</b> (Chrome on iPhone: ⋯ → Request Desktop Site).</>, <>Turn pop-ups on: Settings → Apps → Safari → <b>Block Pop-ups off</b> (Chrome: ⋯ → Settings → Content Settings).</>, <>A <b>blank screen</b> after Proceed usually means it worked: close it and wait here for “Confirmation received”.</>, <>Still stuck? Do just this step on any computer or Android phone.</>]} />}
        /></div>}
        <div className="mt-5 space-y-2.5">
          {g.settingsUrl && <Button full variant="secondary" onClick={() => window.open(g.settingsUrl, '_blank')}><ExternalLink size={16} /> Open {g.name} settings</Button>}
          {mb.provider === 'gmail' && <Button full onClick={() => downloadText(`navras-filter-${mb.label.toLowerCase().replace(/\W+/g, '-')}.xml`, gmailFilterXml(mb.alias, ignored))}><Download size={16} /> Download Gmail filter file</Button>}
        </div>
      </Card>

      {mb.provider === 'yahoo' && manual && (
        <Card className="p-5">
          <div className="flex items-center gap-2 text-[14px] font-bold"><Hand size={17} className="text-violet-600" /> Weekly Yahoo sweep</div>
          <p className="mt-1 text-[12.5px] text-slate-500">Paste this into the Yahoo Mail search bar. It lists only bills, statements, receipts and tickets.</p>
          <div className="mt-3 rounded-2xl bg-slate-50 p-3 font-mono text-[11.5px] leading-relaxed break-words text-slate-700">{yahooSearch()}</div>
          <div className="mt-3 flex gap-2"><CopyButton text={yahooSearch()} label="Copy Yahoo search" /><CopyButton text={mb.alias} label="Copy Navras address" /></div>
          <p className="mt-3 text-[11.5px] text-slate-400">Navras detects “Fwd:” mails, finds the original sender inside them, and deletes OTP and login emails unread.</p>
        </Card>
      )}

      {!manual && mb.provider !== 'gmail' && (
        <Card className="space-y-3 p-5">
          <div className="text-[13.5px] font-bold">Rule keywords</div>
          <div className="rounded-2xl bg-slate-50 p-3 text-[12px] leading-relaxed text-slate-700">{RULE_KEYWORDS.join(', ')}</div>
          <CopyButton text={RULE_KEYWORDS.join(', ')} label="Copy keywords" />
          <div className="pt-1 text-[13.5px] font-bold">Exceptions (never forward)</div>
          <div className="rounded-2xl bg-red-50/60 p-3 text-[12px] leading-relaxed text-red-900">{RULE_EXCEPTIONS.join(', ')}</div>
          <CopyButton text={RULE_EXCEPTIONS.join(', ')} label="Copy exceptions" />
        </Card>
      )}

      {mb.provider === 'gmail' && (
        <Card className="p-5">
          <div className="flex items-center gap-2 text-[13.5px] font-bold"><KeyRound size={16} className="text-indigo-600" /> What the filter forwards</div>
          <p className="mt-1 text-[12px] text-slate-500">Mail from any sender whose content looks like a bill, statement, receipt, booking or renewal. OTP, login and password-reset emails are excluded, and the phone checks again for anything that slips through.</p>
          <div className="mt-3 rounded-2xl bg-slate-50 p-3 font-mono text-[10.5px] leading-relaxed break-words text-slate-600">{gmailQuery(ignored)}</div>
          <div className="mt-2"><CopyButton text={gmailQuery(ignored)} label="Copy filter query" /></div>
        </Card>
      )}

    </>
  );

  return (
    <Screen title={mb.label} subtitle={mb.address}>
      {/* Alias card */}
      <div className="rise relative overflow-hidden rounded-[26px] p-5 text-white hero-gradient">
        <div className="grid-sheen absolute inset-0" />
        <div className="relative">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-white/75">Your private Navras address for this inbox</span>
            <Pill className="bg-white/20 text-white">{STATUS[mb.status].label}</Pill>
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

      {!relayUrl && (
        <Card className="flex gap-3 p-4 text-[12.5px] leading-relaxed text-slate-600">
          <Info size={18} className="mt-0.5 shrink-0 text-amber-500" />
          <div>No relay server is connected yet, so this address can’t receive mail. Deploy the Navras relay and add its URL in <button className="font-semibold text-indigo-600" onClick={() => go({ name: 'settings' })}>Settings</button>.</div>
        </Card>
      )}

      {mb.provider === 'gmail' && relayUrl && <GmailConnect id={mb.id} />}
      {verifyBlock}
      <DeliveryCard mb={mb} />
      {mb.provider === 'gmail' ? (
        <details className="rounded-[22px] bg-[#191714]/[.03] px-4 py-3">
          <summary className="cursor-pointer text-[13.5px] font-bold text-[#6E675D]">Set it up by hand instead (needs a computer)</summary>
          <div className="mt-3 space-y-4">{manualBlock}</div>
        </details>
      ) : manualBlock}
      <div className="grid grid-cols-2 gap-2.5">
        <Button variant="secondary" onClick={() => update(d => { const m = d.mailboxes.find(x => x.id === id)!; m.mode = m.mode === 'auto' ? 'manual' : 'auto'; })}>Switch to {manual ? 'auto' : 'manual'}</Button>
        <Button variant="danger" onClick={async () => { if (!confirm) { setConfirm(true); return; } await removeMailbox(id); back(); }}><Trash2 size={16} /> {confirm ? 'Tap to confirm' : 'Disconnect'}</Button>
      </div>
      <p className="px-3 text-center text-[11.5px] text-slate-400">Disconnecting deletes this address on the relay, so any further forwards bounce. Items already imported stay on this phone.</p>
    </Screen>
  );
}

type GStep = 'idle' | 'signin' | 'adding' | 'waiting' | 'confirming' | 'filter' | 'done' | 'error';
const GSTEPS: [GStep, string][] = [['signin', 'Sign in with Google'], ['adding', 'Add your Navras address to Gmail'], ['waiting', 'Receive Gmail’s confirmation'], ['confirming', 'Confirm it'], ['filter', 'Create the forwarding filter']];

/** One-tap Gmail setup: sign in, allow "manage Gmail settings", and Navras does the rest. */
function GmailConnect({ id }: { id: string }) {
  const mb = useStore(s => s.data.mailboxes.find(m => m.id === id))!;
  const settings = useStore(s => s.data.settings);
  const senders = useStore(s => s.data.senders);
  const update = useStore(s => s.update);
  const clientId = gmailClientId(settings.googleClientId);
  const [step, setStep] = useState<GStep>(mb.connected?.filter ? 'done' : 'idle');
  const [msg, setMsg] = useState('');
  const [manualLink, setManualLink] = useState<string | undefined>();
  useEffect(() => { if (clientId) preloadGoogle().catch(() => {}); }, [clientId]);

  if (!clientId) {
    return (
      <Card className="p-5">
        <div className="text-[14.5px] font-bold">One-tap Gmail setup isn’t switched on yet</div>
        <p className="mt-1 text-[12.5px] leading-relaxed text-slate-500">It needs a Google sign-in key for navras.org (a one-time job for whoever runs this Navras). Until then, use the steps below.</p>
      </Card>
    );
  }

  const run = async () => {
    setMsg(''); setManualLink(undefined);
    let token = '';
    try {
      setStep('signin');
      token = await requestGmailAccess(clientId, mb.address);
      setStep('adding');
      let st = await addForwardingAddress(token, mb.alias);
      if (st !== 'accepted') {
        // Gmail emails a confirmation to the Navras address; the phone collects it from the relay.
        setStep('waiting');
        const t0 = Date.now();
        let link: string | undefined;
        while (Date.now() - t0 < 180e3) {
          await useStore.getState().syncAll(true).catch(() => {});
          link = useStore.getState().data.mailboxes.find(m => m.id === id)?.verification?.link;
          if (link) break;
          st = await forwardingStatus(token, mb.alias);
          if (st === 'accepted') break;
          await new Promise(r => setTimeout(r, 4000));
        }
        if (st !== 'accepted') {
          if (!link) throw new Error('Gmail’s confirmation email hasn’t arrived yet. Wait a minute and tap Connect again.');
          setStep('confirming');
          await relayConfirm(settings.relayUrl!, link);
          for (let i = 0; i < 8 && st !== 'accepted'; i++) { await new Promise(r => setTimeout(r, 2500)); st = await forwardingStatus(token, mb.alias); }
          if (st !== 'accepted') {
            // Fall back to one tap on Google's own page, then keep checking.
            setManualLink(link);
            for (let i = 0; i < 60 && st !== 'accepted'; i++) { await new Promise(r => setTimeout(r, 3000)); st = await forwardingStatus(token, mb.alias); }
            if (st !== 'accepted') throw new Error('Gmail is still waiting for the confirmation. Tap the button to confirm, then tap Connect again.');
          }
        }
      }
      setStep('filter');
      await ensureForwardFilter(token, mb.alias, gmailQuery(senders.filter(s => s.decision === 'ignore').map(s => s.sender)));
      await update(d => { const m = d.mailboxes.find(x => x.id === id); if (m) { m.connected = { via: 'gmail-api', forwarding: 'accepted', filter: true, at: new Date().toISOString() }; if (m.status === 'pending') m.status = 'live'; } });
      setStep('done');
      setManualLink(undefined);
    } catch (e: any) {
      setMsg(e?.message ?? String(e));
      setStep('error');
    } finally {
      if (token) revokeGmailAccess(token);
    }
  };

  const idx = GSTEPS.findIndex(([k]) => k === step);
  return (
    <Card className="p-5">
      {step === 'done' ? (
        <>
          <div className="flex items-center gap-2 text-[15px] font-bold text-[#2F6B2A]"><CheckCircle2 size={19} /> Gmail is connected</div>
          <p className="mt-1 text-[12.5px] leading-relaxed text-slate-500">Bills, statements, receipts and bookings now forward here automatically. OTP and login emails are excluded. Navras’ access to your Gmail settings has already been given up.</p>
          <button onClick={run} className="mt-3 text-[12.5px] font-semibold underline">Run setup again</button>
        </>
      ) : (
        <>
          <div className="text-[15px] font-bold">Connect Gmail in one tap</div>
          <p className="mt-1 text-[12.5px] leading-relaxed text-slate-500">Google will ask you to allow Navras to <b>manage your Gmail settings</b>. That lets it add the forwarding address and filter for you. It cannot read your emails, and the access is given up as soon as setup finishes.</p>
          {step !== 'idle' && (
            <ol className="mt-4 space-y-2">
              {GSTEPS.map(([k, label], i) => (
                <li key={k} className="flex items-center gap-2.5 text-[13px]">
                  {step === 'error' && i === Math.max(0, idx) ? <AlertTriangle size={16} className="text-[#B4441C]" /> : i < idx ? <CheckCircle2 size={16} className="text-[#2F6B2A]" /> : i === idx ? <Loader2 size={16} className="spin" /> : <span className="h-4 w-4 rounded-full border border-slate-300" />}
                  <span className={i <= idx ? 'font-semibold' : 'text-slate-400'}>{label}</span>
                </li>
              ))}
            </ol>
          )}
          {manualLink && <Button full variant="secondary" className="mt-3" onClick={() => window.open(manualLink, '_blank')}><ExternalLink size={16} /> Tap “Confirm” on Google’s page</Button>}
          {msg && <div className="mt-3 rounded-xl bg-[#F6D3C8]/60 p-3 text-[12.5px] text-[#7A2E12]">{msg}</div>}
          <Button full className="mt-4" disabled={!['idle', 'error'].includes(step)} onClick={run}>
            {['idle', 'error'].includes(step) ? <><GoogleG /> {step === 'error' ? 'Try again' : 'Connect Gmail'}</> : <><Loader2 size={16} className="spin" /> Setting up…</>}
          </Button>
        </>
      )}
    </Card>
  );
}

const GoogleG = () => (
  <svg width="17" height="17" viewBox="0 0 48 48" aria-hidden><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
);

/** Did mail reach Navras, and what happened to it? Answers "why didn't my mail show up". */
function DeliveryCard({ mb }: { mb: Mailbox }) {
  const r = mb.relay;
  const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[14.5px] font-bold">Mail received</div>
        <button onClick={() => useStore.getState().syncAll()} className="text-[12.5px] font-semibold underline">Check now</button>
      </div>
      {!r ? (
        <p className="mt-1 text-[12.5px] text-slate-500">Tap Check now to see what has reached Navras.</p>
      ) : r.received === 0 ? (
        <div className="mt-2 rounded-2xl bg-[#F3D9A4]/60 p-3 text-[12.5px] leading-relaxed text-[#5A3A00]">
          <b>No email has reached Navras from this inbox yet</b>, so {mb.provider === 'gmail' ? 'Gmail' : 'your mail service'} isn’t forwarding. Check:
          <ol className="mt-1 list-decimal space-y-0.5 pl-4">
            {mb.provider === 'gmail' && <li>Gmail (desktop site) → Settings → <b>Filters and Blocked Addresses</b> has a filter that says <b>Forward to {mb.alias}</b>. If not, import the Navras filter file (steps below).</li>}
            <li>Forwarding only applies to emails that arrive <b>after</b> the filter was made — send a new test.</li>
            <li>The test email should look like a bill or booking (words like bill, invoice, statement, booking, itinerary, PNR).</li>
          </ol>
        </div>
      ) : (
        <p className="mt-1 text-[12.5px] text-slate-500">{r.received} email{r.received === 1 ? '' : 's'} reached Navras · last {when(r.last)}{r.rejected ? ` · ${r.rejected} refused (${r.reason === 'too_large' ? 'too large' : 'storage full'})` : ''}</p>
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
