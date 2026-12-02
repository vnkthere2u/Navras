import { useRef, useState } from 'react';
import { IdCard, Plus, FileUp, Camera, Copy, Check, Trash2, Eye, Loader2, X, Pencil } from 'lucide-react';
import { useStore } from '../lib/store';
import { randomId } from '../lib/crypto';
import { shortDate, daysUntil, relDay } from '../lib/format';
import { saveBlob, loadBlob, deleteBlob } from '../lib/vault';
import { extractPdfText } from '../lib/ingest/pdf';
import { readIdFields } from '../lib/ingest/ids';
import { Sheet, Field, Button, Empty } from '../components/ui';
import type { IdDoc } from '../lib/types';

const SUGGEST = ['Passport', 'Aadhaar', 'PAN', 'Emirates ID', 'Driving licence', 'Voter ID', 'Visa', 'Residence permit', 'Insurance card', 'Employee ID'];

function CopyRow({ label, value }: { label: string; value?: string }) {
  const [done, setDone] = useState(false);
  if (!value) return null;
  return (
    <div className="flex items-center gap-3 border-b border-[#EAE2D7] py-3 last:border-0">
      <div className="min-w-0 flex-1"><div className="text-[11.5px] font-semibold text-[#6E675D]">{label}</div><div className="num text-[15px] font-bold break-words">{value}</div></div>
      <button aria-label={`Copy ${label}`} onClick={() => { navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1300); }); }}
        className="pressable grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#191714]/[.05]">{done ? <Check size={16} className="text-[#2F6B2A]" /> : <Copy size={16} />}</button>
    </div>
  );
}

