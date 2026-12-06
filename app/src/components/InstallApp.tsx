import { useEffect, useState, type ReactNode } from 'react';
import { Download, CheckCircle2, Share, Plus, MoreVertical } from 'lucide-react';
import { Sheet, Segmented, Button } from './ui';
import { Frame, Mark, MockThumb, N, type Mock } from './SetupMocks';
import { isIOS } from './PlatformGuide';
import { canPromptInstall, onInstallChange, promptInstall, appInstalled } from '../lib/install';
import { useStore } from '../lib/store';
import { NavrasMark } from './Art';

const Li = ({ n, children }: { n?: number; children: ReactNode }) => (
  <li className="flex gap-2">{n ? <N n={n} className="mt-[2px] shrink-0" /> : <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#191714]/40" />}<span>{children}</span></li>
);

// ---------- drawn sample screens ----------
const iosBar: Mock = {
  title: 'Safari: tap Share', h: 220, render: () => (
    <Frame h={220}>
      <div className="flex h-full flex-col bg-[#F6F1EA]">
        <div className="flex-1 p-3"><div className="flex items-center gap-2"><NavrasMark size={18} /><b>Navras</b></div><div className="mt-2 space-y-1.5">{[70, 90, 60, 80].map(w => <div key={w} className="h-2 rounded bg-[#191714]/10" style={{ width: `${w}%` }} />)}</div></div>
        <div className="mx-2 mb-1 rounded-xl bg-white px-3 py-1.5 text-center text-[10px] text-[#666] shadow">navras.org</div>
        <div className="flex items-center justify-around bg-[#f2f2f7] px-2 py-2.5 text-[#007aff]">
          <span>‹</span><span>›</span><Mark n={1}><Share size={16} /></Mark><span>⧉</span><span>☰</span>
        </div>
      </div>
    </Frame>
  )
};
const iosSheet: Mock = {
  title: 'Share sheet: Add to Home Screen', h: 250, render: () => (
    <Frame h={250}>
      <div className="h-full bg-[#f2f2f7] p-2.5">
        <div className="rounded-xl bg-white">
          {['Copy', 'Add to Reading List', 'Add Bookmark'].map(x => <div key={x} className="border-b border-[#eee] px-3 py-2">{x}</div>)}
          <div className="px-2 py-1.5"><Mark n={2} block><div className="flex items-center justify-between px-1 py-0.5"><span>Add to Home Screen</span><Plus size={13} /></div></Mark></div>
          <div className="px-3 py-2 text-[#999]">Find on Page</div>
        </div>
        <div className="mt-2.5 rounded-xl bg-white p-2.5">
          <div className="flex items-center justify-between"><span className="text-[#007aff]">Cancel</span><b>Add to Home Screen</b><Mark n={3}><span className="font-bold text-[#007aff]">Add</span></Mark></div>
          <div className="mt-2 flex items-center justify-between text-[10px]"><span>Open as Web App</span><span className="h-3.5 w-6 rounded-full bg-[#34c759]" /></div>
        </div>
      </div>
    </Frame>
  )
};
const androidMenu: Mock = {
  title: 'Chrome menu: Install and create shortcut', h: 260, render: () => (
    <Frame h={260}>
      <div className="relative h-full bg-[#F6F1EA]">
        <div className="flex items-center gap-2 bg-white px-2 py-2"><div className="flex-1 rounded-full bg-[#f1f3f4] px-3 py-1 text-[10px]">navras.org</div><Mark n={1}><MoreVertical size={14} /></Mark></div>
        <div className="absolute right-1.5 top-9 w-[178px] rounded-lg bg-white py-1 shadow-xl">
          {['Downloads', 'Bookmarks', 'Recent tabs', 'Share…', 'Find in page', 'Translate…'].map(x => <div key={x} className="px-3 py-1.5">{x}</div>)}
          <div className="px-1.5 py-1"><Mark n={2} block><div className="flex items-center gap-1.5 px-1.5 py-0.5"><Download size={12} /> Install and create shortcut</div></Mark></div>
          <div className="px-3 py-1.5">Desktop site</div>
        </div>
      </div>
    </Frame>
  )
};
const androidInstall: Mock = {
  title: 'Tap Install', h: 170, render: () => (
    <Frame h={170}>
      <div className="grid h-full place-items-center bg-black/40 p-3">
        <div className="w-full rounded-2xl bg-white p-3">
          <div className="text-[12px] font-bold">Install app?</div>
          <div className="mt-2 flex items-center gap-2"><NavrasMark size={18} /><span>Navras<br /><span className="text-[#999]">navras.org</span></span></div>
          <div className="mt-3 flex justify-end gap-3"><span className="text-[#1a73e8]">Cancel</span><Mark n={3}><span className="font-bold text-[#1a73e8]">Install</span></Mark></div>
        </div>
      </div>
    </Frame>
  )
};

/** Setup step 1: put Navras on the home screen. */
export function InstallSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const update = useStore(s => s.update);
  const [platform, setPlatform] = useState<'android' | 'ios'>(isIOS() ? 'ios' : 'android');
  const [canPrompt, setCanPrompt] = useState(canPromptInstall());
  useEffect(() => onInstallChange(() => setCanPrompt(canPromptInstall())), []);
  const done = () => update(d => { d.settings.appInstalled = true; }).then(onClose);
  const installed = appInstalled();

  return (
    <Sheet open={open} onClose={onClose} title="Install the Navras app">
      <p className="mb-3 text-[13px] text-[#6E675D]">The app opens from your home screen like any other app, works offline and can show reminders on your lock screen.</p>
      <Segmented value={platform} onChange={setPlatform} options={[{ value: 'android', label: 'Android' }, { value: 'ios', label: 'iPhone' }]} />
      <div className="mt-4 flex gap-3">
        {platform === 'ios' ? (
          <ol className="min-w-0 flex-1 space-y-2 text-[13px] leading-relaxed">
            <Li>Open <b>navras.org</b> in <b>Safari</b>.</Li>
            <Li n={1}>Tap <b>Share</b> at the bottom of the screen.</Li>
            <Li n={2}>Scroll down and tap <b>Add to Home Screen</b>.</Li>
            <Li n={3}>Keep <b>Open as Web App</b> on and tap <b>Add</b>.</Li>
            <Li>Open <b>Navras</b> from your home screen and continue there. On iPhone the app keeps its own data, separate from Safari.</Li>
          </ol>
        ) : (
          <ol className="min-w-0 flex-1 space-y-2 text-[13px] leading-relaxed">
            {canPrompt ? <Li>Tap <b>Install app</b> below, then <b>Install</b>. Or use Chrome’s <b>⋮</b> → <b>Install and create shortcut</b>.</Li> : <>
              <Li>Open <b>navras.org</b> in <b>Chrome</b>.</Li>
              <Li n={1}>Tap <b>⋮</b> at the top right.</Li>
              <Li n={2}>Tap <b>Install and create shortcut</b>.</Li>
              <Li n={3}>Tap <b>Install</b>.</Li>
            </>}
            <Li>Open <b>Navras</b> from your home screen.</Li>
          </ol>
        )}
        <div className="flex shrink-0 flex-col items-end gap-2.5">
          {(platform === 'ios' ? [iosBar, iosSheet] : canPrompt ? [] : [androidMenu, androidInstall]).map(m => <MockThumb key={m.title} mock={m} width={118} />)}
        </div>
      </div>
      <div className="mt-5 flex flex-col gap-2">
        {platform === 'android' && canPrompt && <Button full onClick={async () => { if (await promptInstall()) done(); }}><Download size={16} /> Install app</Button>}
        <Button full variant={platform === 'android' && canPrompt ? 'secondary' : 'primary'} onClick={done}><CheckCircle2 size={16} /> {installed ? 'Done' : 'Done, it’s installed'}</Button>
      </div>
    </Sheet>
  );
}
