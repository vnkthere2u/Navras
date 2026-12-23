import { useState } from 'react';
import { ShieldPlus, Plus } from 'lucide-react';
import { useStore } from '../lib/store';
import { randomId } from '../lib/crypto';
import { daysUntil, relDay } from '../lib/format';
import { saveBlob, deleteBlob } from '../lib/vault';
import { Button, Empty } from '../components/ui';
import { MoneyText } from '../components/Amt';
import { ShareButton } from '../components/ShareButton';
import { policyPackage } from '../lib/sharebuild';
import { RecordView, RecordEditor, dmy, type FieldSpec } from '../components/Records';
import type { Policy } from '../lib/types';
import { takeFocus } from '../lib/search';

const KINDS: [Policy['kind'], string][] = [['health', 'Health'], ['life', 'Life'], ['term', 'Term life'], ['motor', 'Motor'], ['home', 'Home'], ['travel', 'Travel'], ['other', 'Other']];
const FIELDS: FieldSpec[] = [
  { key: 'kind', label: 'Type', kind: 'select', options: KINDS, half: true },
  { key: 'insurer', label: 'Insurer', half: true },
  { key: 'policyNo', label: 'Policy number' },
  { key: 'insured', label: 'Who is covered' },
  { key: 'sumInsured', label: 'Sum insured', kind: 'money', half: true, currencyKey: 'sumInsuredCurrency' },
  { key: 'sumInsuredCurrency', label: 'Cover currency (if different)', kind: 'select', options: [['', 'Same as premium'], ['USD', 'USD'], ['EUR', 'EUR'], ['GBP', 'GBP'], ['INR', 'INR'], ['AED', 'AED']], half: true },
  { key: 'premium', label: 'Premium', kind: 'money', half: true },
  { key: 'frequency', label: 'Premium paid', kind: 'select', options: [['yearly', 'Yearly'], ['half-yearly', 'Half-yearly'], ['quarterly', 'Quarterly'], ['monthly', 'Monthly'], ['single', 'Single premium']], half: true },
  { key: 'currency', label: 'Currency', kind: 'select', options: [['INR', 'INR'], ['AED', 'AED'], ['USD', 'USD'], ['EUR', 'EUR'], ['GBP', 'GBP']], half: true },
  { key: 'start', label: 'Start date', kind: 'date', half: true },
  { key: 'renewal', label: 'Renewal / expiry', kind: 'date', half: true },
  { key: 'paidOn', label: 'Premium paid on', kind: 'date', half: true },
  { key: 'nominee', label: 'Nominee' },
  { key: 'agent', label: 'Agent / claims helpline' },
  { key: 'remindTime', label: 'Remind at (blank = morning brief)', kind: 'time' }
];

async function readFromFile(file: File, progress: (s: string) => void): Promise<Partial<Policy>> {
  const { readPolicy } = await import('../lib/ingest/policy');
  const relay = useStore.getState().data.settings.relayUrl;
  let text = '';
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const { extractPdfText, renderPdfPages } = await import('../lib/ingest/pdf');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const pdf = await extractPdfText(bytes.slice(), useStore.getState().data.identity);
    if (pdf.locked) throw new Error('the PDF is password-locked');
    text = pdf.text;
    // Scanned schedules carry only a header as text: read the page images too.
    if (text.replace(/\s/g, '').length < 300 && relay) {
      const { ocrImage } = await import('../lib/ocr');
      const pages = await renderPdfPages(bytes, pdf.usedPassword, 3, 2.5);
      for (let i = 0; i < pages.length; i++) text += '\n' + await ocrImage(pages[i], relay, p => progress(`Reading page ${i + 1}… ${Math.round(p * 100)}%`));
    }
  } else if (relay) {
    const { ocrImage } = await import('../lib/ocr');
    text = await ocrImage(file, relay, p => progress(`Reading the photo… ${Math.round(p * 100)}%`));
  }
  // Navras's engine reads the whole document (values checked against it); the built-in reader fills gaps.
  progress('Reading the policy details…');
  const { readDocWithEngine, groundPolicy, mergeReadings } = await import('../lib/docreader');
  return mergeReadings(groundPolicy(await readDocWithEngine('policy', text), text), readPolicy(text));
}

