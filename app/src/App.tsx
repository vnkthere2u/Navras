import { useEffect, useState } from 'react';
import { useStore, lastSync } from './lib/store';
import { setGrace, clearGrace } from './lib/vault';
import { Welcome, Lock } from './screens/Welcome';
import { Today } from './screens/Today';
import { Timeline } from './screens/Timeline';
import { CalendarView } from './screens/Calendar';
import { UpdatesScreen } from './components/Updates';
import { Shared } from './screens/Shared';
import { captureShareFromUrl, pendingShare, clearPendingShare, openShareLink } from './lib/sharelink';

// A shared link opened from WhatsApp: keep it until the app is set up / unlocked.
captureShareFromUrl();
// Opened from an update notification: show the Updates screen once unlocked.
if (new URLSearchParams(location.search).get('open') === 'updates') { sessionStorage.setItem('navras.open', 'updates'); history.replaceState(null, '', '/'); }
captureLinkFromUrl();
import { QuickTell } from './components/QuickTell';
import { Backdrop } from './components/Backdrop';
import { Tour } from './components/Tour';
import { SetupSuccess, type SetupSuccessInfo } from './components/SetupSuccess';
import { setupState } from './lib/setup';
import { ScreenGuard } from './components/ScreenGuard';
import { retryErase } from './lib/erase';
import { Money } from './screens/Money';
import { Investments } from './screens/Investments';
import { Bills, Subscriptions } from './screens/BillsSubs';
import { Travel } from './screens/Travel';
import { Notes } from './screens/HealthPeopleNotes';
import { Health } from './screens/Health';
import { Profile } from './screens/Profile';
import { Orders } from './screens/Orders';
import { People } from './screens/People';
import { Mailboxes, AddMailbox, MailboxDetail } from './screens/Mailboxes';
import { Inbox } from './screens/Inbox';
import { More } from './screens/More';
import { Settings, Privacy, Lab } from './screens/Settings';
import { TabBar } from './components/TabBar';
import { SectionPicker } from './components/SectionPicker';
import { QuickAdd } from './components/QuickAdd';
import { Toasts } from './components/ui';
import { takeSharedFiles, cleanSharedText, looksLikeInstructions, namesMissingFile } from './lib/share';
import { justUpdated } from './lib/update';
import { captureLinkFromUrl, pendingLink } from './lib/sync';

const AUTO_LOCK_MS = 5 * 60 * 1000; // never less than the 3-minute grace

