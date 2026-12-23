import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { Check, X, Inbox as InboxIcon, Lock, KeyRound, Loader2, AlertCircle, ChevronDown, Info } from 'lucide-react';
import { useStore } from '../lib/store';
import { section } from '../lib/sections';
import { senderDomain, senderName } from '../lib/ingest/extract';
import { rereadAs } from '../lib/convert';
import { fmtMoney } from '../lib/money';
import { useApproxInr } from '../components/Amt';
import { Screen, Card, IconTile, Pill, Empty, SourceChip, Segmented, CopyButton } from '../components/ui';
import { relDay, longDate } from '../lib/format';
import type { PendingItem, SectionId } from '../lib/types';

const CHOICES: SectionId[] = ['orders', 'money', 'bills', 'subscriptions', 'travel', 'health', 'notes'];
const CURRENCIES = ['INR', 'USD', 'AED', 'EUR', 'GBP', 'SGD', 'SAR', 'QAR', 'AUD', 'CAD'];

export function Inbox() {
  const pending = useStore(s => s.data.pending);
  const ignoredCount = useStore(s => (s.data.ignored?.length ?? 0) + s.data.senders.length);
  const [tab, setTab] = useState<'review' | 'ignored'>('review');
  const locked = pending.filter(p => p.locked);
  const rest = pending.filter(p => !p.locked);
  const bySender = new Map<string, PendingItem[]>();
  for (const p of rest) {
    const k = p.source.channel === 'email' ? senderDomain(p.source.sender) : p.source.sender ?? 'file';
    bySender.set(k, [...(bySender.get(k) ?? []), p]);
  }

  return (
    <Screen lead="New things to" title="review" subtitle="Only what Navras couldn’t file on its own.">
      <Segmented value={tab} onChange={setTab} options={[{ value: 'review', label: `To review (${pending.length})` }, { value: 'ignored', label: `Ignored & senders${ignoredCount ? ` (${ignoredCount})` : ''}` }]} />
      {tab === 'ignored' ? <IgnoredPanel /> : (<>
      {pending.length === 0 && <Empty icon={<InboxIcon size={26} />} title="All caught up" body="Items from senders Navras hasn’t seen before, and locked statements, wait here for one tap." />}

      {locked.length > 0 && (
        <>
          <div className="px-1 pt-1 text-[12.5px] font-bold text-slate-700">Locked statements · need a password</div>
          <PanCard locked={locked} />
          {locked.map(p => <LockedCard key={p.id} p={p} />)}
        </>
      )}

      {[...bySender.entries()].map(([sender, items], gi) => (
        <div key={sender} className={clsx('rise', `rise-${Math.min(6, gi + 1)}`)}>
          <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
            <span className="truncate text-[12.5px] font-bold text-slate-700">{senderName(items[0].source.sender)} <span className="font-normal text-slate-400">· {sender}</span></span>
            {items.length > 1 ? <GroupActions items={items} /> : <SourceChip source={items[0].source} />}
          </div>
          <div className="space-y-3">{items.map(p => <ReviewCard key={p.id} p={p} />)}</div>
        </div>
      ))}
      <p className="px-3 text-center text-[11.5px] text-slate-400"><b>Track</b> adds this and future mails from the sender automatically, in the category you chose. <b>Ignore</b> hides them from here; you can bring them back from <b>Ignored &amp; senders</b> for 90 days.</p>
      </>)}
    </Screen>
  );
}

const LABELS: Record<string, string> = { venue: 'Venue', insurer: 'Insurer', policyNo: 'Policy no.', renewal: 'Renewal', type: 'Document', number: 'Number', validTo: 'Valid till', items: 'Item', expected: 'Delivery', amount: 'Amount', outstanding: 'Amount due', dueDate: 'Due date', validTill: 'Valid till', start: 'Date', remindAt: 'Date', title: 'Title', payee: 'Paid to', merchant: 'Service', institution: 'Bank / card', minDue: 'Minimum', last4: 'Card ••', statementDate: 'Statement', reference: 'Account no.', plan: 'Plan', kind: 'Type', insured: 'Insured', sumInsured: 'Cover', premium: 'Premium', nominee: 'Nominee', name: 'Name', validFrom: 'Valid from' };
const POLICY_KINDS = ['health', 'life', 'term', 'motor', 'home', 'travel', 'other'];
/** Kept for the long term: checked by you, field by field, before saving. */
const SENSITIVE = new Set(['policy', 'iddoc']);

