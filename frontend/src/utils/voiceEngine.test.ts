import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VOICE_LANG, VOICE_RATE, cancelSpeech, getVoiceEnabled, isSpeechSupported, primeSpeech, resetVoiceEngineForTests, setVoiceEnabled, speakText } from './voiceEngine';
import { VOICE_PHRASES, buildVoiceNotice } from './voiceCoach';

class FakeUtterance { lang = ''; rate = 1; pitch = 1; volume = 1; voice: unknown = null; onend: (() => void) | null = null; onerror: ((e: { error: string }) => void) | null = null; constructor(public text: string) {} }
let spoken: FakeUtterance[]; let cancel: ReturnType<typeof vi.fn>; let store: Record<string, string>;
beforeEach(() => {
  spoken = []; cancel = vi.fn(); store = {};
  const synth = { speak: (u: FakeUtterance) => spoken.push(u), cancel, resume: vi.fn(), getVoices: () => [{ lang: 'en-US' }, { lang: 'ko-KR' }], speaking: false, pending: false };
  vi.stubGlobal('window', { speechSynthesis: synth, SpeechSynthesisUtterance: FakeUtterance, localStorage: { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } } });
  resetVoiceEngineForTests();
});
afterEach(() => vi.unstubAllGlobals());

describe('voice engine (shared by demo and live)', () => {
  it('speaks Korean at the faster configurable tempo, using a Korean voice', () => {
    expect(VOICE_RATE).toBeGreaterThan(1.05);                         // faster than the previous 1.05
    expect(VOICE_RATE).toBeLessThanOrEqual(1.5);                      // still intelligible
    speakText('더 깊게 누르세요.');
    expect(spoken).toHaveLength(1);
    expect(spoken[0]).toMatchObject({ text: '더 깊게 누르세요.', lang: VOICE_LANG, rate: VOICE_RATE });
    expect(spoken[0].voice).toEqual({ lang: 'ko-KR' });
  });
  it('is on by default, persists the toggle and really stops speaking when turned off', () => {
    expect(getVoiceEnabled()).toBe(true);
    setVoiceEnabled(false);
    expect(store['lifepulse.voiceCoach.enabled']).toBe('off');
    expect(cancel).toHaveBeenCalled();
    expect(speakText('무음')).toBeNull();
    expect(spoken).toHaveLength(0);
    resetVoiceEngineForTests();
    expect(getVoiceEnabled()).toBe(false);                            // survives a reload / the next round
    setVoiceEnabled(true);
    expect(speakText('다시 켜짐')).not.toBeNull();
  });
  it('priming never queues a silent utterance (a stalled one would block later coaching)', () => {
    primeSpeech(); primeSpeech();
    expect(spoken).toHaveLength(0);
  });
  it('reports real playback errors but ignores cancellations; unsupported browsers stay silent', () => {
    const onError = vi.fn();
    const u = speakText('x', { onError }) as SpeechSynthesisUtterance;
    u.onerror?.({ error: 'canceled' } as never); expect(onError).not.toHaveBeenCalled();
    u.onerror?.({ error: 'not-allowed' } as never); expect(onError).toHaveBeenCalledWith('not-allowed');
    cancelSpeech(); expect(cancel).toHaveBeenCalled();
    vi.stubGlobal('window', {});
    expect(isSpeechSupported()).toBe(false);
    expect(speakText('x')).toBeNull();
  });
});

describe('voice phrases for every coaching situation', () => {
  const base = { connected: true, hasStarted: true, measuring: false, depth: 5.5, depthRange: [5, 6] as [number, number], bpm: 110, secondsRemaining: 20 };
  it.each([
    ['sensor disconnected', { connected: false }, VOICE_PHRASES.offline, 'offline'],
    ['before compressions start', { hasStarted: false, depth: 0 }, VOICE_PHRASES.start, 'waiting'],
    ['too shallow', { depth: 3.9 }, VOICE_PHRASES.deeper, 'correction'],
    ['too deep', { depth: 6.8 }, VOICE_PHRASES.shallower, 'correction'],
    ['too slow', { bpm: 88 }, VOICE_PHRASES.faster, 'correction'],
    ['too fast', { bpm: 135 }, VOICE_PHRASES.slower, 'correction'],
    ['rate not measured yet', { measuring: true, bpm: 0 }, VOICE_PHRASES.measuring, 'waiting'],
    ['correct compression', {}, VOICE_PHRASES.good, 'good'],
    ['last five seconds', { secondsRemaining: 4 }, VOICE_PHRASES.lastSeconds, 'correction'],
  ])('%s', (_name, change, text, kind) => {
    expect(buildVoiceNotice({ ...base, ...change })).toEqual({ text, kind });
  });
  it('has hand-off / finish / retry phrases and corrects depth before rate', () => {
    expect(VOICE_PHRASES.handoff).toContain('교대');
    expect(VOICE_PHRASES.results).toContain('결과');
    expect(VOICE_PHRASES.retry).toContain('재도전');
    expect(buildVoiceNotice({ ...base, depth: 4, bpm: 150 }).text).toBe(VOICE_PHRASES.deeper);
  });
});
