import clsx from 'clsx';
import { ChevronRight, Mail, Inbox, Settings as SettingsIcon, ShieldCheck, UserRound } from 'lucide-react';
import { useStore } from '../lib/store';
import { SECTIONS, SUBTEXT } from '../lib/sections';
import { snapshot, buildTimeline } from '../lib/timeline';
import { inr } from '../lib/format';
import { Screen, SectionTitle } from '../components/ui';
import { Art } from '../components/Art';

export function More() {
  const data = useStore(s => s.data);
  const go = useStore(s => s.go);
  const snap = snapshot(data);
  const upcoming = buildTimeline(data, 30);
  const stat: Record<string, string> = {
    today: `${upcoming.filter(x => x.date === new Date().toISOString().slice(0, 10)).length} today`,
    money: inr(snap.cardOutstanding, { compact: true }),
    investments: inr(snap.value, { compact: true }),
    bills: `${data.bills.filter(b => !b.paid).length} due`,
    subscriptions: `${inr(snap.subsMonthly)}/mo`,
    travel: `${data.trips.filter(t => t.start.slice(0, 10) >= new Date().toISOString().slice(0, 10)).length} upcoming`,
    health: `${data.medicines.length} medicines`,
    people: `${data.people.length} people`,
    notes: `${data.notes.length} notes`,
    orders: `${(data.orders ?? []).filter(o => !['delivered', 'cancelled', 'returned', 'refunded'].includes(o.status)).length} on the way`
  };
  const system = [
    { icon: UserRound, label: 'Profile', detail: 'Gender, age, meal times, SOS contacts', route: 'profile', color: '#F2DED5' },
    { icon: Mail, label: 'Inboxes', detail: `${data.mailboxes.length} linked`, route: 'mailboxes', color: '#C9D9EE' },
    { icon: Inbox, label: 'Review new senders', detail: data.pending.length ? `${data.pending.length} waiting` : 'All caught up', route: 'inbox', color: '#F3D9A4' },
    { icon: ShieldCheck, label: 'Privacy centre', detail: 'What is stored, and what was blocked', route: 'privacy', color: '#CBE4DD' },
    { icon: SettingsIcon, label: 'Settings', detail: 'Reminders, statement passwords, backup', route: 'settings', color: '#DCD6F7' }
  ] as const;

  return (
    <Screen lead="Everything," title="in one place" back={false}>
      <div className="grid grid-cols-3 gap-2">
        {SECTIONS.filter(s => s.id !== 'today').map((s, i) => (
          <button key={s.id} onClick={() => go({ name: s.id } as any)} className={clsx('pressable rise relative flex min-h-[118px] min-w-0 flex-col overflow-hidden rounded-[24px] p-3 text-left', `rise-${Math.min(6, i + 1)}`)} style={{ background: s.pastel }}>
            <div className="display truncate text-[14px] font-bold">{s.label}</div>
            {SUBTEXT[s.id] && <div className="text-[10.5px] leading-tight font-semibold text-[#191714]/70">{SUBTEXT[s.id]}</div>}
            <div className="num line-clamp-2 text-[11px] font-medium text-[#191714]/65">{stat[s.id]}</div>
            <div className="mt-auto flex justify-end"><Art name={s.art} size={40} /></div>
          </button>
        ))}
      </div>
      <SectionTitle>Setup & privacy</SectionTitle>
      <div className="card overflow-hidden">
        {system.map((x, i) => {
          const Icon = x.icon;
          return (
            <button key={x.route} onClick={() => go({ name: x.route } as any)} className={clsx('pressable flex w-full items-center gap-3 px-4 py-3.5 text-left active:bg-slate-50', i && 'border-t border-slate-100')}>
              <div className="grid h-10 w-10 place-items-center rounded-2xl text-[#191714]" style={{ background: x.color }}><Icon size={18} strokeWidth={1.7} /></div>
              <div className="flex-1"><div className="text-[14.5px] font-semibold">{x.label}</div><div className="text-[12px] text-slate-500">{x.detail}</div></div>
              {x.route === 'inbox' && data.pending.length > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[#B4441C] px-1.5 text-[11px] font-bold text-white">{data.pending.length}</span>}
              <ChevronRight size={17} className="text-slate-300" />
            </button>
          );
        })}
      </div>
    </Screen>
  );
}
