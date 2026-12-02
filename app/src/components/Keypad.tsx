import { useState } from 'react';
import clsx from 'clsx';
import { Delete } from 'lucide-react';

export function Keypad({ length = 4, onComplete, error, busy }: { length?: number; onComplete: (code: string) => void | Promise<void>; error?: boolean; busy?: boolean }) {
  const [code, setCode] = useState('');
  const press = async (k: string) => {
    if (busy) return;
    if (k === 'del') { setCode(c => c.slice(0, -1)); return; }
    const next = (code + k).slice(0, length);
    setCode(next);
    if (next.length === length) {
      await onComplete(next);
      setCode('');
    }
  };
  return (
    <div className="flex flex-col items-center">
      <div className={clsx('mb-10 flex gap-3.5', error && 'shake')}>
        {Array.from({ length }, (_, i) => (
          <div key={i} className={clsx('h-3.5 w-3.5 rounded-full transition-all duration-200', i < code.length ? 'scale-110 bg-indigo-600' : 'bg-slate-200', busy && 'animate-pulse')} />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-x-7 gap-y-4">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((k, i) =>
          k === '' ? <div key={i} /> : (
            <button key={i} onClick={() => press(k)} className="pressable grid h-[70px] w-[70px] place-items-center rounded-full bg-white text-[26px] font-medium text-slate-800 shadow-[0_0_0_1px_rgba(15,23,42,.05),0_6px_16px_-10px_rgba(15,23,42,.3)] active:bg-indigo-50" aria-label={k === 'del' ? 'Delete' : k}>
              {k === 'del' ? <Delete size={22} className="text-slate-500" /> : k}
            </button>
          )
        )}
      </div>
    </div>
  );
}
