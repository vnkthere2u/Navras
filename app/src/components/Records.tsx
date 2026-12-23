// A small kit for "records" (insurance policies, deposits, loans): a detail view where every
// field has a copy button, and an edit form generated from a field list.

import { useRef, useState, type ReactNode } from 'react';
import { Copy, Check, Pencil, Trash2, FileUp, Loader2, Eye, Share2 } from 'lucide-react';
import { useStore } from '../lib/store';
import { Sheet, Field, Button } from './ui';
import { MoneyText } from './Amt';
import { loadBlob } from '../lib/vault';
import { ampm } from '../lib/format';

export interface FieldSpec { key: string; label: string; kind?: 'text' | 'number' | 'date' | 'time' | 'select' | 'money' | 'percent'; options?: [string, string][]; placeholder?: string; half?: boolean; currencyKey?: string }

export const dmy = (iso?: string) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');

export function CopyLine({ label, value, display }: { label: string; value?: string | number; display?: ReactNode }) {
  const [done, setDone] = useState(false);
  if (value == null || value === '') return null;
  return (
    <div className="flex items-center gap-3 border-b border-[#EAE2D7] py-3 last:border-0">
      <div className="min-w-0 flex-1"><div className="text-[11.5px] font-semibold text-[#6E675D]">{label}</div><div className="num text-[15px] font-bold break-words">{display ?? value}</div></div>
      <button aria-label={`Copy ${label}`} onClick={() => navigator.clipboard?.writeText(String(value)).then(() => { setDone(true); setTimeout(() => setDone(false), 1300); })}
        className="pressable grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#191714]/[.05]">{done ? <Check size={16} className="text-[#2F6B2A]" /> : <Copy size={16} />}</button>
    </div>
  );
}