export function InsurancePanel() {
  const policies = useStore(s => s.data.policies) ?? [];
  const update = useStore(s => s.update);
  const [edit, setEdit] = useState<Partial<Policy> | null>(null);
  const [view, setView] = useState<string | null>(() => takeFocus(useStore.getState().data.policies ?? [])?.id ?? null);
  const open = policies.find(p => p.id === view);
  const sorted = [...policies].sort((a, b) => (a.renewal ?? '9').localeCompare(b.renewal ?? '9'));

  const save = async (rec: Record<string, any>, file?: { bytes: Uint8Array; name: string; mime: string }) => {
    if (!rec.insurer?.trim() && !rec.policyNo?.trim()) { useStore.getState().toast('Add at least the insurer or policy number', 'warn'); return; }
    let doc = rec.file as Policy['file'];
    const dek = useStore.getState().dek;
    if (file && dek) { const blobId = randomId(16); await saveBlob(dek, blobId, file.bytes); if (doc) deleteBlob(doc.blobId).catch(() => {}); doc = { blobId, name: file.name, mime: file.mime }; }
    const p: Policy = { id: rec.id ?? randomId(), createdAt: rec.createdAt ?? new Date().toISOString(), source: rec.source ?? { channel: 'manual' }, kind: rec.kind ?? 'health', insurer: (rec.insurer ?? '').trim() || 'Insurance', ...Object.fromEntries(FIELDS.filter(f => !['kind', 'insurer'].includes(f.key)).map(f => [f.key, rec[f.key] === '' ? undefined : rec[f.key]])), file: doc } as Policy;
    await update(d => { d.policies = [...(d.policies ?? []).filter(x => x.id !== p.id), p]; });
    useStore.getState().toast('Policy saved — renewal reminders are on');
  };

  return (
    <>
      <Button full onClick={() => setEdit({ kind: 'health', currency: 'INR', frequency: 'yearly' })}><Plus size={16} /> Add a policy</Button>
      {policies.length === 0 ? (
        <Empty icon={<ShieldPlus size={26} />} title="No policies yet" body="Health, life, motor, home or travel. Fill one in from the policy PDF or a photo, or type it. You get reminders before each renewal, and every detail has a copy button for claim forms." />
      ) : (
        <div className="space-y-2.5">
          {sorted.map(p => {
            const d = daysUntil(p.renewal);
            return (
              <button key={p.id} onClick={() => setView(p.id)} className="pressable block w-full rounded-[22px] bg-white p-4 text-left shadow-[0_0_0_1px_rgba(25,23,20,.04)]">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[15px] font-bold">{p.insurer} <span className="font-medium text-[#6E675D]">· {KINDS.find(k => k[0] === p.kind)?.[1]}</span></div>
                    <div className="num truncate text-[12.5px] text-[#6E675D]">{p.policyNo ?? 'No policy number'}{p.insured ? ` · ${p.insured}` : ''}</div>
                  </div>
                  {p.renewal && <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${d != null && d < 0 ? 'bg-[#F6D3C8] text-[#B4441C]' : d != null && d <= 30 ? 'bg-[#F3D9A4] text-[#7A4B00]' : 'bg-[#191714]/[.05] text-[#6E675D]'}`}>{d != null && d < 0 ? (p.frequency === 'single' ? 'Ended' : 'Lapsed?') : `${p.frequency === 'single' ? 'Valid till' : 'Renews'} ${dmy(p.renewal)}`}</span>}
                </div>
                <div className="mt-2 flex gap-4 text-[12.5px]">
                  {p.sumInsured != null && <span><span className="text-[#6E675D]">Cover </span><b><MoneyText amount={p.sumInsured} currency={p.sumInsuredCurrency ?? p.currency} compact /></b></span>}
                  {p.premium != null && <span><span className="text-[#6E675D]">Premium </span><b><MoneyText amount={p.premium} currency={p.currency} /></b>{p.frequency && p.frequency !== 'yearly' && p.frequency !== 'single' ? ` / ${p.frequency}` : ''}{p.paidOn ? <span className="text-[#2F6B4F]"> · paid</span> : null}</span>}
                </div>
              </button>
            );
          })}
        </div>
      )}
      {edit && <RecordEditor title={edit.id ? 'Edit policy' : 'Add a policy'} fields={FIELDS} initial={edit} onSave={save} onClose={() => setEdit(null)} read={readFromFile} />}
      {open && <RecordView title={`${open.insurer} · ${KINDS.find(k => k[0] === open.kind)?.[1]}`} fields={FIELDS} rec={open} file={open.file}
        actions={<ShareButton build={() => policyPackage(open)} files={open.file ? [open.file] : []} />}
        top={open.renewal ? <div className="mb-3 rounded-2xl bg-[#DCD6F7] p-3 text-[13px] font-semibold">{open.frequency === 'single' ? `Cover ${open.start ? `from ${dmy(open.start)} ` : ''}till ${dmy(open.renewal)}` : `Renewal ${relDay(open.renewal).toLowerCase()} · ${dmy(open.renewal)}`}</div> : undefined}
        onEdit={() => { setView(null); setEdit(open); }} onClose={() => setView(null)}
        onDelete={() => { if (open.file) deleteBlob(open.file.blobId).catch(() => {}); update(d => { d.policies = (d.policies ?? []).filter(x => x.id !== open.id); }); }} />}
    </>
  );
}
