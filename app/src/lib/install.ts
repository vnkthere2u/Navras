// Installing Navras as a home-screen app. Chrome on Android offers a one-tap install prompt; we keep
// it so the setup checklist can show an "Install app" button. iPhone has no prompt: Share → Add to
// Home Screen is the only way.
import { isStandalone } from './sharelink';

type Prompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
let deferred: Prompt | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(f => f());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e as Prompt; emit(); });
  window.addEventListener('appinstalled', () => { deferred = null; localStorage.setItem('navras.installed', '1'); emit(); });
}

export const canPromptInstall = () => !!deferred;
export const onInstallChange = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

/** Shows Chrome's install dialog. True if the user accepted. */
export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  const d = deferred;
  deferred = null;
  await d.prompt();
  const { outcome } = await d.userChoice;
  if (outcome === 'accepted') localStorage.setItem('navras.installed', '1');
  emit();
  return outcome === 'accepted';
}

/** Running as the installed app, or the browser told us it was installed from here. */
export function appInstalled() {
  if (typeof window === 'undefined') return false;
  try { return isStandalone() || localStorage.getItem('navras.installed') === '1'; } catch { return false; }
}
