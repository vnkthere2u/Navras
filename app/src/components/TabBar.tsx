import clsx from 'clsx';
import { Home, CreditCard, NotebookPen, LayoutGrid, Plus } from 'lucide-react';
import { useStore, type Route } from '../lib/store';
import { isShown } from '../lib/sections';

const TABS: { route: Route['name']; label: string; icon: typeof Home }[] = [
  { route: 'today', label: 'Today', icon: Home },
  { route: 'money', label: 'Cards', icon: CreditCard },
  { route: 'notes', label: 'Notes', icon: NotebookPen },
  { route: 'more', label: 'All', icon: LayoutGrid }
];

const ROOTS = new Set(['today', 'money', 'notes', 'more']);

export function TabBar({ onAdd }: { onAdd: () => void }) {
  const route = useStore(s => s.route);
  const pending = useStore(s => s.data.pending.length);
  const data = useStore(s => s.data);
  // Cards / Notes tabs only for sections the user keeps on.
  const tabs = TABS.filter(t => t.route !== 'money' && t.route !== 'notes' ? true : isShown(data, t.route));
  const left = tabs.filter(t => t.route === 'today' || t.route === 'money');
  const right = tabs.filter(t => t.route === 'notes' || t.route === 'more');
  const activeRoot = ROOTS.has(route.name) ? route.name : 'more';

  const tab = (t: (typeof TABS)[number]) => {
    const active = activeRoot === t.route;
    const Icon = t.icon;
    return (
      <button key={t.route} aria-label={t.label} onClick={() => useStore.setState({ route: { name: t.route } as Route, history: [] })}
        className={clsx('pressable relative flex h-[54px] min-w-0 max-w-[64px] flex-1 flex-col items-center justify-center gap-0.5 rounded-[19px] transition-colors', active ? 'bg-[#191714] text-white' : 'text-[#191714]')}>
        <Icon size={20} strokeWidth={active ? 2 : 1.7} />
        <span className={clsx('max-w-full truncate text-[9.5px] font-semibold', active ? 'text-white/80' : 'text-[#6E675D]')}>{t.label}</span>
        {t.route === 'more' && pending > 0 && <span className="absolute top-2 right-2.5 h-2 w-2 rounded-full bg-[#B4441C] ring-2 ring-white" />}
      </button>
    );
  };

  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 flex justify-center px-3" style={{ paddingBottom: 'calc(12px + max(var(--safe-bottom), 6px))' }}>
      <div className="glass flex w-full max-w-[340px] items-center justify-between gap-1 rounded-[28px] p-2 shadow-[0_18px_40px_-18px_rgba(60,30,20,.45)] ring-1 ring-[#191714]/5">
        {left.map(tab)}
        <button onClick={onAdd} aria-label="Add" className="pressable grid aspect-square h-[54px] max-h-[54px] min-w-0 flex-1 max-w-[54px] place-items-center rounded-full bg-[#F3D9A4] text-[#191714] ring-1 ring-[#191714]/10">
          <Plus size={24} strokeWidth={2} />
        </button>
        {right.map(tab)}
      </div>
    </nav>
  );
}
