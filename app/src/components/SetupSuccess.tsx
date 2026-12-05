import { useEffect, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';

export interface SetupSuccessInfo { label: string; address: string; first: boolean }
const SHOW_MS = 10_000;

/** "Setup successful" box: stays until closed or for 10 seconds, whichever comes first. */
export function SetupSuccess({ info, onClose }: { info: SetupSuccessInfo; onClose: () => void }) {
  const [go, setGo] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setGo(true));
    const t = setTimeout(onClose, SHOW_MS);
    return () => { cancelAnimationFrame(raf); clearTimeout(t); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-[#191714]/45 p-5" onClick={onClose} role="dialog" aria-label="Setup successful">
      <div className="rise relative w-full max-w-sm overflow-hidden rounded-[26px] bg-white p-6 text-center shadow-[0_24px_60px_-20px_rgba(0,0,0,.5)]" onClick={e => e.stopPropagation()}>
        <button onClick={onClose} aria-label="Close" className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-full bg-[#191714]/[.06]"><X size={16} /></button>
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[#2F6B2A]/10 text-[#2F6B2A]"><CheckCircle2 size={30} /></div>
        <div className="mt-3 text-[19px] font-bold tracking-[-0.02em]">Setup successful</div>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#6E675D]"><b className="text-[#191714]">{info.label}</b> ({info.address}) is connected. New bills, statements and bookings will appear here as they arrive.</p>
        {info.first && <p className="mt-2 text-[12.5px] text-[#6E675D]">Next: a 1-minute tour of the app.</p>}
        <button onClick={onClose} className="pressable mt-5 w-full rounded-2xl bg-[#191714] py-3 text-[14px] font-semibold text-white">{info.first ? 'Start the tour' : 'Close'}</button>
        <div className="absolute inset-x-0 bottom-0 h-1 bg-[#191714]/[.06]"><div className="h-full bg-[#2F6B2A]" style={{ width: go ? '0%' : '100%', transition: `width ${SHOW_MS}ms linear` }} /></div>
      </div>
    </div>
  );
}
