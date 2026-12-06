// Drawn sample screens for the inbox setup wizard. They are not real screenshots: simplified
// pictures of what Chrome, Safari and Gmail show, with numbered orange markings that match the
// numbered instructions on the left.
import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, X } from 'lucide-react';

export const MARK = '#E4572E';

/** Orange numbered badge, used both in the instructions and on the pictures. */
export const N = ({ n, className = '' }: { n: number | string; className?: string }) => (
  <span className={`inline-grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 align-[-3px] text-[10.5px] font-extrabold leading-none text-white ${className}`} style={{ background: MARK }}>{n}</span>
);

/** Outline + badge around the thing to tap. */
export const Mark = ({ n, children, block, pos = 'tr' }: { n: number | string; children: ReactNode; block?: boolean; pos?: 'tr' | 'tl' | 'r' }) => (
  <span className={`relative ${block ? 'block' : 'inline-block'} rounded-[6px]`} style={{ outline: `2.5px solid ${MARK}`, outlineOffset: 2 }}>
    {children}
    <span className={`absolute z-10 ${pos === 'tr' ? '-right-3 -top-3' : pos === 'tl' ? '-left-3 -top-3' : '-right-6 top-1/2 -translate-y-1/2'}`}><N n={n} /></span>
  </span>
);

const W = 260;

export function Frame({ h, children, caption }: { h: number; children: ReactNode; caption?: string }) {
  return (
    <div style={{ width: W, height: h }} className="relative overflow-hidden rounded-[18px] border-[5px] border-[#191714] bg-white text-[11px] leading-snug text-[#202124] shadow-lg">
      {children}
      {caption && <div className="absolute inset-x-0 bottom-0 bg-[#191714]/85 px-2 py-1 text-center text-[9.5px] font-semibold text-white">{caption}</div>}
    </div>
  );
}