function fieldsFor(type: string): string[] {
  switch (type) {
    case 'bill': return ['payee', 'amount', 'dueDate', 'reference'];
    case 'subscription': return ['merchant', 'plan', 'amount', 'validTill'];
    case 'card': return ['institution', 'last4', 'outstanding', 'minDue', 'dueDate', 'statementDate'];
    case 'trip': return ['title', 'start'];
    case 'ticket': return ['title', 'start', 'venue'];
    case 'policy': return ['insurer', 'kind', 'policyNo', 'insured', 'sumInsured', 'premium', 'start', 'renewal', 'nominee'];
    case 'iddoc': return ['type', 'number', 'name', 'validFrom', 'validTo'];
    case 'note': return ['title', 'remindAt'];
    case 'order': return ['merchant', 'items', 'expected'];
    default: return [];
  }
}

function ReviewCard({ p }: { p: PendingItem }) {
  const decide = useStore(s => s.decide);
  const [sec, setSec] = useState<SectionId>(p.section);
  const [edits, setEdits] = useState<Record<string, any>>({});
  const view = useMemo(() => (sec === p.section ? p.entity : rereadAs(p, sec)), [sec, p]);
  const data = { ...view.data, ...edits };
  const meta = section(sec);
  const approx = useApproxInr();
  const missing = new Set((p.missing ?? []).map(m => (m === 'outstanding' && view.type === 'bill' ? 'amount' : m)));
  const fields = fieldsFor(view.type);
  const hasMoney = fields.includes('amount') || fields.includes('outstanding');
  const isHolding = view.type === 'holding';
  const act = (decision: 'track' | 'ignore' | 'once') => decide(p.id, decision, { section: sec !== p.section ? sec : undefined, data: Object.keys(edits).length ? edits : undefined });

  return (
    <Card className="p-4">
      <div className="flex items-start gap-3">
        <IconTile meta={meta} size={36} />
        <div className="min-w-0 flex-1">
          <div className="text-[14.5px] leading-snug font-semibold">{p.summary}</div>
          <div className="mt-0.5 text-[12px] text-slate-500">From <b className="font-semibold text-slate-600">{senderName(p.source.sender)}</b>{p.source.receivedAt ? ` · ${relDay(p.source.receivedAt)}` : ''}</div>
          {p.source.subject && <div className="mt-0.5 line-clamp-2 text-[12px] text-slate-500">“{p.source.subject}”</div>}
          {missing.size > 0 && <div className="mt-1.5"><Pill tone="amber"><AlertCircle size={11} /> Needs {[...missing].map(m => LABELS[m] ?? m).join(', ').toLowerCase()}</Pill></div>}
        </div>
      </div>

      <div className="mt-3 flex gap-2 rounded-2xl bg-[#F6F1EC] p-3 text-[12.5px] leading-snug text-[#3d352f]"><Info size={15} className="mt-0.5 shrink-0" /><span><b>Why it’s here: </b>{p.note ?? (missing.size ? 'Some details weren’t in the email. Add them below.' : 'A sender Navras hasn’t filed before. Check the details once.')}</span></div>
      {p.docText && (
        <details className="mt-2 rounded-2xl bg-[#191714]/[.03] px-3 py-2">
          <summary className="cursor-pointer text-[12.5px] font-semibold text-[#6E675D]">{SENSITIVE.has(view.type) ? 'See the document text' : 'See the email and statement text'}</summary>
          <pre className="mt-2 max-h-[40vh] overflow-auto rounded-xl bg-white p-2 text-[10.5px] leading-snug whitespace-pre-wrap">{p.docText}</pre>
          <div className="mt-2"><CopyButton text={p.docText} label="Copy the text" /></div>
        </details>
      )}
      {isHolding ? (
        <div className="mt-3 grid grid-cols-3 gap-2 rounded-2xl bg-slate-50 p-3 text-[12px]">
          <div><div className="text-slate-400">Units</div><div className="num font-bold">{Number(data.units).toLocaleString('en-IN', { maximumFractionDigits: 3 })}</div></div>
          <div><div className="text-slate-400">Cost</div><div className="num font-bold">{data.costUnknown ? '—' : fmtMoney(data.invested)}</div></div>
          <div><div className="text-slate-400">Price</div><div className="num font-bold">{data.price ? fmtMoney(data.price, 'INR', { decimals: 2 }) : '—'}</div></div>
        </div>
      ) : (
        <>
          <label className="mt-3 flex items-center gap-3 rounded-2xl px-3 py-2" style={{ background: meta.pastel }}>
            <span className="kicker shrink-0 !text-[#191714]/60">Category</span>
            <select value={sec} onChange={e => setSec(e.target.value as SectionId)} className="display min-w-0 flex-1 appearance-none bg-transparent text-[16px] font-bold outline-none" aria-label="Category">
              {CHOICES.map(c => <option key={c} value={c}>{c === 'notes' && view.type === 'policy' ? 'Insurance' : c === 'notes' && view.type === 'iddoc' ? 'IDs' : section(c).label}</option>)}
            </select>
            <ChevronDown size={18} className="shrink-0" />
          </label>
          <div className="mt-3 space-y-2">
            {fields.map(f => {
              const isDate = /date|till|start|remindAt|expected|renewal|validTo|validFrom/i.test(f);
              const isMoney = f === 'amount' || f === 'outstanding' || f === 'minDue' || f === 'sumInsured' || f === 'premium';
              const curKey = f === 'sumInsured' && data.sumInsuredCurrency ? 'sumInsuredCurrency' : 'currency';
              const sensitive = SENSITIVE.has(view.type);
              const empty = data[f] == null || data[f] === '';
              const need = missing.has(f) && (data[f] == null || data[f] === '');
              return (
                <label key={f} className={clsx('flex items-center gap-2 rounded-xl px-3 py-1.5', need ? 'bg-amber-50 ring-1 ring-amber-300' : 'bg-slate-50')}>
                  <span className="w-20 shrink-0 text-[11.5px] font-semibold text-slate-500">{(view.type === 'policy' && f === 'start' ? 'Valid from' : view.type === 'policy' && f === 'renewal' ? 'Valid till' : null) ?? LABELS[f] ?? f}</span>
                  {isMoney && (hasMoney || sensitive) && (
                    <select className="rounded-lg bg-white px-1.5 py-1 text-[12px] font-semibold" value={data[curKey] ?? data.currency ?? 'INR'} onChange={e => setEdits(x => ({ ...x, [curKey]: e.target.value }))}>
                      {CURRENCIES.map(c => <option key={c}>{c}</option>)}
                    </select>
                  )}
                  {f === 'kind' && view.type === 'policy' ? (
                    <select className="min-w-0 flex-1 bg-transparent py-1 text-[13.5px] font-semibold capitalize outline-none" value={data.kind ?? 'other'} onChange={e => setEdits(x => ({ ...x, kind: e.target.value }))}>
                      {POLICY_KINDS.map(k => <option key={k} value={k}>{k}</option>)}
                    </select>
                  ) : <input
                    className="min-w-0 flex-1 bg-transparent py-1 text-[13.5px] font-semibold outline-none"
                    type={isDate ? 'date' : isMoney ? 'text' : 'text'}
                    inputMode={isMoney ? 'decimal' : undefined}
                    placeholder={need ? 'Add it here' : ''}
                    value={isDate ? String(data[f] ?? '').slice(0, 10) : isMoney && sensitive && typeof data[f] === 'number' ? data[f].toLocaleString((data[curKey] ?? data.currency ?? 'INR') === 'INR' ? 'en-IN' : 'en') : data[f] ?? ''}
                    onChange={e => setEdits(x => ({ ...x, [f]: isMoney ? (e.target.value === '' ? '' : Number(e.target.value.replace(/,/g, ''))) : e.target.value }))}
                  />}
                  {sensitive && !empty && f !== 'kind' && <button type="button" onClick={e => { e.preventDefault(); setEdits(x => ({ ...x, [f]: '' })); }} aria-label={`Leave out ${LABELS[f] ?? f}`} className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-slate-200"><X size={13} /></button>}
                  {isMoney && approx(Number(data[f]) || undefined, data.currency) && <span className="shrink-0 text-[11.5px] font-semibold text-slate-500">{approx(Number(data[f]) || undefined, data.currency)}</span>}
                </label>
              );
            })}
          </div>
        </>
      )}

      {SENSITIVE.has(view.type) ? (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button onClick={() => act('ignore')} className="pressable flex h-10 items-center justify-center gap-1.5 rounded-xl bg-slate-100 text-[13px] font-semibold text-slate-600"><X size={15} /> Don’t save</button>
          <button onClick={() => act('once')} className="pressable flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#191714] text-[13px] font-semibold text-white"><Check size={15} /> Save</button>
        </div>
      ) : <div className="mt-3 grid grid-cols-3 gap-2">
        <button onClick={() => act('ignore')} className="pressable flex h-10 items-center justify-center gap-1.5 rounded-xl bg-slate-100 text-[13px] font-semibold text-slate-600"><X size={15} /> Ignore</button>
        <button onClick={() => act('once')} className="pressable h-10 rounded-xl bg-slate-100 text-[13px] font-semibold text-slate-700">Just this</button>
        <button onClick={() => act('track')} className="pressable flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#191714] text-[13px] font-semibold text-white"><Check size={15} /> Track</button>
      </div>}
    </Card>
  );
}

function LockedCard({ p }: { p: PendingItem }) {
  const unlock = useStore(s => s.unlockPending);
  const identity = useStore(s => s.data.identity);
  const decide = useStore(s => s.decide);
  const go = useStore(s => s.go);
  const [pw, setPw] = useState('');
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  return (
    <Card className="p-4">
      <div className="flex items-start gap-3">
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-900 text-white"><Lock size={17} /></div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14.5px] font-semibold">{p.locked!.filename}</div>
          <div className="truncate text-[12px] text-slate-500">From {senderName(p.source.sender)} · {relDay(p.source.receivedAt)}</div>
          <SourceChip source={p.source} />
        </div>
      </div>
      {p.locked!.rule ? (
        <div className="mt-3 rounded-2xl bg-[#F6F1EC] p-3 text-[12.5px] leading-relaxed">
          <div className="kicker !text-[#B4441C]">The email says the password is</div>
          <div className="serif mt-1 text-[17px] leading-snug">{p.locked!.rule}</div>
          <div className="mt-2 text-[12px] text-[#6E675D]">
            Tried with your profile: name <b>{identity.fullName || 'not set'}</b>, date of birth <b>{identity.dob ? longDate(identity.dob) : 'not set'}</b>{identity.pan ? <>, PAN <b>{identity.pan}</b></> : null}. It didn’t open, so the name or date of birth on the card is probably different. Fix it in Profile, then tap <b>Try again</b>.
          </div>
          <div className="mt-2 flex gap-2">
            <button onClick={() => go({ name: 'profile' })} className="pressable h-9 flex-1 rounded-xl bg-white text-[12.5px] font-semibold">Fix profile</button>
            <button disabled={busy} onClick={async () => { setBusy(true); const ok = await unlock(p.id, '', false); setBusy(false); if (!ok) setErr(true); }} className="pressable h-9 flex-1 rounded-xl bg-[#191714] text-[12.5px] font-semibold text-white">Try again</button>
          </div>
        </div>
      ) : (
        <p className="mt-3 text-[12px] leading-relaxed text-[#6E675D]">
          None of the usual patterns opened this file. The password rule is usually written in the email itself, e.g. “PAN in capitals” or “first 4 letters of your name + DDMM of birth”. Check your name and date of birth in Profile, or type the password once below and Navras will use it for every future statement from this sender.
        </p>
      )}
      <div className={clsx('mt-3 flex items-center gap-2 rounded-2xl bg-slate-50 p-1.5 pl-3', err && 'shake ring-1 ring-red-300')}>
        <KeyRound size={16} className="shrink-0 text-slate-400" />
        <input className="min-w-0 flex-1 bg-transparent py-2 text-[14px] outline-none" placeholder="Statement password" value={pw} onChange={e => { setPw(e.target.value); setErr(false); }} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        <button disabled={!pw || busy} onClick={async () => { setBusy(true); const ok = await unlock(p.id, pw, remember); setBusy(false); if (!ok) setErr(true); }} className="pressable h-10 shrink-0 rounded-xl bg-indigo-600 px-4 text-[13px] font-semibold text-white disabled:opacity-40">
          {busy ? <Loader2 size={16} className="spin" /> : 'Open'}
        </button>
      </div>
      {err && <div className="mt-1.5 text-[12px] font-semibold text-red-600">That password didn’t open it. Check capital letters and the date format.</div>}
      <label className="mt-3 flex items-center gap-2 text-[12.5px] text-slate-600">
        <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} className="h-4 w-4 accent-indigo-600" />
        Remember for {p.locked!.sender} (saved encrypted on this phone)
      </label>
      <div className="mt-3 flex gap-2">
        <button onClick={() => { sessionStorage.setItem('navras.settingsOpen', 'Statement passwords'); go({ name: 'settings' }); }} className="pressable h-9 flex-1 rounded-xl bg-slate-100 text-[12.5px] font-semibold text-slate-600">Statement password details</button>
        <button onClick={() => decide(p.id, 'once')} className="pressable h-9 rounded-xl bg-slate-100 px-3 text-[12.5px] font-semibold text-slate-500">Skip</button>
      </div>
    </Card>
  );
}

