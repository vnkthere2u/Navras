import clsx from 'clsx';
import { ChevronRight, Mail, Inbox, Settings as SettingsIcon, ShieldCheck, FlaskConical, UserRound } from 'lucide-react';
import { useStore } from '../lib/store';
import { SECTIONS } from '../lib/sections';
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
    { icon: UserRound, label: 'Profile', detail: 'Gender, age, meal times, SOS contacts', route: 'profile', color: '#0F172A' },
    { icon: Mail, label: 'Inboxes', detail: `${data.mailboxes.length} linked`, route: 'mailboxes', color: '#4F46E5' },
    { icon: Inbox, label: 'Review new senders', detail: data.pending.length ? `${data.pending.length} waiting` : 'All caught up', route: 'inbox', color: '#E11D48' },
    { icon: ShieldCheck, label: 'Privacy centre', detail: 'What is stored, and what was blocked', route: 'privacy', color: '#059669' },
    { icon: FlaskConical, label: 'Test lab', detail: 'Try sample emails & import files', route: 'lab', color: '#7C3AED' },
    { icon: SettingsIcon, label: 'Settings', detail: 'Relay, statement passwords, backup', route: 'settings', color: '#475569' }
  ] as const;

  return (
    <Screen lead="Everything," title="in one place" back={false}>
      <div className="grid grid-cols-3 gap-2">
        {SECTIONS.map((s, i) => (
          <button key={s.id} onClick={() => go({ name: s.id } as any)} className={clsx('pressable rise relative h-[118px] overflow-hidden rounded-[24px] p-3 text-left', `rise-${Math.min(6, i + 1)}`)} style={{ background: s.pastel }}>
            <div className="display text-[14px] font-bold">{s.label}</div>
            <div className="num truncate text-[11px] font-medium text-[#191714]/65">{stat[s.id]}</div>
            <Art name={s.art} size={44} className="absolute right-2 bottom-2" />
          </button>
        ))}
      </div>
      <SectionTitle>Setup & privacy</SectionTitle>
      <div className="card overflow-hidden">
        {system.map((x, i) => {
          const Icon = x.icon;
          return (
            <button key={x.route} onClick={() => go({ name: x.route } as any)} className={clsx('pressable flex w-full items-center gap-3 px-4 py-3.5 text-left active:bg-slate-50', i && 'border-t border-slate-100')}>
              <div className="grid h-9 w-9 place-items-center rounded-xl text-white" style={{ background: x.color }}><Icon size={17} /></div>
              <div className="flex-1"><div className="text-[14.5px] font-semibold">{x.label}</div><div className="text-[12px] text-slate-500">{x.detail}</div></div>
              {x.route === 'inbox' && data.pending.length > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-rose-500 px-1.5 text-[11px] font-bold text-white">{data.pending.length}</span>}
              <ChevronRight size={17} className="text-slate-300" />
            </button>
          );
        })}
      </div>
    </Screen>
  );
}