/** Detail sheet: copyable lines for every filled field, plus any extra content. */
export function RecordView({ title, fields, rec, currency, top, onEdit, onDelete, onClose, file, actions }: {
  title: string; fields: FieldSpec[]; rec: Record<string, any>; currency?: string; top?: ReactNode; onEdit: () => void; onDelete: () => void; onClose: () => void; actions?: ReactNode;
  file?: { blobId: string; name: string; mime: string };
}) {
  const [imgs, setImgs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const show = async () => {
    const dek = useStore.getState().dek;
    if (!dek || !file) return;
    setBusy(true);
    try {
      const bytes = await loadBlob(dek, file.blobId);
      if (!bytes) return;
      if (file.mime === 'application/pdf') {
        const { renderPdfPages, extractPdfText } = await import('../lib/ingest/pdf');
        const pw = (await extractPdfText(bytes.slice(), useStore.getState().data.identity).catch(() => undefined))?.usedPassword;
        setImgs((await renderPdfPages(bytes, pw, 6, 1.6)).map(b => URL.createObjectURL(b)));
      } else setImgs([URL.createObjectURL(new Blob([bytes as BlobPart], { type: file.mime }))]);
    } finally { setBusy(false); }
  };
  const share = async () => {
    const dek = useStore.getState().dek;
    if (!dek || !file) return;
    const bytes = await loadBlob(dek, file.blobId);
    if (!bytes) return;
    const f = new File([bytes as BlobPart], file.name, { type: file.mime });
    if ((navigator as any).canShare?.({ files: [f] })) { await (navigator as any).share({ files: [f], title }).catch(() => {}); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click();
  };
  const show1 = (f: FieldSpec) => {
    const v = rec[f.key];
    if (v == null || v === '') return undefined;
    if (f.kind === 'date') return { value: dmy(v), display: dmy(v) };
    if (f.kind === 'money') return { value: v, display: <MoneyText amount={+v} currency={(f.currencyKey ? rec[f.currencyKey] : undefined) || rec.currency || currency} decimals={Number.isInteger(+v) ? 0 : 2} /> };
    if (f.kind === 'percent') return { value: `${v}%`, display: `${v}% a year` };
    if (f.kind === 'time') return { value: ampm(v) };
    if (f.kind === 'select') return { value: f.options?.find(o => o[0] === v)?.[1] ?? v };
    return { value: v };
  };
  return (
    <Sheet open onClose={() => { imgs.forEach(u => URL.revokeObjectURL(u)); onClose(); }} title={title}>
      {top}
      <div className="rounded-2xl bg-white px-4 ring-1 ring-[#191714]/[.06]">
        {fields.map(f => { const x = show1(f); return x ? <CopyLine key={f.key} label={f.label} value={x.value} display={x.display} /> : null; })}
        {(rec.extra ?? []).map((e: any, i: number) => <CopyLine key={i} label={e.label || 'Note'} value={e.value} />)}
      </div>
      {imgs.length > 0 && <div className="mt-3 space-y-2">{imgs.map((u, i) => <img key={i} src={u} alt={`Page ${i + 1}`} className="w-full rounded-2xl ring-1 ring-[#191714]/10" />)}</div>}
      <div className="mt-4 space-y-2.5">
        {file && !imgs.length && <Button full variant="secondary" disabled={busy} onClick={show}>{busy ? <Loader2 size={16} className="spin" /> : <Eye size={16} />} Show the document</Button>}
        {file && <Button full variant="secondary" onClick={share}><Share2 size={16} /> Save or share the document</Button>}
        {actions}
        <Button full variant="secondary" onClick={onEdit}><Pencil size={16} /> Edit</Button>
        <Button full variant="danger" onClick={() => { onDelete(); onClose(); }}><Trash2 size={16} /> Remove</Button>
      </div>
    </Sheet>
  );
}

/** Edit form generated from the field list. `read` (optional) fills fields from a PDF/photo. */
export function RecordEditor({ title, fields: allFields, initial, onSave, onClose, read, note }: {
  title: string; fields: FieldSpec[] | ((rec: Record<string, any>) => FieldSpec[]); initial: Record<string, any>; onSave: (rec: Record<string, any>, file?: { bytes: Uint8Array; name: string; mime: string }) => Promise<void> | void; onClose: () => void;
  read?: (file: File, progress: (s: string) => void) => Promise<Record<string, any>>; note?: ReactNode;
}) {
  const [f, setF] = useState<Record<string, any>>({ extra: [], ...initial });
  const fields = typeof allFields === 'function' ? allFields(f) : allFields;
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState<{ bytes: Uint8Array; name: string; mime: string } | undefined>();
  const ref = useRef<HTMLInputElement>(null);
  // Numbers stay as typed ("7." while typing 7.25) and are converted on Save.
  const set = (k: string, kind?: FieldSpec['kind']) => (e: { target: { value: string } }) => setF(x => ({ ...x, [k]: ['number', 'money', 'percent'].includes(kind ?? '') ? e.target.value.replace(/[^\d.,]/g, '') : e.target.value }));
  const numeric = (rec: Record<string, any>) => Object.fromEntries(Object.entries(rec).map(([k, v]) => {
    const spec = fields.find(s => s.key === k);
    if (!['number', 'money', 'percent'].includes(spec?.kind ?? '') || typeof v !== 'string') return [k, v];
    const n = parseFloat(v.replace(/,/g, ''));
    return [k, Number.isFinite(n) ? n : undefined];
  }));
  const pick = async (file: File) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    setPending({ bytes, name: file.name, mime: file.type || 'application/pdf' });
    if (!read) return;
    try {
      setBusy('Reading it on this phone…');
      const got = await read(file, setBusy);
      setF(x => ({ ...Object.fromEntries(Object.entries(got).filter(([, v]) => v != null && v !== '')), ...Object.fromEntries(Object.entries(x).filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length))) }));
      useStore.getState().toast(`${Object.values(got).filter(v => v != null && v !== '').length} details filled in — please check them`);
    } catch (e: any) { useStore.getState().toast(`Couldn’t read it: ${e?.message ?? e}`, 'warn'); }
    finally { setBusy(null); }
  };
  return (
    <Sheet open onClose={onClose} title={title}>
      {note}
      {read && (
        <>
          <input ref={ref} type="file" accept="application/pdf,image/*" className="hidden" onChange={e => { const x = e.target.files?.[0]; if (x) pick(x); e.target.value = ''; }} />
          <Button full variant="secondary" disabled={!!busy} onClick={() => ref.current?.click()}>{busy ? <Loader2 size={16} className="spin" /> : <FileUp size={16} />} {busy ?? 'Fill from the policy PDF or a photo'}</Button>
          {pending && !busy && <div className="mt-1.5 text-[12px] text-[#6E675D]">Attached: {pending.name} (kept encrypted with it)</div>}
        </>
      )}
      <div className="mt-3 grid grid-cols-2 gap-3">
        {fields.map(s => (
          <div key={s.key} className={s.half ? '' : 'col-span-2'}>
            <Field label={s.label}>
              {s.kind === 'select'
                ? <select className="field" value={f[s.key] ?? ''} onChange={set(s.key)}>{s.options!.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                : <input className="field" placeholder={s.placeholder} type={s.kind === 'date' ? 'date' : s.kind === 'time' ? 'time' : 'text'} inputMode={s.kind === 'number' ? 'numeric' : ['money', 'percent'].includes(s.kind ?? '') ? 'decimal' : undefined} value={f[s.key] ?? ''} onChange={set(s.key, s.kind)} />}
            </Field>
          </div>
        ))}
      </div>
      <Button full className="mt-5" disabled={!!busy} onClick={async () => { await onSave(numeric(f), pending); onClose(); }}><Check size={16} /> Save</Button>
    </Sheet>
  );
}