/** Senders you told Navras to track or ignore, and the ignored items (kept 90 days). */
function IgnoredPanel() {
  const senders = useStore(s => s.data.senders);
  const ignored = useStore(s => s.data.ignored) ?? [];
  const restore = useStore(s => s.restoreIgnored);
  const forget = useStore(s => s.forgetSender);
  const toast = useStore(s => s.toast);
  const ignoredSenders = senders.filter(x => x.decision === 'ignore');
  const tracked = senders.filter(x => x.decision === 'track');
  const row = 'flex items-center gap-3 border-b border-[#EAE2D7] py-3 last:border-0';
  return (
    <>
      <div className="px-1 pt-1 text-[13px] font-bold">Ignored items</div>
      {ignored.length === 0 ? <div className="px-1 text-[12.5px] text-[#6E675D]">Nothing ignored in the last 90 days.</div> : (
        <Card className="px-4">
          {ignored.map(p => (
            <div key={p.id} className={row}>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[14px] font-bold">{p.summary}</div>
                <div className="truncate text-[12px] text-[#6E675D]">{senderName(p.source.sender)} · “{p.source.subject ?? ''}” · {relDay(p.source.receivedAt)}</div>
              </div>
              <button onClick={async () => { await restore(p.id); toast('Back in Review — that sender is no longer ignored'); }} className="pressable shrink-0 rounded-xl bg-[#191714] px-3 py-2 text-[12.5px] font-semibold text-white">Restore</button>
            </div>
          ))}
        </Card>
      )}
      <div className="px-1 pt-3 text-[13px] font-bold">Ignored senders</div>
      {ignoredSenders.length === 0 ? <div className="px-1 text-[12.5px] text-[#6E675D]">None.</div> : (
        <Card className="px-4">
          {ignoredSenders.map(x => (
            <div key={x.sender} className={row}>
              <div className="min-w-0 flex-1 truncate text-[14px] font-semibold">{x.sender}</div>
              <button onClick={async () => { await forget(x.sender); toast(`${x.sender} will be asked about again`); }} className="pressable shrink-0 rounded-xl bg-[#191714]/[.06] px-3 py-2 text-[12.5px] font-semibold">Stop ignoring</button>
            </div>
          ))}
        </Card>
      )}
      <div className="px-1 pt-3 text-[13px] font-bold">Tracked automatically</div>
      {tracked.length === 0 ? <div className="px-1 text-[12.5px] text-[#6E675D]">None yet.</div> : (
        <Card className="px-4">
          {tracked.map(x => (
            <div key={x.sender} className={row}>
              <div className="min-w-0 flex-1"><div className="truncate text-[14px] font-semibold">{x.sender}</div><div className="text-[12px] text-[#6E675D]">{x.section ? `Into ${section(x.section).label}` : 'Category from each mail'}</div></div>
              <button onClick={async () => { await forget(x.sender); toast(`New mail from ${x.sender} will wait for review again`); }} className="pressable shrink-0 rounded-xl bg-[#191714]/[.06] px-3 py-2 text-[12.5px] font-semibold">Ask me again</button>
            </div>
          ))}
        </Card>
      )}
      <p className="px-3 text-center text-[11.5px] text-[#6E675D]">Mail from ignored senders is still read and kept here (not on your screens) for 90 days, so nothing is lost if you ignored by mistake.</p>
    </>
  );
}

