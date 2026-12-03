import { useState, type ReactNode } from 'react';
import { ChevronDown, Smartphone } from 'lucide-react';

export const isIOS = () => typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && 'ontouchend' in document));

/** Android / iPhone instructions as two collapsible sections; the phone you're on opens by itself. */
export function PlatformGuide({ android, ios, title }: { android: ReactNode; ios: ReactNode; title?: string }) {
  const [open, setOpen] = useState<'android' | 'ios' | null>(isIOS() ? 'ios' : 'android');
  const Sec = ({ id, label, children }: { id: 'android' | 'ios'; label: string; children: ReactNode }) => (
    <div className="rounded-2xl bg-[#191714]/[.035]">
      <button onClick={() => setOpen(open === id ? null : id)} className="flex w-full items-center gap-2 px-3.5 py-3 text-left text-[13.5px] font-bold">
        <Smartphone size={15} strokeWidth={1.8} /> <span className="flex-1">{label}</span>
        <ChevronDown size={16} className={`transition-transform ${open === id ? 'rotate-180' : ''}`} />
      </button>
      {open === id && <div className="px-3.5 pb-3.5 text-[12.5px] leading-relaxed text-[#3d352f]">{children}</div>}
    </div>
  );
  return (
    <div className="space-y-2">
      {title && <div className="text-[13px] font-bold">{title}</div>}
      <Sec id="android" label="Android">{android}</Sec>
      <Sec id="ios" label="iPhone">{ios}</Sec>
    </div>
  );
}

export const Steps = ({ items }: { items: ReactNode[] }) => <ol className="list-decimal space-y-1 pl-4">{items.map((x, i) => <li key={i}>{x}</li>)}</ol>;
