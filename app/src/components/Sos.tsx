import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Phone, MessageSquare, MapPin, Volume2, VolumeX, X, Siren, UserPlus } from 'lucide-react';
import { useStore } from '../lib/store';
import { ageOn, todayIso } from '../lib/format';
import { whatsappLink } from '../lib/wishes';

export function ageOf(dob?: string): number | undefined {
  if (!dob) return undefined;
  const t = todayIso();
  let a = ageOn(dob, t);
  if (a != null && t.slice(5) < dob.slice(5)) a -= 1;
  return a;
}

export function useSos() {
  const dob = useStore(s => s.data.identity.dob);
  const enabled = useStore(s => s.data.settings.sosEnabled);
  const age = ageOf(dob);
  const senior = age != null && age >= 60;
  return { visible: senior || !!enabled, senior, age };
}

const tel = (p: string) => p.replace(/[^\d+]/g, '');

/** Big home-screen button. Hold for 2 seconds to trigger (prevents pocket presses). */
export function SosButton({ compact, card }: { compact?: boolean; card?: { name?: string; contacts: { name: string; phone: string }[] } }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} className={compact
        ? 'pressable grid h-10 min-w-10 place-items-center rounded-full bg-red-600 px-3 text-[12px] font-black tracking-wider text-white shadow-[0_6px_16px_-6px_rgba(220,38,38,.9)]'
        : 'pressable flex w-full items-center gap-3 rounded-[22px] bg-red-600 p-4 text-left text-white shadow-[0_16px_30px_-14px_rgba(220,38,38,.9)]'} aria-label="SOS">
        {compact ? 'SOS' : (<>
          <div className="grid h-12 w-12 place-items-center rounded-full bg-white/20"><Siren size={24} /></div>
          <div className="flex-1"><div className="text-[18px] font-black tracking-wide">SOS</div><div className="text-[12px] text-white/85">Tap, then hold to alert your emergency contacts</div></div>
        </>)}
      </button>
      {open && <SosOverlay onClose={() => setOpen(false)} card={card} />}
    </>
  );
}