export default function App() {
  const phase = useStore(s => s.phase);
  const route = useStore(s => s.route);
  const data = useStore(s => s.data);
  const boot = useStore(s => s.boot);
  const [adding, setAdding] = useState(false);
  const [sharedText, setSharedText] = useState<string | null>(null);
  const [success, setSuccess] = useState<SetupSuccessInfo | null>(null);
  useEffect(() => {
    const on = (e: Event) => setSuccess((e as CustomEvent<SetupSuccessInfo>).detail);
    window.addEventListener('navras:setup-success', on);
    return () => window.removeEventListener('navras:setup-success', on);
  }, []);
  const closeSuccess = () => {
    const first = success?.first;
    setSuccess(null);
    // First inbox connected: start the tour now, even if it was skipped earlier (e.g. it opened mid-setup).
    if (first) useStore.getState().update(d => { d.settings.tourDone = false; d.settings.tourReplay = true; }).then(() => useStore.setState({ route: { name: 'today' }, history: [] }));
  };

  useEffect(() => { boot(); }, [boot]);
  // Notification tapped while the app was already open.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const on = (e: MessageEvent) => { if (e.data?.type === 'navras-open') { sessionStorage.setItem('navras.open', 'updates'); if (useStore.getState().phase === 'ready') { sessionStorage.removeItem('navras.open'); useStore.getState().go({ name: 'updates' }); } } };
    navigator.serviceWorker.addEventListener('message', on);
    return () => navigator.serviceWorker.removeEventListener('message', on);
  }, []);
  const phaseNow = useStore(s => s.phase);
  useEffect(() => { if (phaseNow === 'ready' && sessionStorage.getItem('navras.open') === 'updates') { sessionStorage.removeItem('navras.open'); useStore.getState().go({ name: 'updates' }); } }, [phaseNow]);
  useEffect(() => { if (justUpdated()) setTimeout(() => useStore.getState().toast('Navras updated to the latest version'), 1500); }, []);

  // Auto-lock after 5 minutes in the background.
  useEffect(() => {
    let hiddenAt = 0;
    const on = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
        const st = useStore.getState();
        if (st.phase === 'ready' && st.dek) {
          st.flushSave().catch(() => {});      // the phone may close the app while it is away
          setGrace(st.dek).catch(() => {});
          try { sessionStorage.setItem('navras.route', JSON.stringify(st.route)); } catch { /* ignore */ }
        }
        return;
      }
      clearGrace().catch(() => {});
      if (hiddenAt && Date.now() - hiddenAt > AUTO_LOCK_MS && useStore.getState().phase === 'ready') useStore.getState().lock();
      else if (useStore.getState().phase === 'ready' && Date.now() - lastSync > 2 * 60e3) useStore.getState().syncAll(true).catch(() => {});
      if (!document.hidden && useStore.getState().phase === 'ready') { useStore.getState().dailyPrices().catch(() => {}); useStore.getState().repairPush().catch(() => {}); useStore.getState().syncDevices().catch(() => {}); }
    };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  // Linked devices: pick up changes from the others every 3 minutes while open.
  useEffect(() => {
    if (phase !== 'ready') return;
    const t = setInterval(() => { if (!document.hidden) useStore.getState().syncDevices().catch(() => {}); }, 3 * 60e3);
    // While Navras is on screen, new mail is picked up every minute (Gmail collection sends it in batches).
    const mail = setInterval(() => { const st = useStore.getState(); if (!document.hidden && st.phase === 'ready' && !st.syncing && st.data.mailboxes.some(m => m.relayToken && m.status !== 'revoked')) st.syncAll(true).catch(() => {}); }, 60e3);
    // A device link opened while this device already has Navras: take them to Settings → Your devices.
    if (pendingLink()) sessionStorage.setItem('navras.settingsOpen', 'Your devices');
    if (pendingLink()) useStore.setState({ route: { name: 'settings' }, history: [{ name: 'today' }] });
    return () => { clearInterval(t); clearInterval(mail); };
  }, [phase]);

  // Open a shared item once the app is ready (after setup or unlock).
  useEffect(() => {
    if (phase !== 'ready') return;
    const p = pendingShare();
    if (!p) return;
    clearPendingShare();
    const st = useStore.getState();
    const relay = st.data.settings.relayUrl;
    if (!relay) { st.toast('Can’t open the shared item: no relay configured', 'err'); return; }
    openShareLink(p.id, p.key, relay)
      .then(pkg => st.importShare(pkg))
      .then(id => { useStore.setState({ route: { name: 'shared', id }, history: [{ name: 'today' }] }); st.toast('Saved to “Shared with you”'); })
      .catch(e => st.toast(e?.message ?? 'Couldn’t open the shared item', 'err'));
  }, [phase]);

  // Back from one-tap Gmail connect (/?gmail=connected&to=…) or its disconnect page.
  useEffect(() => {
    if (phase !== 'ready') return;
    const q = new URLSearchParams(location.search);
    const g = q.get('gmail');
    if (!g) return;
    const to = (q.get('to') ?? '').toLowerCase();
    const st = useStore.getState();
    if (g === 'connected' && to) {
      const mb = st.data.mailboxes.find(m => m.alias.toLowerCase() === to);
      const account = q.get('account') ?? undefined;
      if (mb) st.update(d => { const m = d.mailboxes.find(x => x.id === mb.id)!; m.connected = account ? { via: 'google', forwarding: 'accepted', filter: true, at: new Date().toISOString(), account, calendar: q.get('calendar') === '1' } : { via: 'gmail-script', forwarding: 'accepted', filter: true, at: new Date().toISOString() }; m.setup = [...new Set([...(m.setup ?? []), 'connect'])]; }).then(() => { st.toast('Gmail connected. Recent bills are on their way.'); st.syncAll(true).catch(() => {}); });
    } else if (g === 'calendar' && to) {
      const mb = st.data.mailboxes.find(m => m.alias.toLowerCase() === to);
      if (mb) st.update(d => { const m = d.mailboxes.find(x => x.id === mb.id)!; m.calendarAsked = new Date().toISOString(); }).then(() => { st.toast('Google Calendar added. Your events arrive in a minute or two.'); st.syncAll(true).catch(() => {}); });
    } else if (g === 'disconnected') {
      st.update(d => { for (const m of d.mailboxes) { if (m.connected?.via === 'gmail-script') m.connected = undefined; m.calendarAt = undefined; m.calendarAsked = undefined; } }).then(() => st.toast('Gmail disconnected'));
    }
    history.replaceState(null, '', '/');
  }, [phase]);

  // App-icon shortcuts (/?go=… or /?tell=1), applied once the app is unlocked.
  useEffect(() => {
    if (phase !== 'ready') return;
    const q = new URLSearchParams(location.search);
    const goTo = q.get('go');
    if (q.get('tell')) setSharedText('');
    if (goTo && ['money', 'notes', 'timeline', 'bills', 'investments', 'travel', 'health'].includes(goTo)) useStore.setState({ route: { name: goTo } as any, history: [] });
    if (goTo || q.get('tell')) history.replaceState(null, '', '/');
  }, [phase]);

  // Files shared to Navras from other apps (Android share sheet → service worker).
  useEffect(() => {
    if (phase !== 'ready') return;
    takeSharedFiles().then(async all => {
      if (!all.length) return;
      const st = useStore.getState();
      const texts = all.filter(f => f.type === 'text/x-navras-instruction');
      const rawText = (await Promise.all(texts.map(t => t.text()))).join('\n');
      const images = all.filter(f => f.type.startsWith('image/'));
      const hasFiles = all.some(f => !texts.includes(f));
      // A file shared with text: the file is the content, the text is just the sharing app's
      // caption ("Emailing ticket.pdf", "Edit, Sign and Share PDF…") — it is not saved as notes.
      if (!hasFiles && rawText) {
        const text = cleanSharedText(rawText);
        if (!text) st.toast(namesMissingFile(rawText) ? 'Only the email’s subject came through, not the file itself' : 'Nothing to save in what was shared', 'err');
        else if (looksLikeInstructions(text)) setSharedText(text);
        else { await st.ingestText(text, 'Shared text'); st.toast('Shared text read on this phone'); st.go({ name: 'inbox' }); }
      }
      // Shared photos (a bill, a receipt): read on this phone, then Review.
      let n = 0;
      if (images.length && st.data.settings.relayUrl) {
        st.toast('Reading the shared picture on this phone…');
        // A ticket (photo or screenshot) goes to Events with its entry code; anything else is read as text.
        for (const img of images) {
          const [r] = await st.ingestFiles([img]);
          if (r.autoCommit.length || r.items.length) { n += r.autoCommit.length + r.items.length; continue; }
          if (r.text?.trim()) n += await st.ingestText(r.text, img.name || 'Shared picture');
        }
      }
      const files = all.filter(f => !texts.includes(f) && !images.includes(f));
      if (files.length) await st.ingestFiles(files);
      if (files.length || n) {
        // Where it went: a booking read in full is already in Travel; everything else waits in Review.
        const fresh = (useStore.getState().data.updates ?? []).filter(u => !u.seen && Date.now() - Date.parse(u.at) < 60e3 && u.kind !== 'review');
        if (fresh.length && !useStore.getState().data.pending.some(p => Date.now() - Date.parse(p.source.receivedAt ?? '') < 60e3)) { st.toast(fresh[0].title, 'ok'); st.go({ name: (fresh[0].route ?? 'today') as any }); }
        else { st.toast(`${files.length + images.length} shared file${files.length + images.length > 1 ? 's' : ''} read on this phone — check Review`); st.go({ name: 'inbox' }); }
      }
    });
  }, [phase]);

  // An erase that couldn't reach the server (offline) is finished as soon as Navras opens again.
  useEffect(() => { retryErase().catch(() => {}); }, []);

  if (phase === 'loading') return <div className="aurora min-h-dvh" />;
  if (phase === 'welcome') return <><Welcome /><Toasts /></>;
  if (phase === 'locked') return <><Lock /><Toasts /></>;

  let screen;
  switch (route.name) {
    case 'today': screen = <Today />; break;
    case 'money': screen = <Money />; break;
    case 'investments': screen = <Investments />; break;
    case 'bills': screen = <Bills />; break;
    case 'subscriptions': screen = <Subscriptions />; break;
    case 'travel': screen = <Travel />; break;
    case 'health': screen = <Health />; break;
    case 'people': screen = <People />; break;
    case 'notes': screen = <Notes />; break;
    case 'more': screen = <More />; break;
    case 'mailboxes': screen = <Mailboxes />; break;
    case 'addMailbox': screen = <AddMailbox />; break;
    case 'mailbox': screen = <MailboxDetail id={route.id} />; break;
    case 'inbox': screen = <Inbox />; break;
    case 'settings': screen = <Settings />; break;
    case 'privacy': screen = <Privacy />; break;
    case 'lab': screen = <Lab />; break;
    case 'timeline': screen = <Timeline />; break;
    case 'calendar': screen = <CalendarView />; break;
    case 'updates': screen = <UpdatesScreen />; break;
    case 'shared': screen = <Shared openId={route.id} />; break;
    case 'profile': screen = <Profile />; break;
    case 'orders': screen = <Orders />; break;
  }

  return (
    <div className="aurora relative mx-auto min-h-dvh max-w-lg">
      <Backdrop />
      <div key={route.name + ('id' in route ? route.id : '')} className="fade relative z-10"><ScreenGuard name={route.name}>{screen}</ScreenGuard></div>
      <TabBar onAdd={() => setAdding(true)} />
      {success && <SetupSuccess info={success} onClose={closeSuccess} />}
      {data.settings.sectionsPicked === false && <SectionPicker />}
      {!success && data.settings.sectionsPicked !== false && !data.settings.tourDone && !['mailbox', 'addMailbox'].includes(route.name) && (data.settings.tourReplay || (setupState(data).done && !data.settings.demo)) && <Tour />}
      <QuickAdd open={adding} onClose={() => setAdding(false)} />
      {sharedText != null && <QuickTell initial={sharedText} shared={!!sharedText} onClose={() => setSharedText(null)} />}
      <Toasts />
    </div>
  );
}
