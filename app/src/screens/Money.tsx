import { useState } from 'react';
import { CheckCircle2, CreditCard as CardIcon } from 'lucide-react';
import { useStore } from '../lib/store';
import { section } from '../lib/sections';
import { daysUntil, relDay, shortDate } from '../lib/format';
import { fmtMoney, addTotal, type Totals } from '../lib/money';
import { Screen, Pill, SectionTitle, Empty, Button, dueTone, StatTile, Ledger, LedgerRow, SampleTag } from '../components/ui';
import { DetailSheet } from '../components/Detail';
import { Amt, TotalAmt } from '../components/Amt';
import type { Card as CardT } from '../lib/types';
import { takeFocus } from '../lib/search';

export function Money() {
  const cards = useStore(s => s.data.cards);
  const update = useStore(s => s.update);
  const [open, setOpen] = useState<CardT | null>(() => takeFocus(useStore.getState().data.cards));
  const meta = section('money');
  const unpaid = cards.filter(c => !c.paid);
  const owed = unpaid.reduce((t, c) => addTotal(t, c.outstanding, c.currency), {} as Totals);
  const mins = unpaid.reduce((t, c) => addTotal(t, c.minDue, c.currency), {} as Totals);
  const nextDue = unpaid.filter(c => c.dueDate).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!))[0];
  const sorted = [...cards].sort((a, b) => Number(!!a.paid) - Number(!!b.paid) || (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'));

  return (
    <Screen lead="Cards and" title="what you owe" accent={meta} back={false}>
      {cards.length === 0 ? (
        <Empty icon={<CardIcon size={26} />} title="No cards yet" body="Card statements forwarded from any of your inboxes will show up here automatically." />
      ) : (
        <>
          <div className="grid grid-cols-[1.3fr_1fr] gap-2">
            <StatTile big label="Outstanding" value={<TotalAmt totals={owed} />} sub={`minimum ${Object.entries(mins).map(([c, v]) => fmtMoney(v, c)).join(' + ') || fmtMoney(0)}`} bg={meta.pastel} />
            <StatTile big label="Next due" value={nextDue ? shortDate(nextDue.dueDate) : '—'} sub={nextDue ? `${nextDue.institution.replace(/ Bank( Cards)?$/, '')}${nextDue.last4 ? ' ··' + nextDue.last4 : ''} · ${relDay(nextDue.dueDate).toLowerCase()}` : 'nothing due'} bg="#EAD67F" />
          </div>
          <SectionTitle action={<span>Outstanding</span>}>{cards.length} cards · due first</SectionTitle>
          <Ledger>
            {sorted.map(c => {
              const days = daysUntil(c.dueDate);
              return (
                <LedgerRow key={c.id} onClick={() => setOpen(c)} name={<>{c.institution} <span className="text-[#6E675D]">··{c.last4 ?? '••••'}</span></>}
                  detail={c.paid ? <span className="!text-[#2F6B2A]">paid</span> : <>{days != null && days < 0 ? <span className="!text-[#B4441C]">overdue</span> : <span className={days != null && days <= 3 ? '!text-[#B4441C]' : undefined}>due {relDay(c.dueDate).toLowerCase()}</span>} · min {fmtMoney(c.minDue, c.currency)}</>}
                  tag={c.source.sample ? <SampleTag /> : undefined}
                  amount={<Amt amount={c.outstanding} currency={c.currency} />} amountClass={c.paid ? 'text-[#6E675D] line-through' : undefined} />
              );
            })}
          </Ledger>
        </>
      )}
      {open && (
        <DetailSheet
          open onClose={() => setOpen(null)} title={`${open.institution} ••${open.last4 ?? ''}`}
          rows={[
            ['Outstanding', <Amt inline amount={open.outstanding} currency={open.currency} />], ['Minimum due', <Amt inline amount={open.minDue} currency={open.currency} />],
            ['Due date', <span>{shortDate(open.dueDate)} <Pill tone={dueTone(daysUntil(open.dueDate)) as any}>{relDay(open.dueDate)}</Pill></span>],
            ['Statement date', shortDate(open.statementDate)]
          ]}
          source={open.source}
          move={{ type: 'card', id: open.id, current: 'money' }}
          actions={<Button full variant={open.paid ? 'secondary' : 'primary'} onClick={() => { update(d => { const c = d.cards.find(x => x.id === open.id)!; c.paid = !c.paid; }); setOpen(null); }}>
            <CheckCircle2 size={17} /> {open.paid ? 'Mark as unpaid' : 'Mark as paid'}
          </Button>}
          onDelete={() => update(d => { d.cards = d.cards.filter(x => x.id !== open.id); })}
        />
      )}
      <p className="px-3 pt-1 text-center text-[11.5px] text-[#6E675D]">Navras only shows your dues. Pay from your bank or card app as usual.</p>
    </Screen>
  );
}
