// Keeps every installed copy on the latest version.
// Browsers only look for a new service worker when the app is navigated, which an installed app left in the
// background rarely is. So: check on start, every hour, and whenever the app comes back to the screen;
// when a new version has taken over, reload at a safe moment (while the app is in the background, or
// straight away if the vault is still locked), never in the middle of typing.
import { registerSW } from 'virtual:pwa-register';

declare const __APP_VERSION__: string;
export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

export function startAutoUpdate(isLocked: () => boolean) {
  if (!('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  let lastCheck = 0;
  registerSW({
    immediate: true,
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      const check = (force = false) => {
        if (!force && Date.now() - lastCheck < 10 * 60e3) return;
        lastCheck = Date.now();
        if (navigator.onLine) reg.update().catch(() => {});
      };
      check(true);
      setInterval(() => check(true), 60 * 60e3);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
      window.addEventListener('online', () => check());
    }
  });
  let pending = false;
  const reload = () => { sessionStorage.setItem('navras.updated', '1'); location.reload(); };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || pending) return; // first install: nothing to refresh
    pending = true;
    if (document.visibilityState === 'hidden' || isLocked()) reload();
    else document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') reload(); });
  });
}

/** True once, right after an update reload (for a small "Updated" note). */
export function justUpdated(): boolean {
  const v = sessionStorage.getItem('navras.updated') === '1';
  sessionStorage.removeItem('navras.updated');
  return v;
}
