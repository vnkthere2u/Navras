// One way in for documents: a file shared from another app (WhatsApp, Files, mail) or picked with
// "Add → Upload document". Each is read, reviewed and filed on its card; the person is told where.
import { useStore } from './store';
import { section } from './sections';
import { queuedFiles, dropQueued, queueFiles } from './share';

export async function fileDocuments(files: File[], keys?: string[]): Promise<void> {
  const st = useStore.getState();
  if (!files.length) return;
  // Progress shows in the bar at the top (WorkBar) while the files are read.
  const rs = await st.ingestFiles(files, undefined, keys);
  const filed = rs.flatMap(r => r.autoCommit), waiting = rs.flatMap(r => r.items.filter(i => !i.locked)), locked = rs.some(r => r.lockedPdf?.length || r.items.some(i => i.locked));
  const where = (p: { entity: { type: string }; section: string }) => p.entity.type === 'ticket' ? 'Events' : p.entity.type === 'policy' ? 'Insurance' : p.entity.type === 'iddoc' ? 'IDs' : section(p.section as any).label;
  if (filed.length && !waiting.length && !locked) {
    st.toast(`Saved to ${[...new Set(filed.map(where))].join(', ')}: ${filed.map(f => f.summary.split(' · ')[0]).join(', ')}`, 'ok');
    const first = filed[0];
    if (first.entity.type === 'ticket') sessionStorage.setItem('navras.travelTab', 'tickets');
    if (first.entity.type === 'trip') sessionStorage.setItem('navras.travelTab', 'trips');
    if (first.entity.type === 'policy') sessionStorage.setItem('navras.notesTab', 'insurance');
    if (first.entity.type === 'iddoc') sessionStorage.setItem('navras.notesTab', 'ids');
    st.go({ name: first.section as any });
  } else if (waiting.length || locked) {
    st.toast(locked && !waiting.length ? 'The PDF is password-protected — open Review to unlock it' : `${filed.length ? `${filed.length} saved; ` : ''}${waiting.length} to check in Review`, 'ok');
    st.go({ name: 'inbox' });
  } else st.toast(rs.flatMap(r => r.log)[0] ?? 'Nothing could be read from that file', 'warn');
}

let running: Promise<void> | undefined;
/** Reads every file waiting in the queue (shared from another app, or picked with Upload document),
 *  one at a time; each leaves the queue only once its result is saved. Picked up again whenever Navras
 *  opens, so a file is never lost to the app closing. Shared text is handed to `onText`. */
export function processQueue(onText?: (items: { key: string; file: File }[]) => Promise<void>): Promise<void> {
  if (running) return running;
  running = (async () => {
    try {
      for (let round = 0; round < 3; round++) {
        const all = await queuedFiles();
        if (!all.length) return;
        const texts = all.filter(q => q.text), files = all.filter(q => !q.text);
        if (texts.length) { if (onText) await onText(texts); for (const t of texts) await dropQueued(t.key); }
        if (!files.length) continue;
        const done = new Set(useStore.getState().data.queueDone ?? []);
        for (const q of files.filter(q => done.has(q.key))) await dropQueued(q.key);
        const todo = files.filter(q => !done.has(q.key));
        if (!todo.length) continue;
        await fileDocuments(todo.map(q => q.file), todo.map(q => q.key));
        // Saved: out of the queue.
        const saved = new Set(useStore.getState().data.queueDone ?? []);
        for (const q of todo) if (saved.has(q.key)) await dropQueued(q.key);
      }
    } finally { running = undefined; }
  })();
  return running;
}

/** Upload document: the picked files join the queue first, then are read. */
export async function uploadDocuments(files: File[]): Promise<void> {
  const keys = await queueFiles(files);
  if (keys.length) await processQueue();
  else await fileDocuments(files);          // no Cache Storage (very old browser): read directly
}
