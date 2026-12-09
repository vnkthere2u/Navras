// Voice input for Tell Navras, using the browser's built-in speech recogniser (Web Speech API) —
// the same service the keyboard mic uses. Navras records nothing and stores no audio; it only
// receives the words heard, which are read on the phone like typed text.
// (Chrome's on-device mode — SpeechRecognition.available / processLocally — is deliberately not
// used: in current Chromium builds without the on-device model it crashes the whole tab.)

import { create } from 'zustand';

type Rec = any;
const Ctor = (): any => (typeof window === 'undefined' ? undefined : (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition);

export const voiceSupported = () => !!Ctor();

export interface VoiceState {
  status: 'idle' | 'listening' | 'error';
  /** Words the recogniser has settled on. */
  finals: string;
  /** Words still being heard (may change). */
  interim: string;
  error?: string;
  /** The mic (or the phone's dictation) is switched off for Navras; `help` says where to turn it on. */
  blocked?: 'mic' | 'dictation';
  help?: { where: string; steps: string[] };
  /** Bumped on every result so the UI can pulse. */
  tick: number;
}

export const useVoice = create<VoiceState>(() => ({ status: 'idle', finals: '', interim: '', tick: 0 }));

/** Accents/languages offered in Settings → Voice. Instructions are understood in English. */
export const VOICE_LANGS: [string, string][] = [['auto', 'Automatic (from this phone)'], ['en-IN', 'English · India'], ['en-US', 'English · US'], ['en-GB', 'English · UK'], ['en-AU', 'English · Australia'], ['en-AE', 'English · UAE'], ['en-SG', 'English · Singapore']];
let chosenLang = 'auto';
/** Set from Settings (stored in the vault). */
export const setVoiceLang = (l?: string) => { chosenLang = l || 'auto'; };

/** The recogniser's language: the one chosen in Settings, else Indian English for Indian users unless the phone says otherwise. */
export function voiceLang(): string {
  return chosenLang !== 'auto' ? chosenLang : autoVoiceLang();
}
/** English for this phone: Indian English for Indian users or phones set to an Indian language. */
export function autoVoiceLang(): string {
  const langs = typeof navigator === 'undefined' ? [] : [...(navigator.languages ?? []), navigator.language].filter(Boolean);
  const india = /Calcutta|Kolkata/.test(Intl.DateTimeFormat().resolvedOptions().timeZone ?? '');
  if (india || langs.some(l => /-IN$/i.test(l))) return 'en-IN';
  return langs.find(l => /^en-/i.test(l)) || 'en-IN';
}

let rec: Rec | null = null;
let wanted = false;          // the user has not stopped
let committed: string[] = []; // finals from earlier recogniser sessions (Chrome ends sessions on pauses)
let session: string[] = [];
let lastHeard = 0, startedAt = 0;
let timer: ReturnType<typeof setInterval> | undefined;
/** Stop after this long without new words. */
const QUIET_MS = 9000, NOTHING_MS = 12000;

const join = (a: string[]) => a.join(' ').replace(/\s+/g, ' ').trim();
const publish = (interim = '') => useVoice.setState(s => ({ finals: join([...committed, ...session]), interim: interim.trim(), tick: s.tick + 1 }));

const ERRORS: Record<string, string> = {
  'not-allowed': 'The microphone is off for Navras.',
  'service-not-allowed': 'Voice input is switched off on this device.',
  'audio-capture': 'No microphone was found.',
  network: 'The speech service on this phone is not reachable right now.',
  'language-not-supported': 'Voice input doesn’t support this phone’s language yet.'
};

const ua = () => (typeof navigator === 'undefined' ? '' : navigator.userAgent);
const isIOS = () => /iPhone|iPad|iPod/.test(ua()) || (/Macintosh/.test(ua()) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1);
const installed = () => typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true);

