import { useState } from 'react';
import clsx from 'clsx';
import { Check } from 'lucide-react';
import { useStore } from '../lib/store';
import { OPTIONAL_SECTIONS, SUBTEXT } from '../lib/sections';
import type { SectionId } from '../lib/types';
import { Art } from './Art';

/** The 9 sections as on/off tiles. `hidden` is the list switched off; at least one stays on. */
export function SectionToggles({ hidden, onChange }: { hidden: SectionId[]; onChange: (hidden: SectionId[]) => void }) {
  const on = OPTIONAL_SECTIONS.length - hidden.length;
  return (
    <div className="grid grid-cols-3 gap-2">
      {OPTIONAL_SECTIONS.map(s => {
        const shown = !hidden.includes(s.id);
        return (
          <button key={s.id} type="button" role="checkbox" aria-checked={shown} aria-label={s.label}
            onClick={() => (shown ? on > 1 && onChange([...hidden, s.id]) : onChange(hidden.filter(x => x !== s.id)))}
            className={clsx('pressable relative flex min-h-[92px] min-w-0 flex-col overflow-hidden rounded-[20px] p-2.5 text-left ring-2 transition', shown ? 'ring-[#191714]' : 'opacity-45 ring-transparent')}
            style={{ background: s.pastel }}>
            <span className={clsx('absolute top-2 right-2 grid h-5 w-5 place-items-center rounded-full border-[1.6px] border-[#191714]', shown && 'bg-[#191714] text-white')}>{shown && <Check size={12} strokeWidth={3} />}</span>
            <span className="display line-clamp-2 pr-5 text-[13px] leading-tight font-bold break-words">{s.label}</span>
            <span className="line-clamp-2 text-[10.5px] leading-tight font-semibold text-[#191714]/70">{SUBTEXT[s.id] ?? s.blurb}</span>
            <span className="mt-auto flex justify-end"><Art name={s.art} size={30} /></span>
          </button>
        );
      })}
    </div>
  );
}

/** Shown once, right after the passcode is created. */
export function SectionPicker() {
  const update = useStore(s => s.update);
  const [hidden, setHidden] = useState<SectionId[]>([]);
  const save = (h: SectionId[]) => update(d => { d.settings.hiddenSections = h; d.settings.sectionsPicked = true; });
  return (
    <div className="fixed inset-0 z-[80] overflow-y-auto bg-[#F6F1EC]" style={{ paddingTop: 'calc(24px + var(--safe-top))', paddingBottom: 'calc(24px + var(--safe-bottom))' }}>
      <div className="mx-auto max-w-lg px-5">
        <div className="kicker">Your Navras</div>
        <h1 className="display mt-1 text-[28px] leading-tight font-extrabold">What should Navras look after?</h1>
        <p className="mt-1.5 text-[13.5px] text-[#6E675D]">Keep what you use. Change it any time in Settings.</p>
        <div className="mt-5"><SectionToggles hidden={hidden} onChange={setHidden} /></div>
        <button onClick={() => save(hidden)} className="pressable mt-5 h-12 w-full rounded-2xl bg-[#191714] text-[15px] font-bold text-white">
          Continue with {OPTIONAL_SECTIONS.length - hidden.length} of {OPTIONAL_SECTIONS.length}
        </button>
        {hidden.length > 0 && <button onClick={() => setHidden([])} className="mt-3 block w-full text-center text-[13px] font-semibold text-[#6E675D]">Keep all</button>}
      </div>
    </div>
  );
}
