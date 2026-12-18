// Documents uploaded in the app (insurance policies, IDs): Navras's engine reads the text (from the PDF
// or the phone's text recognition), and only values that are written in the document are used:
// amounts and dates must appear in it, numbers and names must be found in it. The built-in readers
// fill whatever the engine did not find.
import { useStore } from './store';
export { groundPolicy, groundId, mergeReadings } from './docgrounding';

/** Asks the engine through the first inbox's address (its token is the authority). */
export async function readDocWithEngine(kind: 'policy' | 'id', text: string): Promise<Record<string, any> | undefined> {
  const d = useStore.getState().data;
  const mb = d.mailboxes.find(m => m.relayToken && !m.sample && m.status !== 'revoked');
  if (!d.settings.relayUrl || !mb || text.replace(/\s/g, '').length < 20) return undefined;
  try {
    const r = await fetch(`${d.settings.relayUrl.replace(/\/$/, '')}/v1/read-doc/${encodeURIComponent(mb.alias.split('@')[0].toLowerCase())}`, {
      method: 'POST', headers: { authorization: `Bearer ${mb.relayToken}`, 'content-type': 'application/json' }, body: JSON.stringify({ kind, text: text.slice(0, 12000) })
    });
    if (!r.ok) return undefined;
    return ((await r.json()) as { result?: Record<string, any> }).result;
  } catch { return undefined; }
}

