import { useEffect, useState } from 'react';
import { pendingShare, openShareLink, isStandalone, parseShareLink, type SharePackage } from '../lib/sharelink';
import { OpenInApp } from '../components/OpenInApp';
import { CopyLine } from '../components/Records';
import { Sheet } from '../components/ui';
import { pendingLink, parseLink } from '../lib/sync';
import { readSosCard, passcodeLength, lockoutLeft, recordFail, clearFails, type SosCard } from '../lib/vault';
import { SosButton } from '../components/Sos';
import { ShieldCheck, KeyRound, Smartphone, Sparkles, ArrowRight, Fingerprint, Clock } from 'lucide-react';
import { useStore } from '../lib/store';
import { NavrasMark } from '../components/Art';
import { Keypad } from '../components/Keypad';
import { Button } from '../components/ui';
import { SECTIONS } from '../lib/sections';

export function Logo({ size = 44 }: { size?: number }) {
  return <div className="grid place-items-center bg-white shadow-[0_10px_26px_-14px_rgba(80,50,30,.5)]" style={{ width: size, height: size, borderRadius: size * 0.32 }}><NavrasMark size={size * 0.7} /></div>;
}

export function Welcome() {
  const createVault = useStore(s => s.createVault);
  const [step, setStep] = useState<'intro' | 'link' | 'set' | 'confirm'>(() => (pendingLink() ? 'link' : 'intro'));
  const [link, setLink] = useState(() => pendingLink() ?? '');
  const [linking, setLinking] = useState(false);
  const [demo, setDemo] = useState(false);
  const [first, setFirst] = useState('');
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  // Opened from a shared link: show what was shared and ask only for a name + passcode.
  const share = pendingShare();
  const [preview, setPreview] = useState<{ title: string; from?: string; docs: number } | null>(null);
  const [pkg, setPkg] = useState<SharePackage | null>(null);
  const [viewing, setViewing] = useState(false);
  const [newHere, setNewHere] = useState(() => isStandalone());
  const [name, setName] = useState('');
  useEffect(() => {
    const relay = import.meta.env?.VITE_RELAY_URL;
    if (!share || !relay) return;
    openShareLink(share.id, share.key, relay).then(p => { setPkg(p); setPreview({ title: p.title, from: p.from, docs: p.files.length }); }).catch(() => setPreview({ title: 'a shared item', docs: 0 }));
  }, [share?.id]); // eslint-disable-line

  if (share && step === 'intro') {
    return (
      <div className="aurora relative flex min-h-dvh flex-col px-6" style={{ paddingTop: 'calc(48px + var(--safe-top))', paddingBottom: 'calc(28px + var(--safe-bottom))' }}>
        <div className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col">
          <Logo />
          <h1 className="display mt-6 text-[30px] leading-[1.08]"><span className="font-light">{preview?.from ?? 'Someone'} shared</span><br /><span className="font-extrabold">{preview ? `“${preview.title}”` : 'something'} with you</span></h1>
          {!newHere ? (
            <>
              <p className="mt-2 mb-4 text-[13.5px] text-[#6E675D]">{preview?.docs ? `With ${preview.docs} document${preview.docs > 1 ? 's' : ''}. ` : ''}You opened this in your browser.</p>
              <OpenInApp share={share} />
              <Button full variant="secondary" className="mt-3" disabled={!pkg} onClick={() => setViewing(true)}>Just view it here</Button>
              <div className="flex-1" />
              <button onClick={() => setNewHere(true)} className="mt-6 text-center text-[13px] font-semibold text-[#191714] underline">New to Navras? Set it up to keep it with reminders</button>
            </>
          ) : (
            <>
              <p className="mt-2 text-[13.5px] text-[#6E675D]">{preview?.docs ? `With ${preview.docs} document${preview.docs > 1 ? 's' : ''}. ` : ''}To keep it with reminders, add your name and a 4-digit passcode: it stays encrypted on this phone.</p>
              {!isStandalone() && <p className="mt-2 rounded-xl bg-[#FBF3DF] p-2.5 text-[12px] text-[#6E675D]">Tip: install Navras first (browser menu → <b>Add to Home screen</b> / <b>Install app</b>), then open the link from there, so everything lives in one app.</p>}
              <label className="mt-6 block"><span className="text-[12.5px] font-semibold text-[#6E675D]">Your name</span><input className="field mt-1" autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="First and last name" /></label>
              <div className="flex-1" />
              <Button full disabled={name.trim().length < 2} onClick={() => { sessionStorage.setItem('navras.newName', name.trim()); setDemo(false); setStep('set'); }}>Continue <ArrowRight size={18} /></Button>
              <p className="pt-2 text-center text-[11.5px] text-[#6E675D]">You can finish the rest of Navras later.</p>
            </>
          )}
          {viewing && pkg && (
            <Sheet open onClose={() => setViewing(false)} title={pkg.title}>
              <div className="mb-3 rounded-2xl bg-[#DCD6F7] p-3 text-[12.5px] font-semibold">Read-only{pkg.from ? ` · shared by ${pkg.from}` : ''}. Nothing is saved on this phone.</div>
              {pkg.files.map((f, i) => (
                <a key={i} download={f.name} href={URL.createObjectURL(new Blob([Uint8Array.from(atob(f.b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((f.b64.length + 3) % 4)), c => c.charCodeAt(0))], { type: f.mime }))}
                  className="mb-2 block truncate rounded-2xl bg-white px-4 py-3 text-[14px] font-bold ring-1 ring-[#191714]/[.06]">📄 {f.name}</a>
              ))}
              <div className="rounded-2xl bg-white px-4 ring-1 ring-[#191714]/[.06]">{pkg.fields.map(([k, v], i) => <CopyLine key={i} label={k} value={v} />)}</div>
            </Sheet>
          )}
        </div>
      </div>
    );
  }

  if (step === 'link') {
    return (
      <div className="aurora relative flex min-h-dvh flex-col px-6" style={{ paddingTop: 'calc(48px + var(--safe-top))', paddingBottom: 'calc(28px + var(--safe-bottom))' }}>
        <div className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col">
          <Logo />
          <h1 className="display mt-6 text-[30px] leading-[1.08]"><span className="font-light">Link this device to</span><br /><span className="font-extrabold">your Navras</span></h1>
          <p className="mt-2 text-[13.5px] text-[#6E675D]">On the device you already use: Settings → Your devices → Add a device. Scan its code with this device’s camera, or paste the code here.</p>
          <label className="mt-6 block"><span className="text-[12.5px] font-semibold text-[#6E675D]">Code or link</span><textarea className="field mt-1 min-h-[84px] text-[13px]" value={link} onChange={e => setLink(e.target.value)} placeholder="Paste here" /></label>
          {link.trim() && !parseLink(link) && <p className="mt-1 text-[12px] text-[#B4441C]">That doesn’t look like a Navras code. Copy it again from the other device.</p>}
          <div className="flex-1" />
          <Button full disabled={!parseLink(link)} onClick={() => { setLinking(true); setDemo(false); setStep('set'); }}>Continue <ArrowRight size={18} /></Button>
          <button onClick={() => setStep('intro')} className="mt-4 text-[13px] font-semibold text-slate-400">Back</button>
        </div>
      </div>
    );
  }

  if (step !== 'intro') {
    return (
      <div className="aurora relative flex min-h-dvh flex-col items-center px-6" style={{ paddingTop: 'calc(56px + var(--safe-top))' }}>
        <div className="relative z-10 flex flex-col items-center">
          <div className="mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-indigo-50 text-indigo-600"><Fingerprint size={28} /></div>
          <h1 className="text-[24px] font-bold tracking-[-0.03em]">{step === 'set' ? 'Create your passcode' : 'Confirm passcode'}</h1>
          <p className="mt-1.5 mb-10 max-w-[290px] text-center text-[13.5px] text-slate-500">
            {step === 'set' ? 'It encrypts everything on this phone. We never see it, and cannot reset it.' : 'Enter the same 4 digits again.'}
          </p>
          <Keypad
            error={err}
            busy={busy}
            onComplete={async code => {
              setErr(false);
              if (step === 'set') { setFirst(code); setStep('confirm'); return; }
              if (code !== first) { setErr(true); setStep('set'); setFirst(''); return; }
              setBusy(true);
              await createVault(code, demo);
              if (linking) {
                const e = await useStore.getState().joinSync(link, true);
                useStore.getState().toast(e ? `${e}. You can retry in Settings → Your devices.` : 'Linked — your data is here', e ? 'err' : 'ok');
              }
              const nm = sessionStorage.getItem('navras.newName');
              if (nm) { sessionStorage.removeItem('navras.newName'); await useStore.getState().update(d => { d.identity.fullName = nm; }); }
            }}
          />
          <button onClick={() => { setStep(linking ? 'link' : 'intro'); setFirst(''); }} className="mt-8 text-[13px] font-semibold text-slate-400">Back</button>
        </div>
      </div>
    );
  }

  return (
    <div className="aurora relative min-h-dvh overflow-hidden px-6" style={{ paddingTop: 'calc(40px + var(--safe-top))', paddingBottom: 'calc(28px + var(--safe-bottom))' }}>
      <div className="relative z-10 mx-auto flex min-h-[calc(100dvh-80px)] max-w-md flex-col">
        <div className="rise flex items-center gap-3">
          <Logo />
          <div>
            <div className="text-[20px] font-bold tracking-[-0.03em]">Navras</div>
            <div className="text-[12px] font-medium text-slate-500">Your life, in one private view</div>
          </div>
        </div>

        <div className="rise rise-1 mt-10">
          <h1 className="display text-[38px] leading-[1.04]">
            <span className="font-light">Every due, trip, fund and reminder.</span><br />
            <span className="font-extrabold">One calm morning screen.</span>
          </h1>
        </div>

        <div className="rise rise-2 mt-7 grid grid-cols-9 gap-1.5">
          {SECTIONS.filter(s => s.id !== 'today').map(s => {
            const Icon = s.icon;
            return (
              <div key={s.id} className="grid aspect-square place-items-center rounded-xl text-[#191714]" style={{ background: s.pastel }} title={s.label}>
                <Icon size={16} strokeWidth={1.7} />
              </div>
            );
          })}
        </div>

        <div className="rise rise-3 mt-7 space-y-3.5">
          {[
            { icon: ShieldCheck, t: 'Lives only on your phone', d: 'Encrypted with your passcode. Our server stores only data it cannot read.' },
            { icon: KeyRound, t: 'No passwords. No OTPs. No SMS.', d: 'Your email forwards only bills, statements and tickets. Login and OTP emails are deleted unread.' },
            { icon: Smartphone, t: 'All your inboxes, one view', d: 'Link any mix of Gmail, Outlook, Yahoo and iCloud accounts. You can see which inbox each item came from.' },
            { icon: Clock, t: 'About 100 hours a year back', d: 'The work people pay a personal assistant for (dues, renewals, trips, papers), done for you, free.' }
          ].map(({ icon: Icon, t, d }) => (
            <div key={t} className="flex gap-3">
              <div className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white shadow-sm"><Icon size={18} strokeWidth={1.7} /></div>
              <div>
                <div className="text-[14.5px] font-semibold">{t}</div>
                <div className="text-[12.5px] leading-snug text-slate-500">{d}</div>
              </div>
            </div>
          ))}
        </div>

        <div className="flex-1" />
        <div className="rise rise-4 mt-8 space-y-2.5">
          <Button full onClick={() => { setDemo(false); setStep('set'); }}>Get started <ArrowRight size={18} /></Button>
          <Button full variant="secondary" onClick={() => { setDemo(true); setStep('set'); }}><Sparkles size={17} /> Explore with sample data</Button>
          <button onClick={() => setStep('link')} className="block w-full pt-1 text-center text-[13px] font-semibold text-[#191714] underline">Already use Navras on another device? Link this one</button>
          <button onClick={() => { const t = window.prompt('Paste the Navras link someone sent you'); const p = t ? parseShareLink(t) : undefined; if (p) { sessionStorage.setItem('navras.pendingShare', JSON.stringify(p)); setNewHere(true); setStep('intro'); } else if (t) alert('That isn’t a Navras share link.'); }} className="block w-full text-center text-[13px] font-semibold text-[#6E675D] underline">Someone sent you a Navras link? Paste it</button>
          <p className="pt-1 text-center text-[11px] text-slate-400">Shows information only. No investment advice and no payments.</p>
        </div>
      </div>
    </div>
  );
}