/** A list of stored documents (tickets, invoices…): view each inline, or save/share it. */
export function DocFiles({ files, title = 'Documents' }: { files: { blobId: string; name: string; mime: string }[]; title?: string }) {
  const [shown, setShown] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const bytes = async (id: string) => { const dek = useStore.getState().dek; return dek ? loadBlob(dek, id) : undefined; };
  const view = async (f: { blobId: string; name: string; mime: string }) => {
    if (shown[f.blobId]) { setShown(s => { const n = { ...s }; n[f.blobId].forEach(u => URL.revokeObjectURL(u)); delete n[f.blobId]; return n; }); return; }
    setBusy(f.blobId);
    try {
      const b = await bytes(f.blobId);
      if (!b) return;
      let urls: string[];
      if (f.mime === 'application/pdf') {
        const { renderPdfPages, extractPdfText } = await import('../lib/ingest/pdf');
        const pw = (await extractPdfText(b.slice(), useStore.getState().data.identity).catch(() => undefined))?.usedPassword;
        urls = (await renderPdfPages(b, pw, 6, 1.6)).map(x => URL.createObjectURL(x));
      } else urls = [URL.createObjectURL(new Blob([b as BlobPart], { type: f.mime }))];
      setShown(s => ({ ...s, [f.blobId]: urls }));
    } catch (e: any) { useStore.getState().toast(`Couldn’t open it: ${e?.message ?? e}`, 'err'); }
    finally { setBusy(null); }
  };
  const share = async (f: { blobId: string; name: string; mime: string }) => {
    const b = await bytes(f.blobId);
    if (!b) return;
    const file = new File([b as BlobPart], f.name, { type: f.mime });
    if ((navigator as any).canShare?.({ files: [file] })) { await (navigator as any).share({ files: [file], title: f.name }).catch(() => {}); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = f.name; a.click();
  };
  if (!files.length) return null;
  return (
    <div className="mb-4 rounded-2xl bg-white p-4 ring-1 ring-[#191714]/[.06]">
      <div className="kicker mb-2">{title} · {files.length}</div>
      {files.map(f => (
        <div key={f.blobId} className="border-b border-[#EAE2D7] py-2 last:border-0">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{f.name}</div>
            <button onClick={() => view(f)} className="pressable rounded-xl bg-[#191714]/[.06] px-3 py-1.5 text-[12.5px] font-semibold">{busy === f.blobId ? <Loader2 size={14} className="spin" /> : shown[f.blobId] ? 'Hide' : 'View'}</button>
            <button onClick={() => share(f)} aria-label={`Save or share ${f.name}`} className="pressable grid h-8 w-8 place-items-center rounded-xl bg-[#191714]/[.06]"><Share2 size={14} /></button>
          </div>
          {shown[f.blobId] && <div className="mt-2 space-y-2">{shown[f.blobId].map((u, i) => <img key={i} src={u} alt={`${f.name} page ${i + 1}`} className="w-full rounded-xl ring-1 ring-[#191714]/10" />)}</div>}
        </div>
      ))}
    </div>
  );
}
