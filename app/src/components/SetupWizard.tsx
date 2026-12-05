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

export interface WStep { key: string; title: string; done: boolean; body: ReactNode; mocks?: Mock[]; actions?: ReactNode; manual?: boolean; doneLabel?: string }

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
  const first = steps.findIndex(s => !s.done);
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
        <div className="text-[15px] font-bold tracking-[-0.01em]">{first < 0 ? 'All steps done' : `Step ${first + 1} of ${steps.length}`}</div>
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
                <span className={clsx('grid h-7 w-7 shrink-0 place-items-center rounded-full text-[12.5px] font-bold transition-colors', s.done ? 'bg-[#2F6B2A] text-white' : s.key === activeKey ? 'bg-[#191714] text-white' : 'bg-[#191714]/[.07] text-[#6E675D]')}>{s.done ? <Check size={15} strokeWidth={3} /> : i + 1}</span>
                <span className={clsx('flex-1 text-[14px] font-semibold', s.done && 'text-[#6E675D]', !s.done && s.key !== activeKey && 'text-[#6E675D]')}>{s.title}</span>
                {s.done && <span className="text-[11.5px] font-semibold text-[#2F6B2A]">Done</span>}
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
                      {s.manual && !s.done && <StepDone label={s.doneLabel} k={s.key} />}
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
  doneFn = s.done;
  const [platform, setP] = useState<Platform>(() => (localStorage.getItem(PKEY) as Platform) || (isIOS() ? 'ios' : 'android'));
  const setPlatform = (p: Platform) => { setP(p); localStorage.setItem(PKEY, p); };
  const [confirming, setConfirming] = useState(false);
  const g = providerGuide(mb.provider);
  const ios = platform === 'ios';
  const file = `navras-filter-${mb.label.toLowerCase().replace(/\W+/g, '-') || 'gmail'}.xml`;
  const M = mocks(mb.alias, file, ios ? 4 : 3);
  const received = mb.itemCount > 0 || (mb.relay?.received ?? 0) > 0;
  const live = mb.status === 'live' || !!mb.connected || received;
  const manual = mb.mode === 'manual';

  const copyStep: WStep = {
    key: 'copy', title: 'Copy your Navras address', done: s.has('copy') || live,
    body: <>
      <p>This is your private address for <b>{mb.address}</b>. Your mail service will send bills and bookings to it.</p>
      <AliasBox mb={mb} onCopied={() => s.done('copy')} />
      <p className="mt-2 text-[11.5px] text-[#6E675D]">Copying it ticks this step and opens the next one.</p>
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
    const openGmail = <>
      <Button variant="secondary" onClick={() => openInBrowser(g.settingsUrl!, ios)}><ExternalLink size={15} /> Open Gmail in {ios ? 'Safari' : 'Chrome'}</Button>
      <CopyButton text={g.settingsUrl!} label="Copy Gmail link" />
    </>;
    steps = [
      copyStep,
      {
        key: 'desktop', title: 'Open Gmail in desktop view', done: s.has('desktop') || s.has('forward') || live || !!mb.verification, manual: true, doneLabel: 'Done, I see Gmail settings',
        mocks: ios ? [M.iosPopups, M.safariDesktop, M.gmailGear] : [M.chromeDesktop, M.gmailGear],
        body: <>
          <p className="mb-2">The Gmail app has no forwarding settings, so this is done once in the browser.</p>
          {ios ? (
            <ol className="space-y-2">
              <Li n={1}>One time only: open the iPhone <b>Settings</b> app → <b>Apps</b> → <b>Safari</b> → switch <b>Block Pop-ups</b> off. Gmail needs a pop-up to confirm it’s you.</Li>
              <Li>Come back here and tap <b>Open Gmail in Safari</b> below. Sign in to <b>{mb.address}</b> if asked.</Li>
              <Li n={2}>Tap <b>aA</b> in the address bar (on newer iPhones, tap <b>⋯</b> first).</Li>
              <Li n={3}>Tap <b>Request Desktop Website</b>. Gmail now looks like it does on a computer. It looks small: pinch to zoom.</Li>
              <Li n={4}>If you see your inbox instead of Settings, tap the <b>⚙ gear</b> at the top right.</Li>
              <Li n={5}>Tap <b>See all settings</b>.</Li>
            </ol>
          ) : (
            <ol className="space-y-2">
              <Li>Tap <b>Open Gmail in Chrome</b> below. Sign in to <b>{mb.address}</b> if asked. (If the Gmail app opens instead, open <b>Chrome</b> yourself, tap the address bar and paste the Gmail link: <b>Copy Gmail link</b> below.)</Li>
              <Li n={1}>Tap <b>⋮</b> at the top right of Chrome.</Li>
              <Li n={2}>Tick <b>Desktop site</b>. Gmail now looks like it does on a computer. It looks small: pinch to zoom.</Li>
              <Li n={3}>If you see your inbox instead of Settings, tap the <b>⚙ gear</b> at the top right.</Li>
              <Li n={4}>Tap <b>See all settings</b>.</Li>
            </ol>
          )}
          <div className="mt-2.5 rounded-xl bg-[#DDE8F6]/70 px-3 py-2 text-[12px] leading-relaxed text-[#1D3A5F]"><b>Keep both open.</b> Gmail opens in {ios ? 'Safari' : 'Chrome'}, separate from Navras. To read the next step, switch back to Navras ({ios ? 'swipe up from the bottom edge and pause, or tap “◀ Navras” at the top left' : 'tap the square/recent-apps button, or swipe up and hold'}), then switch back to {ios ? 'Safari' : 'Chrome'}. Both stay exactly where you left them, and Navras remembers your ticks.
            {ios && <> If Gmail opened inside a window over Navras instead, tap <b>Copy Gmail link</b>, open the <b>Safari</b> app and paste it into the address bar.</>}</div>
          <Note>The sign-in page is Google’s own. Navras never asks for or sees your password.</Note>
          {ios && <p className="mt-2 text-[11.5px] text-[#6E675D]">Using Chrome on iPhone? Tap <b>⋯</b> → <b>Request Desktop Site</b>.</p>}
        </>,
        actions: openGmail
      },
      {
        key: 'forward', title: 'Add your Navras address in Gmail', done: s.has('forward') || !!mb.verification || live, manual: true, doneLabel: 'Done, I tapped Proceed',
        mocks: [M.gmailAdd, M.gmailDialog],
        body: <>
          <ol className="space-y-2">
            <Li n={1}>In Gmail settings, tap the <b>Forwarding and POP/IMAP</b> tab.</Li>
            <Li n={2}>Tap <b>Add a forwarding address</b>.</Li>
            <Li n={3}>Paste your Navras address (copy it again here if needed).</Li>
            <Li n={4}>Tap <b>Next</b>. A small window opens.</Li>
            <Li n={5}>Tap <b>Proceed</b>, then <b>OK</b>.</Li>
          </ol>
          <div className="mt-2"><CopyButton text={mb.alias} label="Copy address again" /></div>
          {ios && <Note>A <b>blank page</b> after Proceed usually means it worked. Close that tab and come back to Navras.</Note>}
          <p className="mt-2 text-[11.5px] text-[#6E675D]">This step ticks itself when Gmail’s confirmation reaches Navras.</p>
        </>,
        actions: <Button variant="secondary" onClick={() => openInBrowser(g.settingsUrl!, ios)}><ExternalLink size={15} /> Open Gmail forwarding settings</Button>
      },
      {
        key: 'confirm', title: 'Confirm the address', done: s.has('confirm') || live,
        mocks: mb.verification ? [M.gmailKeepOff] : undefined,
        body: !mb.verification ? (
          <>
            <div className="flex items-center gap-2 font-semibold"><Loader2 size={15} className="spin" /> Waiting for Gmail’s confirmation email…</div>
            <p className="mt-1">Gmail sends it to your Navras address. It usually arrives within a minute; Navras checks every 15 seconds.</p>
            {!relayUrl && <Note>This copy of Navras isn’t connected to its mail server, so the confirmation can’t arrive.</Note>}
            <p className="mt-2 text-[11.5px] text-[#6E675D]">Nothing after 5 minutes? Go back one step and add the address again.</p>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2 font-semibold text-[#2F6B2A]"><CheckCircle2 size={15} /> Gmail’s confirmation arrived</div>
            <ol className="mt-2 space-y-2">
              <Li>Tap <b>Confirm it for me</b> below.</Li>
              <Li n="✓">Back in Gmail, reload the page. Leave <b>Disable forwarding</b> selected. The filter in the next step sends only bills and bookings, nothing else.</Li>
            </ol>
            {mb.verification.code && <p className="mt-2">Or type this code in Gmail’s <b>Verify</b> box: <span className="num font-mono text-[15px] font-bold tracking-widest">{mb.verification.code}</span> <CopyButton text={mb.verification.code} /></p>}
          </>
        ),
        actions: !mb.verification
          ? <><Button variant="secondary" onClick={() => useStore.getState().syncAll()}>Check now</Button><Button variant="ghost" onClick={() => s.done('confirm')}>It’s already confirmed</Button></>
          : <>
            {mb.verification.link && <Button disabled={confirming} onClick={async () => {
              setConfirming(true);
              const ok = relayUrl ? await relayConfirm(relayUrl, mb.verification!.link!) : false;
              setConfirming(false);
              if (ok) { toast('Confirmed. Gmail now shows the address as verified.', 'ok'); s.done('confirm'); }
              else { toast('Opening Google’s page: tap Confirm there, then come back.', 'warn'); window.open(mb.verification!.link, '_blank'); }
            }}>{confirming ? <Loader2 size={16} className="spin" /> : <CheckCircle2 size={16} />} Confirm it for me</Button>}
            <Button variant="ghost" onClick={() => s.done('confirm')}>I confirmed it in Gmail</Button>
          </>
      },
      {
        key: 'filter', title: 'Add the Navras filter', done: s.has('filter') || !!mb.connected?.filter || received, manual: true, doneLabel: 'Done, filters created',
        mocks: [M.gmailImport, ios ? M.pickIOS : M.pickAndroid, M.gmailCreate],
        body: <>
          <p className="mb-2">The filter tells Gmail which emails to send: only bills, statements, receipts, bookings and renewals. OTP and login emails are left out.</p>
          <ol className="space-y-2">
            <Li>Tap <b>Download filter file</b> below. {ios ? <>If Safari asks, tap <b>Download</b>. It is saved in <b>Files → Downloads</b>.</> : <>It is saved in your <b>Downloads</b>.</>}</Li>
            <Li n={1}>Back in Gmail settings, tap the <b>Filters and Blocked Addresses</b> tab.</Li>
            <Li n={2}>Scroll down and tap <b>Import filters</b>.</Li>
            <Li n={3}>Tap <b>Choose File</b> and pick <b>{file}</b>{ios ? <> (Choose File → <b>Browse</b> → <b>Downloads</b>)</> : <> from <b>Downloads</b></>}.</Li>
            <Li n={4}>Tap <b>Open file</b>.</Li>
            <Li n={5}>On the next screen tap <b>Create filters</b>. Done.</Li>
          </ol>
          <details className="mt-3 rounded-xl bg-[#191714]/[.035] px-3 py-2">
            <summary className="cursor-pointer text-[12px] font-semibold text-[#6E675D]">Can’t upload a file? Create the filter by hand</summary>
            <p className="mt-1.5 text-[12px]">Gmail settings → Filters and Blocked Addresses → <b>Create a new filter</b> → paste this into <b>Has the words</b> → Create filter → tick <b>Forward it to</b> your Navras address → Create filter.</p>
            <div className="mt-2"><CopyButton text={gmailQuery(ignored)} label="Copy filter words" /></div>
          </details>
        </>,
        actions: <Button onClick={() => downloadText(file, gmailFilterXml(mb.alias, ignored))}><Download size={16} /> Download filter file</Button>
      },
      testStep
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

  const allDone = steps.every(x => x.done);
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
