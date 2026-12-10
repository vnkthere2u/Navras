// Note text with lists: an editor with Checklist / Bullets / Numbers buttons (Enter continues the
// list), and a view where checklist items are ticked with a tap.
import { useLayoutEffect, useRef } from 'react';
import clsx from 'clsx';
import { ListChecks, List, ListOrdered, Check } from 'lucide-react';
import { parseBody, formatLines, continueList, type ListKind } from '../lib/checklist';

export function NoteBodyField({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<[number, number] | null>(null);
  useLayoutEffect(() => {
    const el = ref.current, c = caret.current;
    if (el && c) { el.setSelectionRange(c[0], c[1]); caret.current = null; }
  }, [value]);
  const apply = (kind: ListKind) => {
    const el = ref.current;
    const s = el?.selectionStart ?? value.length, e = el?.selectionEnd ?? value.length;
    const r = formatLines(value, s, e, kind);
    caret.current = [r.selStart, r.selEnd];
    onChange(r.text);
    el?.focus();
  };
  const tools: [ListKind, typeof List, string][] = [['check', ListChecks, 'Checklist'], ['bullet', List, 'Bullets'], ['number', ListOrdered, 'Numbers']];
  return (
    <div>
      <div className="mb-1.5 flex gap-1.5">
        {tools.map(([k, Icon, label]) => (
          <button key={k} type="button" onMouseDown={e => e.preventDefault()} onClick={() => apply(k)}
            className="pressable flex h-9 items-center gap-1.5 rounded-xl bg-[#191714]/[.05] px-2.5 text-[12.5px] font-semibold text-[#3d352f]">
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>
      <textarea ref={ref} className={clsx('field min-h-[110px] leading-relaxed', className)} value={value} placeholder={placeholder}
        onChange={e => {
          const t = e.target.value, at = e.target.selectionStart;
          // A newline typed after a list item continues (or ends) the list. Works with any keyboard.
          const r = t.length === value.length + 1 ? continueList(t, at) : undefined;
          if (r) { caret.current = [r.caret, r.caret]; onChange(r.text); } else onChange(t);
        }} />
    </div>
  );
}

export function NoteBodyView({ body, onToggle, className }: { body: string; onToggle?: (lineIndex: number) => void; className?: string }) {
  const lines = parseBody(body);
  return (
    <div className={clsx('space-y-1 text-[14px] leading-relaxed text-slate-700', className)}>
      {lines.map(l => {
        const pad = { paddingLeft: `${Math.min(6, l.indent.length) * 6}px` };
        if (l.kind === 'check') return (
          <button key={l.index} type="button" disabled={!onToggle} onClick={() => onToggle?.(l.index)} style={pad}
            className="flex w-full items-start gap-2.5 text-left disabled:cursor-default">
            <span className={clsx('mt-[3px] grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[6px] border-[1.5px]', l.checked ? 'border-[#2F6B2A] bg-[#2F6B2A] text-white' : 'border-[#9A9184] bg-white')}>{l.checked && <Check size={12} strokeWidth={3} />}</span>
            <span className={clsx('min-w-0 flex-1 break-words', l.checked && 'text-[#9A9184] line-through')}>{l.text || ' '}</span>
          </button>
        );
        if (l.kind === 'bullet' || l.kind === 'number') return (
          <div key={l.index} className="flex items-start gap-2" style={pad}>
            <span className="w-[18px] shrink-0 text-right font-semibold text-[#6E675D]">{l.kind === 'bullet' ? '•' : `${l.n}.`}</span>
            <span className="min-w-0 flex-1 break-words">{l.text}</span>
          </div>
        );
        return <p key={l.index} className="min-h-[1em] whitespace-pre-wrap break-words">{l.text}</p>;
      })}
    </div>
  );
}
