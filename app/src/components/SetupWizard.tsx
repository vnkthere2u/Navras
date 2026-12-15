// Step-by-step inbox setup. One step is open at a time; a step ticks itself off when Navras can
// see it happened (confirmation mail arrived, first email received) or when the user taps Done,
// and the next step opens on the same page.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { Check, CheckCircle2, ChevronDown, Copy, Download, ExternalLink, Loader2, PartyPopper, RotateCcw } from 'lucide-react';
import { useStore } from '../lib/store';

import { providerGuide, gmailFilterXml, gmailQuery, RULE_KEYWORDS, RULE_EXCEPTIONS, yahooSearch } from '../lib/filters';
import { Button, Card, CopyButton, Segmented } from './ui';
import { isIOS } from './PlatformGuide';
import { isStandalone } from '../lib/sharelink';
import { MockThumb, N, mocks, type Mock } from './SetupMocks';
import type { Mailbox } from '../lib/types';
import { GMAIL_CONNECT_URL, gmailConnectUrl } from '../lib/connect';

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
  const s = useMailboxSetup(mb);
  const [platform, setP] = useState<Platform>(() => (localStorage.getItem(PKEY) as Platform) || (isIOS() ? 'ios' : 'android'));
  const setPlatform = (p: Platform) => { setP(p); localStorage.setItem(PKEY, p); };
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
  // Gmail has one way in: one-tap Connect. (Gmail's own forwarding can't be used: banks' anti-spoofing
  // checks reject forwarded statements.) Inboxes set up the old way are moved over once.
  const oneTap = mb.provider === 'gmail' && !!GMAIL_CONNECT_URL && mb.connected?.via !== 'gmail-api';
  const wasForwarding = s.has('filter') || s.has('forward') || s.has('confirm') || !!mb.verification;
  if (oneTap) {
    const connected = mb.connected?.via === 'gmail-script' || s.has('connect') || (received && !wasForwarding);
    steps = [
      {
        key: 'connect', title: 'Connect Gmail', done: connected,
        body: <>
          <p>Tap <b>Connect Gmail</b>, choose <b>{mb.address}</b> and allow access. Then tap <b>Connect</b> on the Navras page.</p>
          <p className="mt-2">Navras looks only for bills, statements, receipts, bookings and order updates, and sends them to your Navras address. OTP and login emails are never sent. It can’t delete or change any email, and you can disconnect at any time.</p>
          <p className="mt-2 text-[11.5px] text-[#6E675D]">If Google says it hasn’t verified the app, tap <b>Advanced</b> → <b>Go to Navras</b>.</p>
        </>,
        actions: <>
          <Button onClick={() => openInBrowser(gmailConnectUrl(mb.alias), ios)}><GoogleG /> Connect Gmail</Button>
          <Button variant="secondary" onClick={() => s.done('connect')}><CheckCircle2 size={15} /> Done, it says Connected</Button>
        </>
      },
      ...(wasForwarding ? [{
        key: 'unforward', title: 'Remove the old Gmail forwarding', done: s.has('unforward'), manual: true, doneLabel: 'Done, removed',
        body: <>
          <p>Navras Connect now brings your mail in, so the forwarding set up earlier isn’t needed (some banks block forwarded statements).</p>
          <ol className="mt-2 space-y-2">
            <Li n={1}>In Gmail on a computer (or desktop view), open <b>⚙ Settings</b> → <b>See all settings</b>.</Li>
            <Li n={2}><b>Filters and Blocked Addresses</b>: delete the filters that forward to <b>{mb.alias}</b>.</Li>
            <Li n={3}><b>Forwarding and POP/IMAP</b>: choose <b>Disable forwarding</b>, then <b>Save Changes</b>.</Li>
          </ol>
        </>,
        actions: <Button variant="secondary" onClick={() => openInBrowser('https://mail.google.com/mail/u/0/#settings/filters', ios)}><ExternalLink size={15} /> Open Gmail settings</Button>
      } as WStep] : []),
      { ...testStep, body: <>
        <p>Bills and receipts from the last 30 days are on their way now; new ones follow every 5 minutes. This step ticks itself when the first one arrives.</p>
      </> }
    ];
  } else if (mb.provider === 'gmail') {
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
        key: 'forward', title: 'Add and confirm your Navras address', done: confirmed,
        mocks: [M.gmailAdd, M.gmailDialog],
        body: <>
          <ol className="space-y-2">
            <Li n={1}>Tap the <b>Forwarding and POP/IMAP</b> tab.</Li>
            <Li n={2}>Tap <b>Add a forwarding address</b>.</Li>
            <Li n={3}>Paste your Navras address. <CopyButton text={mb.alias} label="Copy" /></Li>
            <Li n={4}>Tap <b>Next</b>.</Li>
            <Li n={5}>Tap <b>Proceed</b>, then <b>OK</b>.</Li>
            <Li>Come back here and tap <b>Confirm on Google’s page</b>, then <b>Confirm</b> on that page.</Li>
            <Li>Come back here and tap <b>Done, it’s confirmed</b>.</Li>
          </ol>
        </>,
        actions: confirmed ? undefined : <>
          <Button disabled={!(mb.verification?.link && mb.verification.link !== mb.confirmedLink)} onClick={() => openInBrowser(mb.verification!.link!, ios)}>{mb.verification?.link && mb.verification.link !== mb.confirmedLink ? <><ExternalLink size={15} /> Confirm on Google’s page</> : <><Loader2 size={15} className="spin" /> Waiting for Gmail’s email</>}</Button>
          <Button variant="secondary" disabled={!mb.verification?.link} onClick={() => useStore.getState().update(d => { const m = d.mailboxes.find(x => x.id === mb.id); if (m) { m.confirmedLink = m.verification?.link; m.setup = [...new Set([...(m.setup ?? []), 'confirm'])]; } })}><CheckCircle2 size={15} /> Done, it’s confirmed</Button>
        </>
      },
      {
        key: 'filter', title: 'Add the Navras filter', done: (s.has('filter') && confirmed) || !!mb.connected?.filter || received, manual: true, doneLabel: 'Done, filters created',
        blocked: confirmed ? undefined : 'Waiting for step 3 to be verified',
        mocks: [M.gmailImport, ios ? M.pickIOS : M.pickAndroid, M.gmailCreate],
        body: <>
          <ol className="space-y-2">
            <Li>Tap <b>Download filter file</b> below.</Li>
            <Li>Tap <b>Open Gmail filters</b> below.</Li>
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
        actions: <>
          <Button variant="secondary" onClick={() => downloadText(file, gmailFilterXml(mb.alias, ignored))}><Download size={16} /> Download filter file</Button>
          <Button variant="secondary" onClick={() => openInBrowser('https://mail.google.com/mail/u/0/#settings/filters', ios)}><ExternalLink size={15} /> Open Gmail filters</Button>
        </>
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

const GoogleG = () => (
  <svg width="17" height="17" viewBox="0 0 48 48" aria-hidden><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
);