export function Lock() {
  const [sosCard, setSosCard] = useState<SosCard | undefined>();
  useEffect(() => { readSosCard().then(setSosCard); }, []);
  const unlock = useStore(s => s.unlock);
  const wipe = useStore(s => s.wipe);
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [len, setLen] = useState(4);
  const [wait, setWait] = useState(lockoutLeft());
  useEffect(() => { passcodeLength().then(setLen); }, []);
  const unlockBio = useStore(s => s.unlockBio);
  const [bio, setBio] = useState(false);
  const [bioMsg, setBioMsg] = useState('');
  const tryBio = async () => {
    setBioMsg('');
    const r = await unlockBio();
    if (r === true) clearFails();
    else if (r !== 'cancelled') setBioMsg(r);
  };
  useEffect(() => {
    import('../lib/bio').then(async m => {
      if (await m.bioEnabled()) {
        setBio(true);
        // Android opens the fingerprint prompt straight away; iPhone needs the button tap.
        if (!/iPhone|iPad|iPod/.test(navigator.userAgent)) tryBio();
      }
    });
  }, []); // eslint-disable-line
  useEffect(() => { if (!wait) return; const t = setInterval(() => setWait(lockoutLeft()), 1000); return () => clearInterval(t); }, [wait > 0]); // eslint-disable-line
  return (
    <div className="aurora relative flex min-h-dvh flex-col items-center px-6" style={{ paddingTop: 'calc(64px + var(--safe-top))' }}>
      <div className="relative z-10 flex flex-col items-center">
        {sosCard && <div className="fixed top-0 right-0 z-20 p-4" style={{ paddingTop: 'calc(16px + var(--safe-top))' }}><SosButton compact card={sosCard} /></div>}
        <Logo size={56} />
        <h1 className="mt-5 text-[22px] font-bold tracking-[-0.03em]">Welcome back</h1>
        <p className="mt-1 mb-10 text-center text-[13.5px] text-slate-500">{pendingShare() ? 'Unlock to open what was shared with you' : 'Enter your passcode to unlock your data'}</p>
        {pendingShare() && !isStandalone() && <div className="-mt-6 mb-6 w-full max-w-sm"><OpenInApp share={pendingShare()!} /></div>}
        {bio && (
          <button onClick={tryBio} className="pressable mb-6 flex items-center gap-2 rounded-2xl bg-[#191714] px-5 py-3 text-[14px] font-semibold text-white">
            <Fingerprint size={18} /> Unlock with fingerprint / Face ID
          </button>
        )}
        {bioMsg && <div className="mb-4 max-w-[300px] text-center text-[12.5px] text-[#B4441C]">{bioMsg}</div>}
        {wait > 0 ? (
          <div className="mb-6 rounded-2xl bg-[#F3D9A4] px-4 py-3 text-center text-[13px] font-semibold">Too many wrong tries. Try again in {Math.ceil(wait / 1000)} s.</div>
        ) : null}
        <Keypad key={len} length={len} error={err} busy={busy || wait > 0} onComplete={async code => {
          if (lockoutLeft()) return;
          setBusy(true); setErr(false);
          const ok = await unlock(code);
          setBusy(false);
          if (ok) clearFails(); else { setErr(true); setWait(recordFail()); }
        }} />
        <button onClick={() => (confirmWipe ? wipe() : setConfirmWipe(true))} className="mt-10 text-[12.5px] font-semibold text-slate-400">
          {confirmWipe ? 'Tap again to erase this phone’s data and start over' : 'Forgot passcode?'}
        </button>
      </div>
    </div>
  );
}
