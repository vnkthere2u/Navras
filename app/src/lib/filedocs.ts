// One way in for documents: a file shared from another app (WhatsApp, Files, mail) or picked with
// "Add → Upload document". Each is read, reviewed and filed on its card; the person is told where.
import { useStore } from './store';
import { section } from './sections';

export async function fileDocuments(files: File[]): Promise<void> {
  const st = useStore.getState();
  if (!files.length) return;
  st.toast(files.length > 1 ? `Reading ${files.length} files on this phone…` : 'Reading it on this phone…');
  const rs = await st.ingestFiles(files);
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
