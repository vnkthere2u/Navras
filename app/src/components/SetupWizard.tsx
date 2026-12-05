// Step-by-step inbox setup. One step is open at a time; a step ticks itself off when Navras can
// see it happened (confirmation mail arrived, first email received) or when the user taps Done,
// and the next step opens on the same page.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { Check, CheckCircle2, ChevronDown, Copy, Download, ExternalLink, Loader2, PartyPopper, RotateCcw } from 'lucide-react';
import { useStore } from '../lib/store';
import { relayConfirm } from '../lib/gmail';
import { providerGuide, gmailFilterXml, gmailQuery, RULE_KEYWORDS, RULE_EXCEPTIONS, yahooSearch } from '../lib/filters';
import { Button, Card, CopyButton, Segmented } from './ui';
import { isIOS } from './PlatformGuide';
import { isStandalone } from '../lib/sharelink';
import { MockThumb, N, mocks, type Mock } from './SetupMocks';
import type { Mailbox } from '../lib/types';

type Platform = 'android' | 'ios';
const PKEY = 'navras.platform';

export interface WStep { key: string; title: string; done: boolean; body: ReactNode; mocks?: Mock[]; actions?: ReactNode; manual?: boolean; doneLabel?: string; blocked?: string; waiting?: boolean /* user moved on; finishes by itself */ }

