import clsx from 'clsx';
import { Sun, CreditCard, TrendingUp, LayoutGrid, Plus } from 'lucide-react';
import { useStore, type Route } from '../lib/store';

const TABS: { route: Route['name']; label: string; icon: typeof Sun }[] = [
  { route: 'today', label: 'Today', icon: Sun },
  { route: 'money', label: 'Money', icon: CreditCard },
  { route: 'investments', label: 'Invest', icon: TrendingUp },
  { route: 'more', label: 'All', icon: LayoutGrid }
];

const ROOTS = new Set(['today', 'money', 'investments', 'more']);

export function TabBar({ onAdd }: { onAdd: () => void }) {
  const route = useStore(s => s.route);
  const pending = useStore(s => s.data.pending.length);
  const go = useStore(s => s.go);
  const activeRoot = ROOTS.has(route.name) ? route.name : 'more';

  const tab = (t: (typeof TABS)[number]) => {
    const active = activeRoot === t.route;
    const Icon = t.icon;
    return (
      <button key={t.route} onClick={() => useStore.setState({ route: { name: t.route } as Route, history: [] })} className="relative flex flex-1 flex-col items-center gap-0.5 py-1.5">
        <div className={clsx('relative grid h-8 w-12 place-items-center rounded-full transition-all', active ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400')}>
          <Icon size={20} strokeWidth={active ? 2.4 : 2} />
          {t.route === 'more' && pending > 0 && <span className="absolute -top-0.5 right-1.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white" />}
        </div>
        <span className={clsx('text-[10.5px] font-semibold', active ? 'text-indigo-600' : 'text-slate-400')}>{t.label}</span>
      </button>
    );
  };

  void go;
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 px-3" style={{ paddingBottom: 'calc(10px + max(var(--safe-bottom), 6px))' }}>
      <div className="glass mx-auto flex max-w-md items-center rounded-[26px] px-1.5 py-1 shadow-[0_10px_40px_-12px_rgba(15,23,42,.35)] ring-1 ring-slate-900/5">
        {TABS.slice(0, 2).map(tab)}
        <div className="flex flex-1 justify-center">
          <button onClick={onAdd} aria-label="Add" className="pressable grid h-12 w-12 -translate-y-0 place-items-center rounded-[18px] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,.8)]" style={{ background: 'linear-gradient(135deg,#6366F1,#8B5CF6 60%,#06B6D4)' }}>
            <Plus size={24} strokeWidth={2.5} />
          </button>
        </div>
        {TABS.slice(2).map(tab)}
      </div>
    </nav>
  );
}
