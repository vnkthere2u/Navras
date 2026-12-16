import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useStore } from '../lib/store';
import { googleConnectLink, googleStatus, useGoogleEnabled, GMAIL_CONNECT_URL, gmailConnectUrl } from '../lib/connect';
import type { Mailbox } from '../lib/types';
import { Button } from './ui';

/** Google's "G". */
export const GoogleMark = () => (
  <svg width="17" height="17" viewBox="0 0 48 48" aria-hidden><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" /><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" /><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" /><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" /></svg>
);

/** Open a link outside the installed app (Google sign-in does not run inside it). */
function openOutside(url: string) {
  const w = window.open(url, '_blank', 'noopener');
  if (!w) location.href = url;
}

/** The one way to connect Gmail (and Google Calendar): Google's own sign-in, any account. */
export function ContinueWithGoogle({ mb, label = 'Continue with Google' }: { mb: Mailbox; label?: string }) {
  const relay = useStore(s => s.data.settings.relayUrl);
  const toast = useStore(s => s.toast);
  const on = useGoogleEnabled(relay);
  const [busy, setBusy] = useState(false);
  // Waiting for Google (opened in another window): said plainly, so nobody starts a second time.
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 5000); return () => clearInterval(t); }, []);
  const waiting = Date.now() - Number(sessionStorage.getItem('navras.gconnecting') ?? 0) < 3 * 60e3 && mb.connected?.via !== 'google';
  const go = async () => {
    if (!on) { if (GMAIL_CONNECT_URL) openOutside(gmailConnectUrl(mb.alias)); return; }
    setBusy(true);
    try { sessionStorage.setItem('navras.gconnecting', String(Date.now())); openOutside(await googleConnectLink(relay!, mb)); } catch (e: any) { toast(e?.message ?? 'Couldn’t start. Please try again.', 'err'); } finally { setBusy(false); }
  };
  if (waiting && !busy) return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 rounded-xl bg-[#F1EEE8] px-3.5 py-3 text-[13px] font-semibold"><Loader2 size={15} className="spin" /> Waiting for Google… finish there, then come back here</div>
      <button className="text-left text-[12px] font-semibold text-[#6E675D] underline" onClick={() => { sessionStorage.removeItem('navras.gconnecting'); go(); }}>Start again</button>
    </div>
  );
  return <Button onClick={go} disabled={busy || on === undefined}>{busy ? <Loader2 size={16} className="spin" /> : <GoogleMark />} {label}</Button>;
}

/** While an inbox isn't connected yet (or on its page), check with the relay and record the Google
 *  connection on this phone, so the setup step ticks itself, even if Google sent the person back to
 *  a different browser than the app. */
export function useGoogleConnection(mb: Mailbox, poll: boolean) {
  const relay = useStore(s => s.data.settings.relayUrl);
  const update = useStore(s => s.update);
  const on = useGoogleEnabled(relay);
  useEffect(() => {
    if (!on || !relay || !mb.relayToken || mb.sample) return;
    let stop = false;
    const check = async () => {
      if (document.hidden) return;
      const st = await googleStatus(relay, mb);
      if (stop || !st) return;
      const cur = useStore.getState().data.mailboxes.find(x => x.id === mb.id)?.connected;
      if (st.connected || st.email) {
        const next = { via: 'google' as const, forwarding: 'accepted' as const, filter: true, at: cur?.via === 'google' ? cur.at : new Date().toISOString(), account: st.email, calendar: st.calendar, error: st.error };
        if (!cur || cur.via !== 'google' || cur.account !== next.account || cur.calendar !== next.calendar || cur.error !== next.error) {
          const first = cur?.via !== 'google';
          await update(d => { const m = d.mailboxes.find(x => x.id === mb.id); if (m) { m.connected = next; m.setup = [...new Set([...(m.setup ?? []), 'connect'])]; } });
          if (first) { sessionStorage.removeItem('navras.gconnecting'); useStore.getState().toast('Gmail connected. Reading the last 7 days now.'); useStore.getState().syncAll(true).catch(() => {}); }
        }
      } else if (cur?.via === 'google') {
        await update(d => { const m = d.mailboxes.find(x => x.id === mb.id); if (m) m.connected = undefined; });
      }
    };
    check();
    // Only while someone is in the middle of connecting (5 minutes after tapping Continue with Google),
    // every 10 s: an open setup screen must not keep asking the server all day.
    const connecting = () => Date.now() - Number(sessionStorage.getItem('navras.gconnecting') ?? 0) < 5 * 60e3;
    const t = poll ? setInterval(() => { if (connecting()) check(); }, 10000) : undefined;
    const vis = () => { if (!document.hidden) check(); };
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('focus', vis);
    return () => { stop = true; if (t) clearInterval(t); document.removeEventListener('visibilitychange', vis); window.removeEventListener('focus', vis); };
  }, [on, relay, mb.id, poll]); // eslint-disable-line
}