/** Where this particular phone/browser keeps the switch, step by step. */
export function micHelp(kind: 'mic' | 'dictation' = 'mic'): { where: string; steps: string[] } {
  const host = typeof location === 'undefined' ? 'navras.org' : location.hostname;
  if (isIOS()) {
    if (kind === 'dictation') return { where: 'iPhone Settings', steps: ['Open Settings → General → Keyboard.', 'Turn on Enable Dictation.', 'Come back to Navras and tap the mic.'] };
    return { where: 'iPhone Settings', steps: ['Open Settings → Apps → Safari (on older iPhones: Settings → Safari).', 'Tap Microphone and choose Allow (or Ask).', 'Also check Settings → Privacy & Security → Speech Recognition → Safari is on.', 'Come back to Navras and tap the mic.'] };
  }
  if (/SamsungBrowser/.test(ua())) return { where: 'Samsung Internet', steps: ['Open Samsung Internet → ☰ menu → Settings → Sites and downloads → Site permissions → Microphone.', `Tap ${host} and choose Allow.`, 'Come back to Navras.'] };
  if (/Android/.test(ua())) {
    if (installed()) return { where: 'Chrome settings', steps: ['Open the Chrome app → ⋮ (top right) → Settings → Site settings → Microphone.', `Under Blocked, tap ${host} → Allow.`, 'If Chrome itself is blocked there: phone Settings → Apps → Chrome → Permissions → Microphone → Allow.', 'Come back to Navras.'] };
    return { where: 'this browser', steps: [`Tap the icon just left of ${host} in the address bar.`, 'Tap Permissions → Microphone → Allow (or Reset permissions).', 'Come back to this page.'] };
  }
  if (/Firefox/.test(ua())) return { where: 'Firefox', steps: ['Click the microphone/lock icon left of the address.', 'Remove the “Blocked” microphone permission.', 'Tap the mic again and choose Allow.'] };
  return { where: 'this browser', steps: [`Click the icon just left of ${host} in the address bar.`, 'Set Microphone to Allow.', 'Tap the mic again.'] };
}

let watching = false;
/** Once blocked, keep an eye on the permission: when it is turned on, start listening by itself. */
async function watchPermission() {
  if (watching || typeof document === 'undefined') return;
  const q = (navigator as any).permissions?.query;
  const retry = async () => {
    const st = useVoice.getState();
    if (!st.blocked || wanted) return;
    if (!document.querySelector('[data-tell-box]')) return;          // the box was closed
    const state = await micState();
    if (state === 'granted') startVoice();
  };
  watching = true;
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') retry(); });
  window.addEventListener('focus', () => { retry(); });
  if (q) try { const ps = await (navigator as any).permissions.query({ name: 'microphone' }); ps.onchange = () => { if (ps.state === 'granted') retry(); }; } catch { /* not queryable */ }
}

/** 'granted' | 'denied' | 'prompt' | 'unknown' — without asking. */
export async function micState(): Promise<string> {
  try { const ps = await (navigator as any).permissions?.query({ name: 'microphone' }); return ps?.state ?? 'unknown'; } catch { return 'unknown'; }
}

function blockedBy(kind: 'mic' | 'dictation') {
  finish(ERRORS[kind === 'mic' ? 'not-allowed' : 'service-not-allowed']);
  useVoice.setState({ blocked: kind, help: micHelp(kind) });
  watchPermission();
}

function finish(err?: string) {
  wanted = false;
  if (timer) clearInterval(timer);
  timer = undefined;
  const r = rec; rec = null;
  try { r?.abort?.(); } catch { /* already ended */ }
  useVoice.setState(s => ({ status: err ? 'error' : 'idle', error: err, interim: '', finals: s.finals, tick: s.tick + 1 }));
}

/** Words only — for comparing what two results said, ignoring case and punctuation. */
const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

/** Words that matter in instructions: a guess that has them is more likely right. */
const DOMAIN = /\b(?:remind|pay|bill|rent|due|by|on|at|every|tomorrow|today|tonight|next|am|pm|morning|evening|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december|rupees?|thousand|lakh|note|save|call|renew|insurance|emi|fees?|recharge|electricity|doctor|appointment|\d+)\b/gi;
/** The best of the recogniser's guesses for one phrase: its confidence, nudged by instruction words. */
export function bestAlternative(alts: { transcript: string; confidence?: number }[]): string {
  let best = '', score = -Infinity;
  alts.forEach((a, i) => {
    const t = String(a?.transcript ?? '').trim();
    if (!t) return;
    const hits = (t.match(DOMAIN) ?? []).length;
    const s = (a.confidence && a.confidence > 0 ? a.confidence : 1 - i * 0.1) + hits * 0.04;
    if (s > score) { score = s; best = t; }
  });
  return best;
}

/** Final phrases of one session, without the repeats some Android builds send
 *  (each result repeating everything so far, sometimes with different capitals or punctuation). */
export function mergeFinals(list: string[]): string[] {
  const out: string[] = [];
  for (const t of list) {
    const last = out[out.length - 1];
    const nt = norm(t), nl = last ? norm(last) : '';
    if (!nt) continue;
    if (last && nt.startsWith(nl)) out[out.length - 1] = t;          // grew: keep the longer one
    else if (last && nl.startsWith(nt)) continue;                    // a shorter repeat
    else if (out.some(x => norm(x) === nt)) continue;                // an exact repeat further back
    else out.push(t);
  }
  return out;
}