function SosOverlay({ onClose, card }: { onClose: () => void; card?: { name?: string; contacts: { name: string; phone: string }[] } }) {
  const sosStore = useStore(s => s.data.sos);
  const nameStore = useStore(s => s.data.identity.fullName);
  const sos = card ? { contacts: card.contacts.map((c, i) => ({ ...c, id: String(i) })) } : sosStore;
  const name = card ? card.name : nameStore;
  const go = useStore(s => s.go);
  const update = useStore(s => s.update);
  const contacts = sos?.contacts ?? [];
  const [progress, setProgress] = useState(0);
  const [fired, setFired] = useState(false);
  const [loc, setLoc] = useState<string>('');
  const [siren, setSiren] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const audio = useRef<{ ctx: AudioContext; osc: OscillatorNode; lfo: OscillatorNode } | null>(null);

  const locRef = useRef('');
  const message = () => { const l = loc || locRef.current; return `🆘 SOS from ${name?.split(' ')[0] ?? 'me'}: I need help urgently.${l ? ` My location: ${l}` : ''} (sent from Navras)`; };
  // Start finding the location as soon as SOS opens, so it is ready when the alert fires.
  useEffect(() => {
    navigator.geolocation?.getCurrentPosition(
      p => { locRef.current = `https://maps.google.com/?q=${p.coords.latitude.toFixed(5)},${p.coords.longitude.toFixed(5)}`; setLoc(locRef.current); },
      () => {}, { enableHighAccuracy: true, timeout: 8000, maximumAge: 120000 }
    );
  }, []);

  const start = () => {
    const t0 = Date.now();
    timer.current = window.setInterval(() => {
      const p = Math.min(1, (Date.now() - t0) / 2000);
      setProgress(p);
      if (p >= 1) { window.clearInterval(timer.current); trigger(); }
    }, 30);
  };
  const cancel = () => { window.clearInterval(timer.current); if (!fired) setProgress(0); };

  const trigger = () => {
    setFired(true);
    navigator.vibrate?.([500, 200, 500]);
    // Fire every channel at once, while the press still counts as the user's action:
    // WhatsApp to the first contact, the SMS to everyone, then the phone call.
    if (contacts.length) {
      const msg = message();
      const first = contacts[0];
      try { window.open(whatsappLink(msg, first.phone), '_blank', 'noopener'); } catch { /* blocked — buttons below */ }
      try {
        const f = document.createElement('iframe');
        f.style.display = 'none';
        f.src = `sms:${contacts.map(c => tel(c.phone)).join(',')}?body=${encodeURIComponent(msg)}`;
        document.body.appendChild(f);
        setTimeout(() => f.remove(), 4000);
      } catch { /* ignore */ }
      setTimeout(() => { window.location.href = `tel:${tel(first.phone)}`; }, 700);
    }
    if (!card) update(d => { d.sos = { ...(d.sos ?? { contacts: [] }), lastUsed: new Date().toISOString() }; });
    navigator.geolocation?.getCurrentPosition(
      p => setLoc(`https://maps.google.com/?q=${p.coords.latitude.toFixed(5)},${p.coords.longitude.toFixed(5)}`),
      () => setLoc(''), { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  };

  const toggleSiren = () => {
    if (audio.current) { audio.current.osc.stop(); audio.current.lfo.stop(); audio.current.ctx.close(); audio.current = null; setSiren(false); return; }
    const ctx = new AudioContext();
    const osc = ctx.createOscillator(); const lfo = ctx.createOscillator(); const lfoGain = ctx.createGain(); const gain = ctx.createGain();
    osc.type = 'sawtooth'; osc.frequency.value = 900; lfo.frequency.value = 2; lfoGain.gain.value = 350; gain.gain.value = 0.9;
    lfo.connect(lfoGain).connect(osc.frequency); osc.connect(gain).connect(ctx.destination); osc.start(); lfo.start();
    audio.current = { ctx, osc, lfo }; setSiren(true);
  };
  useEffect(() => () => { window.clearInterval(timer.current); if (audio.current) { audio.current.osc.stop(); audio.current.ctx.close(); } }, []);

  const smsAll = `sms:${contacts.map(c => tel(c.phone)).join(',')}?body=${encodeURIComponent(message())}`;

  return createPortal(
    <div className="fixed inset-0 z-[90] flex flex-col bg-red-700 text-white" style={{ paddingTop: 'calc(16px + var(--safe-top))', paddingBottom: 'calc(20px + var(--safe-bottom))' }}>
      <div className="flex items-center justify-between px-5">
        <div className="text-[13px] font-bold tracking-widest uppercase">Emergency</div>
        <button onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full bg-white/15" aria-label="Close"><X size={20} /></button>
      </div>
      {contacts.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
          <UserPlus size={40} />
          <div className="mt-4 text-[20px] font-bold">Add your SOS contacts first</div>
          <p className="mt-2 text-[14px] text-white/85">Choose family members or friends to alert in an emergency.</p>
          {!card && <button onClick={() => { onClose(); go({ name: 'profile' }); }} className="mt-6 rounded-2xl bg-white px-6 py-3 text-[15px] font-bold text-red-700">Set up contacts</button>}
          <a href="tel:112" className="mt-4 text-[14px] font-semibold underline">Or call 112 (emergency)</a>
        </div>
      ) : !fired ? (
        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center select-none">
          <button
            onPointerDown={start} onPointerUp={cancel} onPointerLeave={cancel} onContextMenu={e => e.preventDefault()}
            className="relative grid h-56 w-56 place-items-center rounded-full bg-white text-red-700 shadow-[0_0_0_18px_rgba(255,255,255,.15),0_0_0_40px_rgba(255,255,255,.08)]"
            style={{ touchAction: 'none' }} aria-label="Hold to send SOS">
            <svg className="absolute inset-0 -rotate-90" viewBox="0 0 100 100"><circle cx="50" cy="50" r="47" fill="none" stroke="#DC2626" strokeWidth="5" strokeDasharray={295} strokeDashoffset={295 * (1 - progress)} strokeLinecap="round" /></svg>
            <div><div className="text-[44px] font-black tracking-wider">SOS</div><div className="text-[13px] font-semibold">Hold 2 seconds</div></div>
          </button>
          <p className="mt-10 text-[14px] text-white/85">Calls {contacts[0].name.split(' ')[0]} and opens WhatsApp and SMS to {contacts.map(c => c.name.split(' ')[0]).join(', ')} with your location, all at once.</p>
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-5 pt-4">
          <div className="text-[26px] leading-tight font-black">Alert started</div>
          <div className="text-[13px] text-white/85">Calling {contacts[0].name}, with WhatsApp and SMS ready. If any didn’t open, tap it below.</div>
          <div className="flex items-center gap-2 text-[13px] text-white/85"><MapPin size={15} />{loc ? 'Location attached' : 'Getting your location… (allow location if asked)'}</div>
          <a href={smsAll} className="flex items-center gap-3 rounded-2xl bg-white p-4 text-red-700"><MessageSquare size={24} /><div className="flex-1"><div className="text-[17px] font-bold">Text all {contacts.length} contacts</div><div className="text-[12px] text-red-700/70">Message is ready, just press Send</div></div></a>
          <a href={`tel:${tel(contacts[0].phone)}`} className="flex items-center gap-3 rounded-2xl bg-white p-4 text-red-700"><Phone size={24} /><div className="flex-1"><div className="text-[17px] font-bold">Call {contacts[0].name}</div><div className="text-[12px] text-red-700/70">{contacts[0].phone}</div></div></a>
          {contacts.slice(1).map(c => <a key={c.id} href={`tel:${tel(c.phone)}`} className="flex items-center gap-3 rounded-2xl bg-white/15 p-3.5"><Phone size={20} /><span className="flex-1 text-[15px] font-semibold">Call {c.name}</span></a>)}
          <div className="grid grid-cols-2 gap-3">
            {contacts.map(c => <a key={c.id} href={whatsappLink(message(), c.phone)} target="_blank" rel="noreferrer" className="rounded-2xl bg-[#25D366] p-3 text-center text-[13.5px] font-bold">WhatsApp {c.name.split(' ')[0]}</a>)}
          </div>
          <button onClick={toggleSiren} className="flex items-center justify-center gap-2 rounded-2xl bg-black/25 p-3.5 text-[15px] font-bold">{siren ? <VolumeX size={20} /> : <Volume2 size={20} />}{siren ? 'Stop siren' : 'Sound loud siren'}</button>
          <a href="tel:112" className="rounded-2xl border-2 border-white/60 p-3.5 text-center text-[15px] font-bold">Call 112 · National emergency</a>
        </div>
      )}
    </div>,
    document.body
  );
}
