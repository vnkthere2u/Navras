// Open a shared link inside the app (pasted, or carried over from a browser tab).
import { useStore } from './store';
import { openShareLink } from './sharelink';

export async function receiveShare(p: { id: string; key: string }): Promise<boolean> {
  const st = useStore.getState();
  const relay = st.data.settings.relayUrl;
  if (!relay) { st.toast('Can’t open the shared item: no relay configured', 'err'); return false; }
  try {
    const pkg = await openShareLink(p.id, p.key, relay);
    const id = await st.importShare(pkg);
    useStore.setState({ route: { name: 'shared', id }, history: [{ name: 'today' }] });
    st.toast('Saved to “Shared with you”');
    return true;
  } catch (e: any) { st.toast(e?.message ?? 'Couldn’t open the shared item', 'err'); return false; }
}