let lastInterim = '';
function session_(): Rec {
  const C = Ctor();
  const r = new C();
  r.lang = voiceLang();
  r.continuous = true;
  r.interimResults = true;
  r.maxAlternatives = 5;
  session = [];
  lastInterim = '';
  r.onresult = (e: any) => {
    if (r !== rec) return;
    const finals: string[] = [];
    let interim = '';
    for (let i = 0; i < e.results.length; i++) {
      const res = e.results[i];
      const alts = Array.from({ length: res.length ?? 1 }, (_, k) => res[k]).filter(Boolean);
      const t = res.isFinal ? bestAlternative(alts) : String(res[0]?.transcript ?? '').trim();
      if (!t) continue;
      if (res.isFinal) finals.push(t); else interim += ' ' + t;
    }
    session = mergeFinals(finals);
    lastInterim = interim.trim();
    lastHeard = Date.now();
    publish(interim);
  };
  r.onerror = (e: any) => {
    const code = String(e?.error ?? '');
    if (code === 'no-speech' || code === 'aborted') return; // onend decides
    if (code === 'not-allowed') return blockedBy('mic');
    if (code === 'service-not-allowed') return blockedBy(isIOS() ? 'dictation' : 'mic');
    if (ERRORS[code]) finish(ERRORS[code]);
  };
  r.onend = () => {
    if (r !== rec) return;
    // Chrome sometimes ends a session before the last words are confirmed; keep them.
    const pending = lastInterim && !session.some(x => norm(x).endsWith(norm(lastInterim))) ? [lastInterim] : [];
    committed = mergeFinals([...committed, ...session, ...pending]);
    session = [];
    lastInterim = '';
    publish();
    if (!wanted) return finish();
    // Chrome ends a session after a pause; carry on listening until the user stops or goes quiet.
    try { rec = session_(); rec.start(); } catch { finish(); }
  };
  return r;
}

/** Starts listening. Call it straight from a tap (some phones only allow the mic from a tap). */
export function startVoice(): boolean {
  if (!voiceSupported()) {
    useVoice.setState({ status: 'error', error: 'Voice input isn’t available in this browser. Try Chrome, or the mic on your keyboard.' });
    return false;
  }
  if (wanted) return true;
  committed = []; session = [];
  wanted = true;
  lastHeard = startedAt = Date.now();
  useVoice.setState(s => ({ status: 'listening', finals: '', interim: '', error: undefined, blocked: undefined, help: undefined, tick: s.tick + 1 }));
  try { navigator.vibrate?.(12); } catch { /* no haptics */ }
  timer = setInterval(() => {
    const st = useVoice.getState();
    const quiet = Date.now() - lastHeard;
    if (st.interim) return;
    if ((st.finals && quiet > QUIET_MS) || (!st.finals && Date.now() - startedAt > NOTHING_MS)) stopVoice();
  }, 500);
  const go = () => {
    if (!wanted) return;
    lastHeard = startedAt = Date.now();
    try { rec = session_(); rec.start(); } catch { finish('Couldn’t start the microphone. Try again.'); }
  };
  // iPhone only allows speech recognition straight from the tap, and asks for the mic itself.
  if (isIOS() || !navigator.mediaDevices?.getUserMedia) { go(); return true; }
  // Elsewhere, ask for the microphone first: this always brings up the browser's Allow prompt
  // (the recogniser alone sometimes fails silently), and tells a refusal apart from other errors.
  micState().then(async state => {
    if (!wanted) return;
    if (state === 'granted') return go();
    if (state === 'denied') return blockedBy('mic');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(t => t.stop());
      go();
    } catch (e: any) {
      if (/NotAllowed|Security|Permission/i.test(String(e?.name ?? e))) blockedBy('mic');
      else if (/NotFound|Overconstrained/i.test(String(e?.name ?? e))) finish(ERRORS['audio-capture']);
      else go();
    }
  });
  return true;
}

/** Stops listening; the words heard so far stay. */
export function stopVoice() {
  if (!wanted && !rec) return;
  wanted = false;
  if (timer) clearInterval(timer);
  timer = undefined;
  const r = rec;
  // Keep any words still being heard.
  const st = useVoice.getState();
  if (st.interim) { committed = [...committed, ...session, st.interim]; session = []; }
  rec = null;
  try { r?.stop?.(); } catch { /* ended */ }
  useVoice.setState(s => ({ status: 'idle', interim: '', finals: join(committed.concat(session)) || s.finals, tick: s.tick + 1 }));
}

/** Clears what was heard (after it has been used). */
export function resetVoice() {
  if (wanted || rec) finish();
  committed = []; session = [];
  useVoice.setState({ status: 'idle', finals: '', interim: '', error: undefined, blocked: undefined, help: undefined });
}
