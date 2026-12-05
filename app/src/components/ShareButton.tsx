import { useState } from 'react';
import { Share2, Loader2, Copy, Check } from 'lucide-react';
import { useStore } from '../lib/store';
import { createShareLink, withFiles, whatsappShare, type SharePackage } from '../lib/sharelink';
import { Button } from './ui';

/** "Share read-only": makes an encrypted link, then a WhatsApp button (a fresh tap, so it always opens). */
export function ShareButton({ build, files }: { build: () => Omit<SharePackage, 'files' | 'sharedAt' | 'from' | 'v'>; files?: { blobId: string; name: string; mime: string }[] }) {
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<{ url: string; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const make = async () => {
    const st = useStore.getState();
    if (!st.data.settings.relayUrl || !st.dek) { st.toast('Sharing needs the relay URL (Settings → Advanced)', 'warn'); return; }
    setBusy(true);
    try {
      const base = build();
      const from = st.data.identity.fullName?.split(' ')[0];
      const pkg: SharePackage = { v: 1, ...base, from, files: await withFiles(st.dek, files), sharedAt: new Date().toISOString() };
      const url = await createShareLink(pkg, st.data.settings.relayUrl);
      setLink({ url, text: `${from ? `${from} shared` : 'Shared'} “${pkg.title}” with you on Navras${pkg.files.length ? `, with ${pkg.files.length} document${pkg.files.length > 1 ? 's' : ''}` : ''}. Open it, then tap “Add to my Navras” to get reminders too: ${url}` });
    } catch (e: any) { st.toast(e?.message ?? 'Couldn’t share', 'err'); }
    setBusy(false);
  };
  if (!link) return <Button full variant="secondary" disabled={busy} onClick={make}>{busy ? <Loader2 size={16} className="spin" /> : <Share2 size={16} />} Share</Button>;
  return (
    <div className="space-y-2 rounded-2xl bg-[#CBE4DD]/50 p-3">
      <div className="text-[12px] text-[#3d352f]">Link ready, valid 30 days and encrypted (our server can’t read it). They can view it, or add it to their own Navras with reminders — it will always show as yours.</div>
      <Button full onClick={() => whatsappShare(link.text)} className="!bg-[#25D366] !text-white">Send on WhatsApp</Button>
      <Button full variant="secondary" onClick={() => navigator.clipboard?.writeText(link.text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>{copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Copied' : 'Copy link'}</Button>
    </div>
  );
}
