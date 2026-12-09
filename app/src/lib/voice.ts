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
  /** Bumped on every result so the UI can pulse. */
  tick: number;
}

export const useVoice = create<VoiceState>(() => ({ status: 'idle', finals: '', interim: '', tick: 0 }));

/** The recogniser's language: Indian English for Indian users unless the phone says otherwise. */
export function voiceLang(): string {
  const langs = typeof navigator === 'undefined' ? [] : [...(navigator.languages ?? []), navigator.language].filter(Boolean);
  const india = /Calcutta|Kolkata/.test(Intl.DateTimeFormat().resolvedOptions().timeZone ?? '');
  const inLang = langs.find(l => /-IN$/i.test(l));
  if (inLang) return inLang;
  if (india && (!langs[0] || /^en/i.test(langs[0]))) return 'en-IN';
  return langs[0] || 'en-IN';
}

let rec: Rec | null = null;
let wanted = false;          // the user has not stopped
let committed: string[] = []; // finals from earlier recogniser sessions (Chrome ends sessions on pauses)
let session: string[] = [];
let lastHeard = 0, startedAt = 0;
let timer: ReturnType<typeof setInterval> | undefined;
/** Stop after this long without new words. */
const QUIET_MS = 9000, NOTHING_MS = 10000;

const join = (a: string[]) => a.join(' ').replace(/\s+/g, ' ').trim();
const publish = (interim = '') => useVoice.setState(s => ({ finals: join([...committed, ...session]), interim: interim.trim(), tick: s.tick + 1 }));

const ERRORS: Record<string, string> = {
  'not-allowed': 'Microphone access is blocked for Navras. Allow it in the browser’s site settings.',
  'service-not-allowed': 'This browser doesn’t allow voice input here.',
  'audio-capture': 'No microphone was found.',
  network: 'The speech service on this phone is not reachable right now.',
  'language-not-supported': 'Voice input doesn’t support this phone’s language yet.'
};

function finish(err?: string) {
  wanted = false;
  if (timer) clearInterval(timer);
  timer = undefined;
  const r = rec; rec = null;
  try { r?.abort?.(); } catch { /* already ended */ }
  useVoice.setState(s => ({ status: err ? 'error' : 'idle', error: err, interim: '', finals: s.finals, tick: s.tick + 1 }));
}

function session_(): Rec {
  const C = Ctor();
  const r = new C();
  r.lang = voiceLang();
  r.continuous = true;
  r.interimResults = true;
  r.maxAlternatives = 1;
  session = [];
  r.onresult = (e: any) => {
    if (r !== rec) return;
    const finals: string[] = [];
    let interim = '';
    for (let i = 0; i < e.results.length; i++) {
      const t = String(e.results[i][0]?.transcript ?? '').trim();
      if (!t) continue;
      if (e.results[i].isFinal) {
        // Some Android builds repeat the whole phrase so far in each result; keep the longest.
        const last = finals[finals.length - 1];
        if (last && t.toLowerCase().startsWith(last.toLowerCase())) finals[finals.length - 1] = t;
        else if (!last || !last.toLowerCase().startsWith(t.toLowerCase())) finals.push(t);
      } else interim += ' ' + t;
    }
    session = finals;
    lastHeard = Date.now();
    publish(interim);
  };
  r.onerror = (e: any) => {
    const code = String(e?.error ?? '');
    if (code === 'no-speech' || code === 'aborted') return; // onend decides
    if (ERRORS[code]) finish(ERRORS[code]);
  };
  r.onend = () => {
    if (r !== rec) return;
    committed = [...committed, ...session];
    session = [];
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
  useVoice.setState(s => ({ status: 'listening', finals: '', interim: '', error: undefined, tick: s.tick + 1 }));
  try { navigator.vibrate?.(12); } catch { /* no haptics */ }
  try { rec = session_(); rec.start(); } catch { finish('Couldn’t start the microphone. Try again.'); return false; }
  timer = setInterval(() => {
    const st = useVoice.getState();
    const quiet = Date.now() - lastHeard;
    if (st.interim) return;
    if ((st.finals && quiet > QUIET_MS) || (!st.finals && Date.now() - startedAt > NOTHING_MS)) stopVoice();
  }, 500);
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
  useVoice.setState({ status: 'idle', finals: '', interim: '', error: undefined });
}
