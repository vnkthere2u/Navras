// Shown in a browser tab opened from a shared link: steer people to the Navras app they already have,
// so the same phone doesn't end up with two separate Navras accounts (browser + home-screen app).
import { useEffect, useState } from 'react';
import { Copy, Check, Smartphone } from 'lucide-react';
import { appInstalled, shareUrlOf } from '../lib/sharelink';
import { isIOS } from './PlatformGuide';
import { Button } from './ui';

export function OpenInApp({ share }: { share: { id: string; key: string } }) {
  const [copied, setCopied] = useState(false);
  const [installed, setInstalled] = useState(false);
  useEffect(() => { appInstalled().then(setInstalled); }, []);
  const copy = () => navigator.clipboard?.writeText(shareUrlOf(share)).then(() => setCopied(true)).catch(() => setCopied(true));
  return (
    <div className="rounded-2xl bg-white p-4 shadow-[0_10px_28px_-20px_rgba(80,50,30,.35)]">
      <div className="flex items-center gap-2 text-[14.5px] font-bold"><Smartphone size={17} /> {installed ? 'Navras is installed on this phone' : 'Have the Navras app on this phone?'}</div>
      <p className="mt-1 text-[12.5px] text-[#6E675D]">Open it there, so it joins your own Navras instead of starting a second one in this browser.</p>
      <Button full className="mt-3" onClick={copy}>{copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Link copied' : 'Copy link for the app'}</Button>
      {copied && (
        <ol className="mt-3 list-decimal space-y-1 pl-4 text-[12.5px] text-[#3d352f]">
          <li>Open <b>Navras</b> from your home screen.</li>
          <li>Tap the <b>Add or search</b> bar and paste. It offers “Open shared item”.</li>
          {!isIOS() && <li className="text-[#6E675D]">Or, in this browser, tap <b>⋮</b> (top right) → <b>Open in Navras</b> if you see it.</li>}
        </ol>
      )}
    </div>
  );
}
