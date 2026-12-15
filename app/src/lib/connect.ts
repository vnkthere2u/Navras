// One-tap "Connect Gmail": a Google Apps Script web app (gmail-connect/) that runs in the user's own
// Google account and sends matching mail to their Navras address. Its URL is set at deploy time.

export const GMAIL_CONNECT_URL = ((import.meta.env?.VITE_GMAIL_CONNECT_URL as string | undefined) ?? '').trim();

export const gmailConnectUrl = (alias: string) => GMAIL_CONNECT_URL ? `${GMAIL_CONNECT_URL}?to=${encodeURIComponent(alias)}` : '';
/** Calendar only (Gmail already forwards by itself). */
export const gmailCalendarUrl = (alias: string) => GMAIL_CONNECT_URL ? `${GMAIL_CONNECT_URL}?to=${encodeURIComponent(alias)}&mode=calendar` : '';
export const gmailDisconnectUrl = () => GMAIL_CONNECT_URL ? `${GMAIL_CONNECT_URL}?action=disconnect` : '';

// ---------------------------------------------------------------- Continue with Google
// Navras's own Google connection (relay/src/google.ts). Google's account picker works with several
// signed-in accounts. It takes over from the script above as soon as the relay has it configured.

import { useEffect, useState } from 'react';
import type { Mailbox } from './types';

const base = (u: string) => u.replace(/\/$/, '');
let googleOn: Promise<boolean> | undefined;
export function googleEnabled(relay?: string): Promise<boolean> {
  if (!relay) return Promise.resolve(false);
  return (googleOn ??= fetch(`${base(relay)}/v1/google/config`).then(r => (r.ok ? r.json() : {})).then((j: any) => j?.enabled === true).catch(() => false));
}
/** undefined while checking. */
export function useGoogleEnabled(relay?: string): boolean | undefined {
  const [on, setOn] = useState<boolean | undefined>();
  useEffect(() => { let live = true; googleEnabled(relay).then(v => live && setOn(v)); return () => { live = false; }; }, [relay]);
  return on;
}

const auth = (mb: Mailbox) => ({ authorization: `Bearer ${mb.relayToken}`, 'content-type': 'application/json' });
const local = (mb: Mailbox) => encodeURIComponent(mb.alias.split('@')[0].toLowerCase());

/** The Google sign-in link for this inbox (short-lived; nothing secret in it). */
export async function googleConnectLink(relay: string, mb: Mailbox): Promise<string> {
  const r = await fetch(`${base(relay)}/v1/google/ticket/${local(mb)}`, { method: 'POST', headers: auth(mb), body: JSON.stringify({ hint: mb.address }) });
  if (!r.ok) throw new Error(`Couldn’t start (${r.status})`);
  return ((await r.json()) as { url: string }).url;
}
export interface GoogleStatus { connected: boolean; email?: string; calendar?: boolean; lastRun?: number; error?: string }
export async function googleStatus(relay: string, mb: Mailbox): Promise<GoogleStatus | undefined> {
  try { const r = await fetch(`${base(relay)}/v1/google/status/${local(mb)}`, { headers: auth(mb) }); return r.ok ? ((await r.json()) as GoogleStatus) : undefined; } catch { return undefined; }
}
export async function googleDisconnect(relay: string, mb: Mailbox): Promise<void> {
  await fetch(`${base(relay)}/v1/google/disconnect/${local(mb)}`, { method: 'POST', headers: auth(mb) });
}
