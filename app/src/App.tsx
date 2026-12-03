import { useEffect, useState } from 'react';
import { useStore, lastSync } from './lib/store';
import { setGrace, clearGrace } from './lib/vault';
import { Welcome, Lock } from './screens/Welcome';
import { Today } from './screens/Today';
import { Timeline } from './screens/Timeline';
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
import { QuickAdd } from './components/QuickAdd';
import { Toasts } from './components/ui';
import { takeSharedFiles } from './lib/share';

const AUTO_LOCK_MS = 5 * 60 * 1000; // never less than the 3-minute grace

export default function App() {
  const phase = useStore(s => s.phase);
  const route = useStore(s => s.route);
  const boot = useStore(s => s.boot);
  const [adding, setAdding] = useState(false);

  useEffect(() => { boot(); }, [boot]);

  // Auto-lock after 5 minutes in the background.
  useEffect(() => {
    let hiddenAt = 0;
    const on = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
        const st = useStore.getState();
        if (st.phase === 'ready' && st.dek) {
          setGrace(st.dek).catch(() => {});
          try { sessionStorage.setItem('navras.route', JSON.stringify(st.route)); } catch { /* ignore */ }
        }
        return;
      }
      clearGrace().catch(() => {});
      if (hiddenAt && Date.now() - hiddenAt > AUTO_LOCK_MS && useStore.getState().phase === 'ready') useStore.getState().lock();
      else if (useStore.getState().phase === 'ready' && Date.now() - lastSync > 2 * 60e3) useStore.getState().syncAll(true).catch(() => {});
      if (!document.hidden && useStore.getState().phase === 'ready') { useStore.getState().dailyPrices().catch(() => {}); useStore.getState().repairPush().catch(() => {}); }
    };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  // Files shared to Navras from other apps (Android share sheet → service worker).
  useEffect(() => {
    if (phase !== 'ready') return;
    takeSharedFiles().then(async files => {
      if (!files.length) return;
      await useStore.getState().ingestFiles(files);
      useStore.getState().toast(`${files.length} shared file${files.length > 1 ? 's' : ''} processed on this phone`);
      useStore.getState().go({ name: 'inbox' });
    });
  }, [phase]);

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
    case 'profile': screen = <Profile />; break;
    case 'orders': screen = <Orders />; break;
  }

  return (
    <div className="aurora relative mx-auto min-h-dvh max-w-lg">
      <div key={route.name + ('id' in route ? route.id : '')} className="fade">{screen}</div>
      <TabBar onAdd={() => setAdding(true)} />
      <QuickAdd open={adding} onClose={() => setAdding(false)} />
      <Toasts />
    </div>
  );
}