/** A sample screen shown small; tap to see it large. */
export function MockThumb({ mock, width = 136 }: { mock: Mock; width?: number }) {
  const [big, setBig] = useState(false);
  const s = width / W;
  const h = mock.h;
  return (
    <>
      <button type="button" onClick={() => setBig(true)} className="group relative block shrink-0" style={{ width, height: h * s }} aria-label={`Enlarge sample: ${mock.title}`}>
        <div style={{ transform: `scale(${s})`, transformOrigin: 'top left', width: W }} className="pointer-events-none absolute left-0 top-0">{mock.render()}</div>
        <span className="absolute bottom-1.5 right-1.5 grid h-6 w-6 place-items-center rounded-full bg-[#191714]/80 text-white"><Maximize2 size={12} /></span>
      </button>
      {big && createPortal(
        <div className="fixed inset-0 z-[300] flex flex-col items-center justify-center gap-3 bg-black/75 p-4" onClick={() => setBig(false)}>
          <div className="text-center text-[13px] font-semibold text-white">{mock.title}</div>
          {(() => { const k = Math.min(1.35, (Math.min(window.innerWidth, 520) - 32) / W, (window.innerHeight - 150) / h); return (
            <div style={{ width: W * k, height: h * k }} className="relative"><div style={{ transform: `scale(${k})`, transformOrigin: 'top left', width: W }} className="absolute left-0 top-0">{mock.render()}</div></div>
          ); })()}
          <button className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-[13px] font-semibold text-[#191714]"><X size={15} /> Close</button>
        </div>, document.body)}
    </>
  );
}

export interface Mock { title: string; h: number; render: () => ReactNode }

// ---------- phone browser chrome ----------
const AndroidBar = ({ url, menu }: { url: string; menu?: ReactNode }) => (
  <div className="flex items-center gap-2 bg-[#f1f3f4] px-2 py-2">
    <span className="text-[13px]">⌂</span>
    <div className="flex-1 truncate rounded-full bg-white px-2.5 py-1 text-[10.5px] text-[#5f6368]">🔒 {url}</div>
    {menu ?? <span className="px-1 text-[15px] font-bold">⋮</span>}
  </div>
);
const IOSBar = ({ url, aa }: { url: string; aa?: ReactNode }) => (
  <div className="absolute inset-x-0 bottom-0 bg-[#f2f2f7] px-2 pb-3 pt-2">
    <div className="flex items-center gap-2 rounded-[12px] bg-white px-2.5 py-1.5 shadow-sm">
      {aa ?? <span className="text-[11px] font-semibold">aA</span>}
      <span className="flex-1 truncate text-center text-[10.5px]">🔒 {url}</span>
      <span className="text-[11px]">↻</span>
    </div>
  </div>
);
const Lines = ({ n = 6 }: { n?: number }) => (
  <div className="space-y-2 p-3 opacity-60">{Array.from({ length: n }, (_, i) => <div key={i} className="flex gap-2"><span className="h-6 w-6 rounded-full bg-[#e8eaed]" /><div className="flex-1 space-y-1"><div className="h-2 w-3/4 rounded bg-[#e8eaed]" /><div className="h-2 w-1/2 rounded bg-[#f1f3f4]" /></div></div>)}</div>
);

// ---------- Gmail desktop settings ----------
const GTabs = ({ active, mark }: { active: 'fwd' | 'filters'; mark?: number }) => {
  const tab = (k: 'fwd' | 'filters', label: string) => {
    const el = <span className={`whitespace-nowrap rounded px-1 py-0.5 ${active === k ? 'font-bold text-[#d93025]' : 'text-[#1a73e8]'}`}>{label}</span>;
    return active === k && mark ? <Mark n={mark}>{el}</Mark> : el;
  };
  return (
    <div className="flex flex-wrap gap-x-2 gap-y-1.5 border-b border-[#e0e0e0] px-2 py-2 text-[9.5px]">
      <span className="text-[#1a73e8]">General</span><span className="text-[#1a73e8]">Labels</span><span className="text-[#1a73e8]">Inbox</span><span className="text-[#1a73e8]">Accounts and Import</span>
      {tab('filters', 'Filters and Blocked Addresses')}
      {tab('fwd', 'Forwarding and POP/IMAP')}
    </div>
  );
};
const GHead = () => (
  <div className="flex items-center gap-2 border-b border-[#e0e0e0] px-2 py-1.5"><span className="text-[13px] font-bold text-[#d93025]">M</span><span className="text-[12px]">Settings</span><span className="ml-auto h-4 w-4 rounded-full bg-[#1a73e8]" /></div>
);
const Btn = ({ children, blue }: { children: ReactNode; blue?: boolean }) => <span className={`inline-block rounded px-2 py-1 text-[10px] font-semibold ${blue ? 'bg-[#1a73e8] text-white' : 'border border-[#dadce0] bg-white text-[#3c4043]'}`}>{children}</span>;

export const mocks = (alias: string, file: string, gear = 3) => {
  const short = alias.length > 26 ? alias.slice(0, 24) + '…' : alias;
  return {
    chromeDesktop: {
      title: 'Android · Chrome: switch to Desktop site', h: 360,
      render: () => (
        <Frame h={360}>
          <AndroidBar url="mail.google.com" menu={<Mark n={1}><span className="px-1 text-[15px] font-bold">⋮</span></Mark>} />
          <Lines n={8} />
          <div className="absolute right-2 top-10 w-[150px] rounded-lg bg-white py-1 text-[10.5px] shadow-[0_4px_18px_rgba(0,0,0,.25)]">
            {['New tab', 'New Incognito tab', 'History', 'Downloads', 'Bookmarks', 'Share…', 'Find in page'].map(x => <div key={x} className="px-3 py-1.5">{x}</div>)}
            <div className="px-1.5 py-1"><Mark n={2} block><div className="flex items-center justify-between px-1.5 py-0.5 font-semibold">Desktop site <span className="grid h-3.5 w-3.5 place-items-center rounded-sm bg-[#1a73e8] text-[9px] text-white">✓</span></div></Mark></div>
            <div className="px-3 py-1.5">Settings</div>
          </div>
        </Frame>
      )
    },
    safariDesktop: {
      title: 'iPhone · Safari: Request Desktop Website', h: 380,
      render: () => (
        <Frame h={380}>
          <div className="bg-[#f2f2f7] py-1 text-center text-[9px] font-semibold">9:41</div>
          <Lines n={6} />
          <div className="absolute bottom-16 left-2 w-[190px] rounded-xl bg-white/95 py-1 text-[10.5px] shadow-[0_6px_24px_rgba(0,0,0,.25)]">
            <div className="flex justify-between border-b border-[#e5e5ea] px-3 py-1.5"><span>A</span><span>100%</span><span>A</span></div>
            <div className="px-3 py-1.5">Hide Toolbar</div>
            <div className="px-1.5 py-1"><Mark n={3} block><div className="px-1.5 py-0.5 font-semibold">🖥 Request Desktop Website</div></Mark></div>
            <div className="px-3 py-1.5">Website Settings</div>
          </div>
          <IOSBar url="mail.google.com" aa={<Mark n={2} pos="tl"><span className="text-[11px] font-semibold">aA</span></Mark>} />
        </Frame>
      )
    },
    iosPopups: {
      title: 'iPhone Settings → Apps → Safari', h: 300,
      render: () => (
        <Frame h={300}>
          <div className="h-full bg-[#f2f2f7]">
            <div className="py-1 text-center text-[9px] font-semibold">9:41</div>
            <div className="px-3 pb-2 text-[10.5px] text-[#007aff]">‹ Apps</div>
            <div className="px-3 pb-2 text-[16px] font-bold">Safari</div>
            <div className="mx-2 rounded-xl bg-white text-[11px]">
              <div className="flex justify-between border-b border-[#e5e5ea] px-3 py-2"><span>AutoFill</span><span className="text-[#8e8e93]">›</span></div>
              <div className="flex justify-between border-b border-[#e5e5ea] px-3 py-2"><span>Favourites</span><span className="text-[#8e8e93]">›</span></div>
              <div className="px-1.5 py-1"><Mark n={1} block><div className="flex items-center justify-between px-1.5 py-1 font-semibold">Block Pop-ups <span className="relative h-4 w-7 rounded-full bg-[#e5e5ea]"><span className="absolute left-0.5 top-0.5 h-3 w-3 rounded-full bg-white shadow" /></span></div></Mark></div>
              <div className="flex justify-between px-3 py-2"><span>Downloads</span><span className="text-[#8e8e93]">›</span></div>
            </div>
            <div className="mx-3 mt-2 text-[9.5px] text-[#8e8e93]">Switch Block Pop-ups OFF (grey).</div>
          </div>
        </Frame>
      )
    },
    gmailGear: {
      title: 'Gmail (desktop view): ⚙ → See all settings', h: 330,
      render: () => (
        <Frame h={330}>
          <div className="flex items-center gap-2 border-b border-[#e0e0e0] px-2 py-1.5">
            <span className="text-[12px]">☰</span><span className="text-[13px] font-bold text-[#d93025]">M</span><span className="text-[11px]">Gmail</span>
            <span className="flex-1 truncate rounded-full bg-[#eaf1fb] px-2 py-0.5 text-[9px] text-[#5f6368]">Search mail</span>
            <Mark n={gear}><span className="px-0.5 text-[13px]">⚙</span></Mark>
            <span className="h-4 w-4 rounded-full bg-[#1a73e8]" />
          </div>
          <div className="flex">
            <div className="w-[68px] space-y-1.5 p-2 text-[9px] text-[#5f6368]"><div className="rounded-full bg-[#c2e7ff] px-1.5 py-0.5 font-bold text-[#202124]">Inbox</div><div>Starred</div><div>Sent</div><div>Drafts</div></div>
            <div className="flex-1 opacity-50"><Lines n={6} /></div>
          </div>
          <div className="absolute right-1.5 top-9 w-[150px] rounded-lg bg-white p-2 text-[10px] shadow-[0_4px_18px_rgba(0,0,0,.3)]">
            <div className="font-bold">Quick settings</div>
            <div className="mt-1.5"><Mark n={gear + 1} block><span className="block rounded bg-[#eaf1fb] px-2 py-1 text-center font-semibold text-[#0b57d0]">See all settings</span></Mark></div>
            <div className="mt-2 text-[9px] text-[#5f6368]">Density</div>
            <div className="text-[9px] text-[#5f6368]">○ Default ○ Comfortable</div>
            <div className="mt-1 text-[9px] text-[#5f6368]">Theme</div>
          </div>
        </Frame>
      )
    },
    gmailAdd: {
      title: 'Gmail settings: Forwarding and POP/IMAP', h: 300,
      render: () => (
        <Frame h={300}>
          <GHead />
          <GTabs active="fwd" mark={1} />
          <div className="space-y-2 p-3 text-[10px]">
            <div className="font-bold">Forwarding:</div>
            <Mark n={2}><Btn>Add a forwarding address</Btn></Mark>
            <div className="pt-1 text-[#5f6368]">Tip: You can also forward only some of your mail by creating a filter!</div>
            <div className="pt-2 font-bold">POP download:</div>
            <div className="text-[#5f6368]">1. Status: POP is disabled</div>
          </div>
        </Frame>
      )
    },
    gmailDialog: {
      title: 'Paste your Navras address → Next → Proceed', h: 300,
      render: () => (
        <Frame h={300}>
          <div className="h-full bg-black/35 p-3">
            <div className="rounded-lg bg-white p-3 text-[10px] shadow-xl">
              <div className="text-[12px] font-bold">Add a forwarding address</div>
              <div className="mt-1.5 text-[#5f6368]">Please enter a new forwarding email address:</div>
              <div className="mt-2"><Mark n={3} block><div className="rounded border border-[#1a73e8] px-1.5 py-1 font-mono text-[9.5px]">{short}</div></Mark></div>
              <div className="mt-3 flex justify-end gap-2"><Btn>Cancel</Btn><Mark n={4}><Btn blue>Next</Btn></Mark></div>
            </div>
            <div className="mt-4 rounded-lg bg-white p-3 text-[10px] shadow-xl">
              <div className="text-[#5f6368]">Forward mail to <b className="text-[#202124]">{short}</b>?</div>
              <div className="mt-3 flex justify-end gap-2"><Btn>Cancel</Btn><Mark n={5}><Btn blue>Proceed</Btn></Mark></div>
            </div>
          </div>
        </Frame>
      )
    },
    gmailKeepOff: {
      title: 'After confirming: leave “Disable forwarding” selected', h: 250,
      render: () => (
        <Frame h={250}>
          <GHead />
          <GTabs active="fwd" />
          <div className="space-y-2 p-3 text-[10px]">
            <div className="font-bold">Forwarding:</div>
            <Mark n="✓" block><div className="flex items-center gap-1.5 px-1 py-0.5"><span className="grid h-3 w-3 place-items-center rounded-full border-2 border-[#1a73e8]"><span className="h-1.5 w-1.5 rounded-full bg-[#1a73e8]" /></span><b>Disable forwarding</b></div></Mark>
            <div className="flex items-center gap-1.5 px-1 text-[#5f6368]"><span className="h-3 w-3 rounded-full border-2 border-[#9aa0a6]" />Forward a copy of incoming mail to {short}</div>
            <div className="pt-1 text-[#5f6368]">Only the Navras filter forwards, so nothing else leaves your inbox.</div>
          </div>
        </Frame>
      )
    },
    gmailImport: {
      title: 'Filters and Blocked Addresses → Import filters', h: 320,
      render: () => (
        <Frame h={320}>
          <GHead />
          <GTabs active="filters" mark={1} />
          <div className="space-y-2.5 p-3 text-[10px]">
            <div className="text-[#5f6368]">The following filters are applied to all incoming mail:</div>
            <div className="flex gap-3 text-[#1a73e8]"><span>Create a new filter</span><Mark n={2}><span className="font-semibold">Import filters</span></Mark></div>
            <div className="rounded border border-[#e0e0e0] p-2">
              <div className="font-bold">Import filters</div>
              <div className="mt-1.5 flex items-center gap-1.5"><Mark n={3}><Btn>Choose File</Btn></Mark><span className="truncate text-[#5f6368]">{file}</span></div>
              <div className="mt-2.5"><Mark n={4}><Btn>Open file</Btn></Mark></div>
            </div>
          </div>
        </Frame>
      )
    },
    pickAndroid: {
      title: 'Android: pick the file from Downloads', h: 260,
      render: () => (
        <Frame h={260}>
          <div className="flex items-center gap-2 bg-[#f1f3f4] px-3 py-2 text-[12px] font-semibold">☰ Downloads</div>
          <div className="p-2 text-[10.5px]">
            <Mark n={3} block><div className="flex items-center gap-2 px-1.5 py-1.5"><span className="grid h-7 w-6 place-items-center rounded bg-[#e8f0fe] text-[8px] font-bold text-[#1a73e8]">XML</span><div><div className="font-semibold">{file}</div><div className="text-[9px] text-[#5f6368]">2 kB · Just now</div></div></div></Mark>
            <div className="mt-2 flex items-center gap-2 px-1.5 py-1.5 opacity-50"><span className="h-7 w-6 rounded bg-[#f1f3f4]" /><div className="h-2 w-24 rounded bg-[#e8eaed]" /></div>
            <div className="flex items-center gap-2 px-1.5 py-1.5 opacity-50"><span className="h-7 w-6 rounded bg-[#f1f3f4]" /><div className="h-2 w-20 rounded bg-[#e8eaed]" /></div>
          </div>
        </Frame>
      )
    },
    pickIOS: {
      title: 'iPhone: Choose File → Browse → Downloads', h: 280,
      render: () => (
        <Frame h={280}>
          <div className="h-full bg-[#f2f2f7] text-[10.5px]">
            <div className="flex items-center justify-between px-3 py-2"><span className="text-[#007aff]">‹ Browse</span><b className="text-[12px]">Downloads</b><span className="text-[#007aff]">Cancel</span></div>
            <div className="mx-2 rounded-xl bg-white p-1.5">
              <Mark n={3} block><div className="flex items-center gap-2 px-1.5 py-1.5"><span className="grid h-8 w-7 place-items-center rounded bg-[#e5e5ea] text-[8px] font-bold">XML</span><div><div className="font-semibold">{file}</div><div className="text-[9px] text-[#8e8e93]">Today · 2 KB</div></div></div></Mark>
            </div>
            <div className="mx-3 mt-2 text-[9.5px] text-[#8e8e93]">On the first menu choose “Choose File”, then “Browse” at the bottom, then Downloads.</div>
          </div>
        </Frame>
      )
    },
    gmailCreate: {
      title: 'Last screen: tap “Create filters”', h: 300,
      render: () => (
        <Frame h={300}>
          <GHead />
          <div className="space-y-2 p-3 text-[10px]">
            <div className="font-bold">Import filters</div>
            {[1, 2, 3].map(i => (
              <div key={i} className="flex gap-1.5 rounded border border-[#e0e0e0] p-1.5">
                <span className="mt-0.5 grid h-3 w-3 shrink-0 place-items-center rounded-sm bg-[#1a73e8] text-[8px] text-white">✓</span>
                <div className="min-w-0"><div className="truncate text-[#5f6368]">Matches: {i === 2 ? 'has:attachment filename:pdf…' : '{statement invoice receipt…'}</div><div className="truncate">Do this: <b>Forward to {short}</b></div></div>
              </div>
            ))}
            <div className="flex items-center gap-1.5 text-[#5f6368]"><span className="h-3 w-3 rounded-sm border border-[#9aa0a6]" />Apply new filters to existing email</div>
            <Mark n={5}><Btn blue>Create filters</Btn></Mark>
          </div>
        </Frame>
      )
    }
  } satisfies Record<string, Mock>;
};
