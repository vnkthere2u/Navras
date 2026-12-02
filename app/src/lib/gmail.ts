// One-tap Gmail setup with Google's official Gmail settings API.
// The user signs in with Google and allows "manage your Gmail settings" (NOT read mail).
// Navras then (1) adds the private Navras address as a forwarding address, (2) has the
// verification confirmed, (3) creates a filter that forwards only bills/statements/receipts
// to it. The access token lives in memory only and is revoked at the end.

declare global { interface Window { google?: any } }

const SCOPES = 'https://www.googleapis.com/auth/gmail.settings.basic https://www.googleapis.com/auth/gmail.settings.sharing';
const API = 'https://gmail.googleapis.com/gmail/v1/users/me/settings';

export function gmailClientId(settingsId?: string): string | undefined {
  return (settingsId || (import.meta.env?.VITE_GOOGLE_CLIENT_ID as string | undefined) || '').trim() || undefined;
}

let gis: Promise<void> | undefined;
/** Load Google's sign-in library ahead of the tap (the consent popup must open from the tap). */
export function preloadGoogle(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  gis ??= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => res();
    s.onerror = () => { gis = undefined; rej(new Error('Couldn’t reach Google. Check the connection and try again.')); };
    document.head.appendChild(s);
  });
  return gis;
}

/** Must be called directly from a tap. Resolves with a short-lived access token. */
export function requestGmailAccess(clientId: string, email?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!window.google?.accounts?.oauth2) { reject(new Error('Google sign-in is still loading — tap again in a second')); return; }
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId, scope: SCOPES, login_hint: email, include_granted_scopes: false,
      callback: (r: any) => (r?.error ? reject(new Error(r.error_description || r.error)) : resolve(r.access_token)),
      error_callback: (e: any) => reject(new Error(e?.type === 'popup_closed' ? 'Google window was closed' : e?.message || 'Google sign-in failed'))
    });
    client.requestAccessToken({ prompt: 'consent' });
  });
}

export function revokeGmailAccess(token: string) {
  try { window.google?.accounts?.oauth2?.revoke(token, () => {}); } catch { /* ignore */ }
}

async function api(token: string, path: string, init: RequestInit = {}) {
  const r = await fetch(`${API}${path}`, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(init.headers ?? {}) } });
  const body = await r.json().catch(() => ({}));
  return { status: r.status, ok: r.ok, body };
}

export type FwdStatus = 'accepted' | 'pending' | 'missing';

export async function forwardingStatus(token: string, alias: string): Promise<FwdStatus> {
  const r = await api(token, `/forwardingAddresses/${encodeURIComponent(alias)}`);
  if (r.status === 404) return 'missing';
  if (!r.ok) throw new Error(r.body?.error?.message ?? `Gmail error ${r.status}`);
  return r.body.verificationStatus === 'accepted' ? 'accepted' : 'pending';
}

/** Add the Navras address as a forwarding address (Gmail then emails it a confirmation). */
export async function addForwardingAddress(token: string, alias: string): Promise<FwdStatus> {
  const r = await api(token, '/forwardingAddresses', { method: 'POST', body: JSON.stringify({ forwardingEmail: alias }) });
  if (r.ok) return r.body.verificationStatus === 'accepted' ? 'accepted' : 'pending';
  if (r.status === 409) return forwardingStatus(token, alias);   // already added earlier
  if (r.status === 403) throw new Error('Google refused: this Google account may not allow forwarding (work/school accounts often block it).');
  throw new Error(r.body?.error?.message ?? `Gmail error ${r.status}`);
}

/** Create (once) the filter that forwards matching mail to the Navras address. */
export async function ensureForwardFilter(token: string, alias: string, query: string): Promise<'created' | 'exists'> {
  const list = await api(token, '/filters');
  if (list.ok && (list.body.filter ?? []).some((f: any) => f.action?.forward === alias)) return 'exists';
  const r = await api(token, '/filters', { method: 'POST', body: JSON.stringify({ criteria: { query }, action: { forward: alias } }) });
  if (!r.ok) throw new Error(r.body?.error?.message ?? `Couldn’t create the Gmail filter (${r.status})`);
  return 'created';
}

/** Ask the relay to press "Confirm" on Gmail's verification page. */
export async function relayConfirm(relayUrl: string, link: string): Promise<boolean> {
  const r = await fetch(`${relayUrl.replace(/\/$/, '')}/v1/gmail/confirm`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ link }) }).catch(() => undefined);
  if (!r?.ok) return false;
  return !!(await r.json().catch(() => ({})))?.ok;
}
