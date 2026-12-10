// One-tap "Connect Gmail": a Google Apps Script web app (gmail-connect/) that runs in the user's own
// Google account and sends matching mail to their Navras address. Its URL is set at deploy time.

export const GMAIL_CONNECT_URL = ((import.meta.env?.VITE_GMAIL_CONNECT_URL as string | undefined) ?? '').trim();

export const gmailConnectUrl = (alias: string) => GMAIL_CONNECT_URL ? `${GMAIL_CONNECT_URL}?to=${encodeURIComponent(alias)}` : '';
export const gmailDisconnectUrl = () => GMAIL_CONNECT_URL ? `${GMAIL_CONNECT_URL}?action=disconnect` : '';
