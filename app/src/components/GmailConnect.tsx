// PARKED for the final build: one-tap Gmail setup through Google sign-in (needs a Google OAuth
// client ID and Google's review of the Gmail settings scopes). Not imported anywhere, so it is
// not part of the app bundle. To re-enable: render <GmailConnect id={mb.id} /> in MailboxDetail
// and bring back the client-ID field in Settings.
import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2 } from 'lucide-react';
import { useStore } from '../lib/store';
import { gmailClientId, preloadGoogle, requestGmailAccess, revokeGmailAccess, addForwardingAddress, forwardingStatus, ensureForwardFilter, relayConfirm } from '../lib/gmail';
import { gmailQuery } from '../lib/filters';
import { Button, Card } from './ui';

type GStep = 'idle' | 'signin' | 'adding' | 'waiting' | 'confirming' | 'filter' | 'done' | 'error';
const GSTEPS: [GStep, string][] = [['signin', 'Sign in with Google'], ['adding', 'Add your Navras address to Gmail'], ['waiting', 'Receive Gmail’s confirmation'], ['confirming', 'Confirm it'], ['filter', 'Create the forwarding filter']];

/** One-tap Gmail setup: sign in, allow "manage Gmail settings", and Navras does the rest. */
export function GmailConnect({ id }: { id: string }) {
  const mb = useStore(s => s.data.mailboxes.find(m => m.id === id))!;
  const settings = useStore(s => s.data.settings);
  const senders = useStore(s => s.data.senders);
  const update = useStore(s => s.update);
  const clientId = gmailClientId(settings.googleClientId);
  const [step, setStep] = useState<GStep>(mb.connected?.filter ? 'done' : 'idle');
  const [msg, setMsg] = useState('');
  const [manualLink, setManualLink] = useState<string | undefined>();
  useEffect(() => { if (clientId) preloadGoogle().catch(() => {}); }, [clientId]);

  if (!clientId) return null;

  const run = async () => {
    setMsg(''); setManualLink(undefined);
    let token = '';
    try {
      setStep('signin');
      token = await requestGmailAccess(clientId, mb.address);
      setStep('adding');
      let st = await addForwardingAddress(token, mb.alias);
      if (st !== 'accepted') {
        // Gmail emails a confirmation to the Navras address; the phone collects it from the relay.
        setStep('waiting');
        const t0 = Date.now();
        let link: string | undefined;
        while (Date.now() - t0 < 180e3) {
          await useStore.getState().syncAll(true).catch(() => {});
          link = useStore.getState().data.mailboxes.find(m => m.id === id)?.verification?.link;
          if (link) break;
          st = await forwardingStatus(token, mb.alias);
          if (st === 'accepted') break;
          await new Promise(r => setTimeout(r, 4000));
        }
        if (st !== 'accepted') {
          if (!link) throw new Error('Gmail’s confirmation email hasn’t arrived yet. Wait a minute and tap Connect again.');
          setStep('confirming');
          await relayConfirm(settings.relayUrl!, link);
          for (let i = 0; i < 8 && st !== 'accepted'; i++) { await new Promise(r => setTimeout(r, 2500)); st = await forwardingStatus(token, mb.alias); }
          if (st !== 'accepted') {
            // Fall back to one tap on Google's own page, then keep checking.
            setManualLink(link);
            for (let i = 0; i < 60 && st !== 'accepted'; i++) { await new Promise(r => setTimeout(r, 3000)); st = await forwardingStatus(token, mb.alias); }
            if (st !== 'accepted') throw new Error('Gmail is still waiting for the confirmation. Tap the button to confirm, then tap Connect again.');
          }
        }
      }
      setStep('filter');
      await ensureForwardFilter(token, mb.alias, gmailQuery(senders.filter(s => s.decision === 'ignore').map(s => s.sender)));
      await update(d => { const m = d.mailboxes.find(x => x.id === id); if (m) { m.connected = { via: 'gmail-api', forwarding: 'accepted', filter: true, at: new Date().toISOString() }; if (m.status === 'pending') m.status = 'live'; } });
      setStep('done');
      setManualLink(undefined);
    } catch (e: any) {
      setMsg(e?.message ?? String(e));
      setStep('error');
    } finally {
      if (token) revokeGmailAccess(token);
    }
  };

  const idx = GSTEPS.findIndex(([k]) => k === step);
  return (
    <Card className="p-5">
      {step === 'done' ? (
        <>
          <div className="flex items-center gap-2 text-[15px] font-bold text-[#2F6B2A]"><CheckCircle2 size={19} /> Gmail is connected</div>
          <p className="mt-1 text-[12.5px] leading-relaxed text-slate-500">Bills, statements, receipts and bookings now forward here automatically. OTP and login emails are excluded. Navras’ access to your Gmail settings has already been given up.</p>
          <button onClick={run} className="mt-3 text-[12.5px] font-semibold underline">Run setup again</button>
        </>
      ) : (
        <>
          <div className="text-[15px] font-bold">Connect Gmail in one tap</div>
          <p className="mt-1 text-[12.5px] leading-relaxed text-slate-500">Google will ask you to allow Navras to <b>manage your Gmail settings</b>. That lets it add the forwarding address and filter for you. It cannot read your emails, and the access is given up as soon as setup finishes.</p>
          {step !== 'idle' && (
            <ol className="mt-4 space-y-2">
              {GSTEPS.map(([k, label], i) => (
                <li key={k} className="flex items-center gap-2.5 text-[13px]">
                  {step === 'error' && i === Math.max(0, idx) ? <AlertTriangle size={16} className="text-[#B4441C]" /> : i < idx ? <CheckCircle2 size={16} className="text-[#2F6B2A]" /> : i === idx ? <Loader2 size={16} className="spin" /> : <span className="h-4 w-4 rounded-full border border-slate-300" />}
                  <span className={i <= idx ? 'font-semibold' : 'text-slate-400'}>{label}</span>
                </li>
              ))}
            </ol>
          )}
          {manualLink && <Button full variant="secondary" className="mt-3" onClick={() => window.open(manualLink, '_blank')}><ExternalLink size={16} /> Tap “Confirm” on Google’s page</Button>}
          {msg && <div className="mt-3 rounded-xl bg-[#F6D3C8]/60 p-3 text-[12.5px] text-[#7A2E12]">{msg}</div>}
          <Button full className="mt-4" disabled={!['idle', 'error'].includes(step)} onClick={run}>
            {['idle', 'error'].includes(step) ? <><GoogleG /> {step === 'error' ? 'Try again' : 'Connect Gmail'}</> : <><Loader2 size={16} className="spin" /> Setting up…</>}
          </Button>
        </>
      )}
    </Card>
  );
}

const GoogleG = () => (
  <svg width="17" height="17" viewBox="0 0 48 48" aria-hidden><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
);

