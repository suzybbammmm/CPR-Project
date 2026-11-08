/**
 * Single speech engine shared by demo and live practice, so both modes speak the same
 * phrases at the same tempo. Voice has its own on/off setting and is intentionally NOT tied
 * to `prefers-reduced-motion` (that only affects visual animation).
 */
export const VOICE_LANG = 'ko-KR';
/** Web Speech API tempo. 1.0 is normal; 1.4 is brisk; keep it at or below 1.5 so Korean stays intelligible. */
export const VOICE_RATE = 1.4;
export const VOICE_PITCH = 1;
export const VOICE_VOLUME = 1;
const STORAGE_KEY = 'lifepulse.voiceCoach.enabled';

type Listener = () => void;
const listeners = new Set<Listener>();
let enabled: boolean | null = null;

export function isSpeechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance !== 'undefined';
}
function readStored(): boolean {
  try { return window.localStorage.getItem(STORAGE_KEY) !== 'off'; } catch { return true; }
}
/** Voice coach defaults to ON and the choice persists across rounds, retries and reloads. */
export function getVoiceEnabled(): boolean {
  if (enabled === null) enabled = readStored();
  return enabled;
}
export function setVoiceEnabled(value: boolean): void {
  enabled = value;
  try { window.localStorage.setItem(STORAGE_KEY, value ? 'on' : 'off'); } catch { /* storage unavailable: keep in memory */ }
  if (!value) cancelSpeech();
  listeners.forEach((listener) => listener());
}
export function subscribeVoiceEnabled(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function resetVoiceEngineForTests(): void { enabled = null; listeners.clear(); }

export function pickKoreanVoice(): SpeechSynthesisVoice | undefined {
  return window.speechSynthesis.getVoices().find((voice) => /^ko([-_]|$)/i.test(voice.lang));
}
export function createUtterance(text: string): SpeechSynthesisUtterance {
  const utterance = new window.SpeechSynthesisUtterance(text);
  utterance.lang = VOICE_LANG;
  utterance.rate = VOICE_RATE;
  utterance.pitch = VOICE_PITCH;
  utterance.volume = VOICE_VOLUME;
  const voice = pickKoreanVoice();
  if (voice) utterance.voice = voice;
  return utterance;
}
/**
 * Must run inside a user gesture (start / retry / next-player click). Browsers block speech
 * until the page has had user activation, so this silently "unlocks" the engine and warms the
 * voice list; later timer-driven speech is then allowed.
 */
export function primeSpeech(): void {
  if (!isSpeechSupported() || !getVoiceEnabled()) return;
  try {
    const synth = window.speechSynthesis;
    synth.getVoices();
    // No silent warm-up utterance: a stalled warm-up keeps `speaking` true and blocks every later phrase.
    // A click already gives the page user activation; the first real phrase is spoken from that click.
    synth.resume();
  } catch { /* priming is best effort */ }
}
export function cancelSpeech(): void {
  if (isSpeechSupported()) { try { window.speechSynthesis.cancel(); } catch { /* ignore */ } }
}
/** Speak one phrase now. Returns false when speech is off/unsupported so callers can keep their own state honest. */
export function speakText(text: string, options: { interrupt?: boolean; onError?: (error: string) => void; onEnd?: () => void } = {}): SpeechSynthesisUtterance | null {
  if (!isSpeechSupported() || !getVoiceEnabled() || !text) return null;
  const synth = window.speechSynthesis;
  try {
    if (options.interrupt && (synth.speaking || synth.pending)) synth.cancel();
    synth.resume();
    const utterance = createUtterance(text);
    utterance.onend = () => options.onEnd?.();
    utterance.onerror = (event) => {
      if (event.error === 'canceled' || event.error === 'interrupted') return;
      options.onError?.(event.error);
    };
    synth.speak(utterance);
    return utterance;
  } catch { options.onError?.('exception'); return null; }
}