/** "Track all" / "Ignore all" for several items from the same sender. */
function GroupActions({ items }: { items: PendingItem[] }) {
  const decide = useStore(s => s.decide);
  const all = (d: 'track' | 'ignore') => items.reduce((pr, p) => pr.then(() => decide(p.id, d, {})), Promise.resolve());
  return (
    <span className="flex shrink-0 gap-1.5">
      <button onClick={() => all('ignore')} className="pressable rounded-lg bg-slate-100 px-2 py-1 text-[11.5px] font-semibold text-slate-600">Ignore all</button>
      {/* Policies and IDs are saved one by one, after a look at each. */}
      {!items.some(p => SENSITIVE.has(p.entity.type)) && <button onClick={() => all('track')} className="pressable rounded-lg bg-[#191714] px-2 py-1 text-[11.5px] font-semibold text-white">Track all</button>}
    </span>
  );
}

/** Fund statements (CAS from CAMS, KFintech, NSDL, CDSL) open with your PAN. Asked once; then every
 *  statement waiting here is opened, and future ones open by themselves. */
export const FUND_SENDER = /cams|kfin|karvy|nsdl|cdsl|mfcentral|mutual\s*fund|\bamc\b/i;
export const needsPan = (locked: PendingItem[], pan?: string) => !pan && locked.some(p => FUND_SENDER.test(`${p.locked?.sender} ${p.source.sender} ${p.locked?.rule ?? ''}`) || /\bPAN\b/.test(p.locked?.rule ?? ''));
function PanCard({ locked }: { locked: PendingItem[] }) {
  const pan = useStore(s => s.data.identity.pan);
  const update = useStore(s => s.update);
  const unlock = useStore(s => s.unlockPending);
  const toast = useStore(s => s.toast);
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  if (!needsPan(locked, pan)) return null;
  const ok = /^[A-Z]{5}\d{4}[A-Z]$/.test(v);
  const go = async () => {
    setBusy(true);
    await update(d => { d.identity = { ...d.identity, pan: v }; });
    let opened = 0;
    for (const p of locked) if (await unlock(p.id, '', false)) opened++;
    setBusy(false);
    toast(opened ? `Opened ${opened} statement${opened > 1 ? 's' : ''}. Your funds are updated.` : 'Your PAN is saved, but these statements use another password. Open them below.', opened ? 'ok' : 'warn');
  };
  return (
    <Card className="p-4">
      <div className="text-[14.5px] font-bold">Your fund statements open with your PAN</div>
      <p className="mt-1 text-[12.5px] leading-relaxed text-[#6E675D]">Add it once and Navras opens these statements and every future one on this phone. It is never sent anywhere.</p>
      <div className="mt-3 flex items-center gap-2 rounded-2xl bg-slate-50 p-1.5 pl-3">
        <KeyRound size={16} className="shrink-0 text-slate-400" />
        <input className="min-w-0 flex-1 bg-transparent py-2 text-[15px] font-semibold tracking-[.12em] uppercase outline-none" placeholder="ABCDE1234F" maxLength={10} value={v} onChange={e => setV(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
        <button disabled={!ok || busy} onClick={go} className="pressable h-10 shrink-0 rounded-xl bg-indigo-600 px-4 text-[13px] font-semibold text-white disabled:opacity-40">{busy ? <Loader2 size={16} className="spin" /> : 'Open all'}</button>
      </div>
    </Card>
  );
}