export function IdsPanel() {
  const ids = useStore(s => s.data.ids) ?? [];
  const [edit, setEdit] = useState<Partial<IdDoc> | null>(null);
  const [view, setView] = useState<string | null>(null);
  const open = ids.find(x => x.id === view);
  const sorted = [...ids].sort((a, b) => (a.validTo ?? '9').localeCompare(b.validTo ?? '9'));
  return (
    <>
      <Button full onClick={() => setEdit({})}><Plus size={16} /> Add an ID</Button>
      {ids.length === 0 ? (
        <Empty icon={<IdCard size={26} />} title="No IDs saved" body="Upload a PDF or photo of a passport, Aadhaar, Emirates ID, licence and so on, or type the details in. Every field gets a copy button for filling forms. Stored encrypted on this phone only." />
      ) : (
        <div className="space-y-2.5">
          {sorted.map(x => {
            const d = daysUntil(x.validTo);
            return (
              <button key={x.id} onClick={() => setView(x.id)} className="pressable rise block w-full rounded-[22px] bg-white p-4 text-left shadow-[0_0_0_1px_rgba(25,23,20,.04)]">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div className="grid h-10 w-10 place-items-center rounded-2xl bg-[#D9E0C8]"><IdCard size={18} strokeWidth={1.7} /></div>
                    <div><div className="text-[15px] font-bold">{x.type}</div><div className="num text-[13px] font-semibold text-[#6E675D]">{x.number ?? '—'}</div></div>
                  </div>
                  {x.validTo && <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${d != null && d < 0 ? 'bg-[#F6D3C8] text-[#B4441C]' : d != null && d <= 90 ? 'bg-[#F3D9A4] text-[#7A4B00]' : 'bg-[#191714]/[.05] text-[#6E675D]'}`}>{d != null && d < 0 ? 'Expired' : `Valid till ${shortDate(x.validTo)}`}</span>}
                </div>
                {x.name && <div className="mt-2 text-[13px] text-[#6E675D]">{x.name}</div>}
              </button>
            );
          })}
        </div>
      )}
      {edit && <IdEditor initial={edit} onClose={() => setEdit(null)} />}
      {open && <IdView doc={open} onClose={() => setView(null)} onEdit={() => { setView(null); setEdit(open); }} />}
    </>
  );
}

function IdView({ doc, onClose, onEdit }: { doc: IdDoc; onClose: () => void; onEdit: () => void }) {
  const update = useStore(s => s.update);
  const [url, setUrl] = useState<string | null>(null);
  const showFile = async () => {
    const dek = useStore.getState().dek;
    if (!dek || !doc.file) return;
    const bytes = await loadBlob(dek, doc.file.blobId);
    if (bytes) setUrl(URL.createObjectURL(new Blob([bytes as BlobPart], { type: doc.file.mime })));
  };
  const d = daysUntil(doc.validTo);
  return (
    <Sheet open onClose={() => { if (url) URL.revokeObjectURL(url); onClose(); }} title={doc.type}>
      {doc.validTo && d != null && d <= 90 && <div className="mb-3 rounded-2xl bg-[#F3D9A4] p-3 text-[13px] font-semibold">{d < 0 ? 'This ID has expired' : `Expires ${relDay(doc.validTo).toLowerCase()}`}</div>}
      <div className="rounded-2xl bg-white px-4 ring-1 ring-[#191714]/[.06]">
        <CopyRow label="ID type" value={doc.type} />
        <CopyRow label="ID number" value={doc.number} />
        <CopyRow label="Full name as per ID" value={doc.name} />
        <CopyRow label="Valid from" value={doc.validFrom ? shortDate(doc.validFrom) : undefined} />
        <CopyRow label="Valid to" value={doc.validTo ? shortDate(doc.validTo) : undefined} />
        {(doc.extra ?? []).map((e, i) => <CopyRow key={i} label={e.label || 'Note'} value={e.value} />)}
      </div>
      {url && (doc.file?.mime.startsWith('image/') ? <img src={url} alt="" className="mt-3 w-full rounded-2xl" /> : <iframe src={url} title="ID file" className="mt-3 h-[60vh] w-full rounded-2xl bg-white" />)}
      <div className="mt-4 space-y-2.5">
        {doc.file && !url && <Button full variant="secondary" onClick={showFile}><Eye size={16} /> Show the {doc.file.mime.startsWith('image/') ? 'photo' : 'PDF'}</Button>}
        <Button full variant="secondary" onClick={onEdit}><Pencil size={16} /> Edit</Button>
        <Button full variant="danger" onClick={() => { if (doc.file) deleteBlob(doc.file.blobId).catch(() => {}); update(dd => { dd.ids = (dd.ids ?? []).filter(x => x.id !== doc.id); }); onClose(); }}><Trash2 size={16} /> Remove</Button>
      </div>
    </Sheet>
  );
}

function IdEditor({ initial, onClose }: { initial: Partial<IdDoc>; onClose: () => void }) {
  const update = useStore(s => s.update);
  const relay = useStore(s => s.data.settings.relayUrl);
  const toast = useStore(s => s.toast);
  const [f, setF] = useState<Partial<IdDoc>>({ extra: [], ...initial });
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState<{ bytes: Uint8Array; name: string; mime: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const set = (k: keyof IdDoc) => (e: { target: { value: string } }) => setF(x => ({ ...x, [k]: e.target.value }));

  const read = async (file: File) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
    setPending({ bytes, name: file.name, mime });
    try {
      let text = '';
      if (mime === 'application/pdf') {
        setBusy('Reading the PDF…');
        const pdf = await extractPdfText(bytes.slice(), useStore.getState().data.identity);
        if (pdf.locked) { toast('This PDF is password-locked — type the details below', 'warn'); return; }
        text = pdf.text;
      } else {
        if (!relay) { toast('Photo reading needs the relay URL in Settings — type the details below', 'warn'); return; }
        setBusy('Reading the photo on this phone… (first time downloads the reader, ~7 MB)');
        const { ocrImage } = await import('../lib/ocr');
        text = await ocrImage(file, relay, p => setBusy(`Reading the photo… ${Math.round(p * 100)}%`));
      }
      const r = readIdFields(text);
      setF(x => ({ ...x, type: x.type || r.type, number: r.number ?? x.number, name: r.name ?? x.name, validFrom: r.validFrom ?? x.validFrom, validTo: r.validTo ?? x.validTo }));
      toast(r.number || r.validTo ? 'Details filled in — please check them' : 'Couldn’t read the details clearly — type them below', r.number ? 'ok' : 'warn');
    } catch (e: any) {
      toast(`Couldn’t read it: ${e?.message ?? e}. Type the details below.`, 'warn');
    } finally { setBusy(null); }
  };

  const save = async () => {
    if (!f.type?.trim()) { toast('Type the ID type first (e.g. Passport)', 'warn'); return; }
    let file = f.file;
    const dek = useStore.getState().dek;
    if (pending && dek) {
      const blobId = randomId(16);
      await saveBlob(dek, blobId, pending.bytes);
      if (file) deleteBlob(file.blobId).catch(() => {});
      file = { blobId, name: pending.name, mime: pending.mime };
    }
    const doc: IdDoc = {
      id: f.id ?? randomId(), createdAt: f.createdAt ?? new Date().toISOString(), source: f.source ?? { channel: 'manual' },
      type: f.type.trim(), number: f.number?.trim() || undefined, name: f.name?.trim() || undefined,
      validFrom: f.validFrom || undefined, validTo: f.validTo || undefined,
      extra: (f.extra ?? []).filter(e => e.value.trim() || e.label.trim()), file
    };
    await update(d => { d.ids = [...(d.ids ?? []).filter(x => x.id !== doc.id), doc]; });
    toast('Saved — encrypted on this phone');
    onClose();
  };

  return (
    <Sheet open onClose={onClose} title={initial.id ? 'Edit ID' : 'Add an ID'}>
      <input ref={fileRef} type="file" accept="application/pdf,image/*" className="hidden" onChange={e => { const x = e.target.files?.[0]; if (x) read(x); e.target.value = ''; }} />
      <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => { const x = e.target.files?.[0]; if (x) read(x); e.target.value = ''; }} />
      <div className="grid grid-cols-2 gap-2.5">
        <Button variant="secondary" disabled={!!busy} onClick={() => fileRef.current?.click()}><FileUp size={16} /> PDF or photo</Button>
        <Button variant="secondary" disabled={!!busy} onClick={() => camRef.current?.click()}><Camera size={16} /> Take photo</Button>
      </div>
      {busy && <div className="mt-3 flex items-center gap-2 rounded-2xl bg-[#191714]/[.04] p-3 text-[12.5px] font-semibold"><Loader2 size={15} className="spin" />{busy}</div>}
      {pending && !busy && <div className="mt-2 text-[12px] text-[#6E675D]">Attached: {pending.name} (saved encrypted with the ID)</div>}
      <div className="mt-4 space-y-3">
        <Field label="ID type"><input className="field" list="id-types" placeholder="Passport, Aadhaar, Emirates ID…" value={f.type ?? ''} onChange={set('type')} /></Field>
        <datalist id="id-types">{SUGGEST.map(s => <option key={s} value={s} />)}</datalist>
        <Field label="ID number"><input className="field" value={f.number ?? ''} onChange={set('number')} /></Field>
        <Field label="Full name as per ID"><input className="field" value={f.name ?? ''} onChange={set('name')} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Valid from"><input className="field" type="date" value={f.validFrom ?? ''} onChange={set('validFrom')} /></Field>
          <Field label="Valid to"><input className="field" type="date" value={f.validTo ?? ''} onChange={set('validTo')} /></Field>
        </div>
        <div className="text-[12px] font-semibold text-[#6E675D]">Additional details</div>
        {(f.extra ?? []).map((e, i) => (
          <div key={i} className="flex gap-2">
            <input className="field !w-[40%]" placeholder="Label" value={e.label} onChange={ev => setF(x => ({ ...x, extra: x.extra!.map((y, j) => j === i ? { ...y, label: ev.target.value } : y) }))} />
            <input className="field" placeholder="Value" value={e.value} onChange={ev => setF(x => ({ ...x, extra: x.extra!.map((y, j) => j === i ? { ...y, value: ev.target.value } : y) }))} />
            <button aria-label="Remove" onClick={() => setF(x => ({ ...x, extra: x.extra!.filter((_, j) => j !== i) }))} className="grid w-10 shrink-0 place-items-center text-[#6E675D]"><X size={16} /></button>
          </div>
        ))}
        <button onClick={() => setF(x => ({ ...x, extra: [...(x.extra ?? []), { label: '', value: '' }] }))} className="text-[13px] font-semibold underline">+ Add a field (e.g. place of issue, file number)</button>
      </div>
      <Button full className="mt-5" disabled={!!busy} onClick={save}><Check size={16} /> Save ID</Button>
    </Sheet>
  );
}