/** Numbered instruction line; the number matches the orange marking on the sample picture. */
export const Li = ({ n, children }: { n?: number | string; children: ReactNode }) => (
  <li className="flex gap-2">{n !== undefined ? <N n={n} className="mt-[1px] shrink-0" /> : <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#191714]/40" />}<span className="min-w-0">{children}</span></li>
);

const Note = ({ children }: { children: ReactNode }) => <div className="mt-2.5 rounded-xl bg-[#F3D9A4]/45 px-3 py-2 text-[12px] leading-relaxed text-[#5A3A00]">{children}</div>;

export function useMailboxSetup(mb: Mailbox) {
  const update = useStore(s => s.update);
  const set = (k: string, on: boolean) => update(d => {
    const m = d.mailboxes.find(x => x.id === mb.id); if (!m) return;
    const cur = new Set(m.setup ?? []); if (on) cur.add(k); else cur.delete(k);
    m.setup = [...cur];
  });
  return { has: (k: string) => !!mb.setup?.includes(k), done: (k: string) => set(k, true), undo: (k: string) => set(k, false) };
}

function Wizard({ steps, onUndo, platform, setPlatform, showPlatform }: { steps: WStep[]; onUndo: (k: string) => void; platform: Platform; setPlatform: (p: Platform) => void; showPlatform: boolean }) {
  const first = steps.findIndex(s => !s.done && !s.waiting);
  const [peek, setPeek] = useState<string | null>(null);
  const activeKey = first >= 0 ? steps[first].key : null;
  const refs = useRef<Record<string, HTMLDivElement | null>>({});
  const prev = useRef(activeKey);
  useEffect(() => {
    // A step finished: open the next one and bring it into view.
    if (prev.current !== activeKey) {
      prev.current = activeKey; setPeek(null);
      if (activeKey) setTimeout(() => refs.current[activeKey]?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
    }
  }, [activeKey]);
  const doneCount = steps.filter(s => s.done).length;

  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="text-[15px] font-bold tracking-[-0.01em]">{first < 0 ? (steps.every(x => x.done) ? 'All steps done' : 'Almost done: verifying…') : `Step ${first + 1} of ${steps.length}`}</div>
        <div className="text-[12px] font-semibold text-[#6E675D]">{doneCount}/{steps.length} done</div>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#191714]/[.07]"><div className="h-full rounded-full bg-[#2F6B2A] transition-all duration-500" style={{ width: `${(doneCount / steps.length) * 100}%` }} /></div>
      {showPlatform && (
        <div className="mt-3">
          <div className="mb-1.5 text-[12px] font-semibold text-[#6E675D]">Which phone are you using?</div>
          <Segmented value={platform} onChange={setPlatform} options={[{ value: 'android', label: 'Android' }, { value: 'ios', label: 'iPhone' }]} />
        </div>
      )}
      <ol className="mt-3">
        {steps.map((s, i) => {
          const open = s.key === activeKey ? peek === null || peek === s.key : peek === s.key;
          return (
            <li key={s.key} ref={el => { refs.current[s.key] = el as unknown as HTMLDivElement; }} className={clsx('scroll-mt-20 border-t border-[#EAE2D7] first:border-0')} data-step={s.key} data-done={s.done ? '1' : '0'}>
              <button type="button" onClick={() => setPeek(open ? (s.key === activeKey ? 'none' : null) : s.key)} className="flex w-full items-center gap-3 py-3 text-left">
                <span className={clsx('grid h-7 w-7 shrink-0 place-items-center rounded-full text-[12.5px] font-bold transition-colors', s.done ? 'bg-[#2F6B2A] text-white' : s.waiting ? 'bg-[#F3D9A4] text-[#5A3A00]' : s.key === activeKey ? 'bg-[#191714] text-white' : 'bg-[#191714]/[.07] text-[#6E675D]')}>{s.done ? <Check size={15} strokeWidth={3} /> : s.waiting ? <Loader2 size={15} className="spin" /> : i + 1}</span>
                <span className={clsx('flex-1 text-[14px] font-semibold', s.done && 'text-[#6E675D]', !s.done && s.key !== activeKey && 'text-[#6E675D]')}>{s.title}</span>
                {s.done && <span className="text-[11.5px] font-semibold text-[#2F6B2A]">Done</span>}{s.waiting && !s.done && <span className="text-[11.5px] font-semibold text-[#8A5A00]">Verifying…</span>}
                <ChevronDown size={16} className={clsx('text-[#9A9184] transition-transform', open && 'rotate-180')} />
              </button>
              {open && (
                <div className="pb-4 pl-10">
                  <div className="flex gap-3">
                    <div className="min-w-0 flex-1 text-[12.5px] leading-relaxed text-[#3d352f]">{s.body}</div>
                    {!!s.mocks?.length && <div className="flex shrink-0 flex-col items-end gap-2.5">{s.mocks.map(m => <MockThumb key={m.title} mock={m} width={s.mocks!.length > 1 ? 120 : 132} />)}<span className="text-[10px] text-[#9A9184]">Sample · tap to enlarge</span></div>}
                  </div>
                  {(s.actions || (s.manual && !s.done)) && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {s.actions}
                      {s.manual && !s.done && (s.blocked ? <Button disabled><Loader2 size={16} className="spin" /> {s.blocked}</Button> : <StepDone label={s.doneLabel} k={s.key} />)}
                    </div>
                  )}
                  {s.done && <button type="button" onClick={() => onUndo(s.key)} className="mt-3 inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#6E675D] underline"><RotateCcw size={12} /> Mark as not done</button>}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

// Filled in by the parent so each step's "Done" button can reach the mailbox.
let doneFn: (k: string) => void = () => {};
const StepDone = ({ k, label }: { k: string; label?: string }) => <Button onClick={() => doneFn(k)}><CheckCircle2 size={16} /> {label ?? 'Done — next step'}</Button>;

/** Open a page in the phone's real browser, not the installed app's built-in window, so the user can
 *  switch between Navras (the steps) and the browser (Gmail) without losing their place. */
export function openInBrowser(url: string, ios: boolean) {
  const viaLink = (href: string) => { const a = document.createElement('a'); a.href = href; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); };
  if (!isStandalone()) { window.open(url, '_blank', 'noopener'); return; }
  if (ios) {
    // iOS 17+: x-safari-https:// hands the page to the Safari app. Older iOS ignores it, so fall back.
    viaLink('x-safari-' + url);
    setTimeout(() => { if (document.visibilityState === 'visible') window.open(url, '_blank'); }, 1500);
  } else {
    const u = new URL(url);
    viaLink(`intent://${u.host}${u.pathname}${u.search}${u.hash}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(url)};end`);
  }
}

function downloadText(name: string, text: string, type = 'application/xml') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function AliasBox({ mb, onCopied }: { mb: Mailbox; onCopied?: () => void }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="mt-2 rounded-2xl bg-[#191714]/[.04] p-3">
      <div className="font-mono text-[13.5px] font-semibold break-all text-[#191714]">{mb.alias}</div>
      <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(mb.alias); } catch { /* ignore */ } setOk(true); setTimeout(() => setOk(false), 1500); onCopied?.(); }}
        className="pressable mt-2 inline-flex items-center gap-1.5 rounded-xl bg-[#191714] px-3 py-1.5 text-[12.5px] font-semibold text-white">
        {ok ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy address</>}
      </button>
    </div>
  );
}

export function MailboxWizard({ mb, ignored }: { mb: Mailbox; ignored: string[] }) {
  const relayUrl = useStore(s => s.data.settings.relayUrl);
  const toast = useStore(s => s.toast);
  const s = useMailboxSetup(mb);
  const [platform, setP] = useState<Platform>(() => (localStorage.getItem(PKEY) as Platform) || (isIOS() ? 'ios' : 'android'));
  const setPlatform = (p: Platform) => { setP(p); localStorage.setItem(PKEY, p); };
  const [confirming, setConfirming] = useState(false);
  const [autoFailed, setAutoFailed] = useState(false);
  const tried = useRef('');
  // Gmail's confirmation reached Navras: confirm it straight away, no tap needed.
  const link = mb.provider === 'gmail' && !mb.setup?.includes('confirm') && !mb.connected && mb.itemCount === 0 ? mb.verification?.link : undefined;
  useEffect(() => {
    if (!link || !relayUrl || tried.current === link) return;
    tried.current = link;
    setConfirming(true);
    relayConfirm(relayUrl, link).then(ok => {
      setConfirming(false);
      if (ok) { s.done('confirm'); toast('Gmail confirmed your Navras address', 'ok'); } else setAutoFailed(true);
    }).catch(() => { setConfirming(false); setAutoFailed(true); });
  }, [link, relayUrl]); // eslint-disable-line react-hooks/exhaustive-deps
  const g = providerGuide(mb.provider);
  const ios = platform === 'ios';
  const file = `navras-filter-${mb.label.toLowerCase().replace(/\W+/g, '-') || 'gmail'}.xml`;
  const M = mocks(mb.alias, file, ios ? 4 : 3);
  // Only real items count: the confirmation email also reaches the relay, so relay.received and
  // status 'live' (set by older versions on confirmation) can't be trusted here.
  const received = mb.itemCount > 0;
  const live = !!mb.connected || received;
  const manual = mb.mode === 'manual';

  const copyStep: WStep = {
    key: 'copy', title: 'Copy your Navras address', done: s.has('copy') || live,
    body: <>
      <p>Your private address for <b>{mb.address}</b>:</p>
      <AliasBox mb={mb} onCopied={() => s.done('copy')} />
    </>
  };
  const testStep: WStep = {
    key: 'test', title: 'Check that it works', done: received || s.has('test'),
    body: <>
      <p>From now on, new emails that look like a <b>bill, statement, receipt, booking or renewal</b> come to Navras by themselves. This step ticks itself when the first one arrives.</p>
      <p className="mt-2"><b>Want to test now?</b> From any other email account, send an email to <b>{mb.address}</b> with the subject <b>“Electricity bill due 10 Dec”</b> and the text “Amount due ₹100”. It shows up here within a few minutes.</p>
      <p className="mt-2 text-[11.5px] text-[#6E675D]">Only emails that arrive after setup are forwarded. Older ones stay where they are.</p>
    </>,
    actions: <>
      <Button variant="secondary" onClick={() => useStore.getState().syncAll()}>Check now</Button>
      {!received && <Button variant="ghost" onClick={() => s.done('test')}>Skip, I’ll wait for my next bill</Button>}
    </>
  };

  let steps: WStep[];
  if (mb.provider === 'gmail') {
    const confirmed = s.has('confirm') || live;
    steps = [
      copyStep,
      {
        key: 'desktop', title: 'Open Gmail settings', done: s.has('desktop') || s.has('forward') || confirmed || !!mb.verification, manual: true, doneLabel: 'Done, I see Settings',
        mocks: ios ? [M.iosPopups, M.safariDesktop, M.gmailGear] : [M.chromeDesktop, M.gmailGear],
        body: ios ? (
          <ol className="space-y-2">
            <Li n={1}>iPhone <b>Settings</b> → <b>Apps</b> → <b>Safari</b> → turn <b>Block Pop-ups</b> off.</Li>
            <Li>Tap <b>Open Gmail in Safari</b> below. Sign in if asked.</Li>
            <Li n={2}>Tap <b>aA</b> in the address bar.</Li>
            <Li n={3}>Tap <b>Request Desktop Website</b>.</Li>
            <Li n={4}>Tap the <b>⚙ gear</b> at the top right.</Li>
            <Li n={5}>Tap <b>See all settings</b>.</Li>
          </ol>
        ) : (
          <ol className="space-y-2">
            <Li>Tap <b>Open Gmail in Chrome</b> below. Sign in if asked.</Li>
            <Li n={1}>Tap <b>⋮</b> at the top right.</Li>
            <Li n={2}>Tick <b>Desktop site</b>.</Li>
            <Li n={3}>Tap the <b>⚙ gear</b> at the top right.</Li>
            <Li n={4}>Tap <b>See all settings</b>.</Li>
          </ol>
        ),
        actions: <Button variant="secondary" onClick={() => openInBrowser(g.settingsUrl!, ios)}><ExternalLink size={15} /> Open Gmail in {ios ? 'Safari' : 'Chrome'}</Button>
      },
      {
        key: 'forward', title: 'Add your Navras address', done: confirmed, waiting: s.has('forward'), manual: !s.has('forward'), doneLabel: 'Next step',
        mocks: [M.gmailAdd, M.gmailDialog],
        body: <>
          <ol className="space-y-2">
            <Li n={1}>Tap the <b>Forwarding and POP/IMAP</b> tab.</Li>
            <Li n={2}>Tap <b>Add a forwarding address</b>.</Li>
            <Li n={3}>Paste your Navras address. <CopyButton text={mb.alias} label="Copy" /></Li>
            <Li n={4}>Tap <b>Next</b>.</Li>
            <Li n={5}>Tap <b>Proceed</b>, then <b>OK</b>.</Li>
          </ol>
          <div className="mt-3 rounded-xl bg-[#F3D9A4]/45 px-3 py-2.5 text-[12px] leading-relaxed text-[#5A3A00]">
            <div className="flex items-center gap-2 font-semibold">{confirming || mb.verification ? <><Loader2 size={14} className="spin" /> Confirming with Gmail…</> : <><Loader2 size={14} className="spin" /> Verification going on</>}</div>
            It can take up to 45 seconds. You can go to the next step now; this step is marked complete automatically once verification succeeds.
          </div>
          {autoFailed && mb.verification && (
            <p className="mt-2">Couldn’t confirm automatically. {mb.verification.code ? <>Type <span className="num font-mono font-bold tracking-widest">{mb.verification.code}</span> <CopyButton text={mb.verification.code} /> in Gmail’s <b>Verify</b> box, or use the button below.</> : 'Use the button below.'}</p>
          )}
        </>,
        actions: autoFailed && mb.verification ? <>
          {mb.verification.link && <Button onClick={() => openInBrowser(mb.verification!.link!, ios)}><ExternalLink size={15} /> Confirm on Google’s page</Button>}
          <Button variant="ghost" onClick={() => s.done('confirm')}>Done, it’s verified</Button>
        </> : undefined
      },
      {
        key: 'filter', title: 'Add the Navras filter', done: (s.has('filter') && confirmed) || !!mb.connected?.filter || received, manual: true, doneLabel: 'Done, filters created',
        blocked: confirmed ? undefined : 'Waiting for step 3 to be verified',
        mocks: [M.gmailImport, ios ? M.pickIOS : M.pickAndroid, M.gmailCreate],
        body: <>
          {!confirmed && <div className="mb-2.5 rounded-xl bg-[#F6D3C8]/60 px-3 py-2 text-[12px] leading-relaxed text-[#7A2E12]"><b>Tap Create filters only after step 3 shows Done.</b> If the address isn’t verified yet, Gmail saves the filter without the forwarding part and no emails reach Navras.</div>}
          <ol className="space-y-2">
            <Li>Tap <b>Download filter file</b> below.</Li>
            <Li>In Gmail, reload the page.</Li>
            <Li n={1}>Tap the <b>Filters and Blocked Addresses</b> tab.</Li>
            <Li n={2}>Tap <b>Import filters</b>.</Li>
            <Li n={3}>Tap <b>Choose File</b>{ios ? <> → <b>Browse</b> → <b>Downloads</b></> : <> → <b>Downloads</b></>} → <b>{file}</b>.</Li>
            <Li n={4}>Tap <b>Open file</b>.</Li>
            <Li n={5}>Tap <b>Create filters</b>.</Li>
          </ol>
          <details className="mt-3 rounded-xl bg-[#191714]/[.035] px-3 py-2">
            <summary className="cursor-pointer text-[12px] font-semibold text-[#6E675D]">Can’t upload a file?</summary>
            <p className="mt-1.5 text-[12px]"><b>Create a new filter</b> → paste into <b>Has the words</b> → Create filter → tick <b>Forward it to</b> → your Navras address → Create filter.</p>
            <div className="mt-2"><CopyButton text={gmailQuery(ignored)} label="Copy filter words" /></div>
          </details>
        </>,
        actions: <Button variant="secondary" onClick={() => downloadText(file, gmailFilterXml(mb.alias, ignored))}><Download size={16} /> Download filter file</Button>
      }
    ];
  } else {
    // Other providers: their steps, one at a time, ticked off by the user.
    const own = g.steps.filter((_, i) => mb.provider !== 'yahoo' || (manual ? i > 0 : i === 0));
    steps = [
      copyStep,
      ...own.map((text, i): WStep => ({
        key: `p${i}`, title: text.split(/[.:→]/)[0].slice(0, 60), done: s.has(`p${i}`) || live, manual: true,
        body: <>
          <p>{text}</p>
          {i === 0 && g.note && <Note>{g.note}</Note>}
          {/keyword/i.test(text) && (
            <details className="mt-2 rounded-xl bg-[#191714]/[.035] px-3 py-2" open>
              <summary className="cursor-pointer text-[12px] font-semibold text-[#6E675D]">Keyword lists</summary>
              <div className="mt-2 flex flex-wrap gap-2"><CopyButton text={RULE_KEYWORDS.join(', ')} label="Copy keywords" /><CopyButton text={RULE_EXCEPTIONS.join(', ')} label="Copy exclusions" /></div>
            </details>
          )}
          {/Yahoo search/i.test(text) && <div className="mt-2 flex flex-wrap gap-2"><CopyButton text={yahooSearch()} label="Copy Yahoo search" /><CopyButton text={mb.alias} label="Copy Navras address" /></div>}
          {/Navras address/i.test(text) && !/Yahoo search/i.test(text) && <div className="mt-2"><CopyButton text={mb.alias} label="Copy Navras address" /></div>}
          {/code appears here/i.test(text) && mb.verification?.code && <p className="mt-2">Code: <span className="num font-mono text-[15px] font-bold tracking-widest">{mb.verification.code}</span> <CopyButton text={mb.verification.code} /></p>}
        </>,
        actions: i === 0 && g.settingsUrl ? <Button variant="secondary" onClick={() => openInBrowser(g.settingsUrl!, isIOS())}><ExternalLink size={15} /> Open {g.name}</Button> : undefined
      })),
      testStep
    ];
  }

  doneFn = s.done;
  const allDone = steps.every(x => x.done);
  // Every step just finished (by a tap, or by Gmail's verification arriving later): go Home and
  // celebrate. App shows the message, then starts the tour.
  const wasDone = useRef(allDone);
  useEffect(() => {
    if (allDone && mb.status === 'pending') useStore.getState().update(d => { const m = d.mailboxes.find(x => x.id === mb.id); if (m && m.status === 'pending') m.status = 'live'; });
    if (allDone && !wasDone.current) {
      const d = useStore.getState().data;
      const first = !d.mailboxes.some(m => m.id !== mb.id && !m.sample && (m.itemCount > 0 || !!m.connected || !!m.setup?.includes('filter')));
      window.dispatchEvent(new CustomEvent('navras:setup-success', { detail: { label: mb.label, address: mb.address, first } }));
      useStore.setState({ route: { name: 'today' }, history: [] });
    }
    wasDone.current = allDone;
  }, [allDone]); // eslint-disable-line react-hooks/exhaustive-deps
  const [again, setAgain] = useState(false);
  if (allDone && !again) {
    return (
      <Card className="p-5">
        <div className="flex items-center gap-2 text-[15px] font-bold text-[#2F6B2A]"><PartyPopper size={18} /> {mb.label} is set up</div>
        <p className="mt-1 text-[12.5px] leading-relaxed text-[#6E675D]">New bills, statements, receipts and bookings now reach Navras by themselves. OTP and login emails are left out, and this phone deletes any that slip through.</p>
        <button type="button" onClick={() => setAgain(true)} className="mt-3 text-[12.5px] font-semibold underline">Show the setup steps again</button>
      </Card>
    );
  }
  return <Wizard steps={steps} onUndo={s.undo} platform={platform} setPlatform={setPlatform} showPlatform={mb.provider === 'gmail'} />;
}
