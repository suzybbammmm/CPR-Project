export interface VoiceNotice { text: string; kind: 'correction' | 'good' | 'waiting' | 'offline' }
export interface VoiceTiming { lastText: string; lastAt: number; pendingText: string; pendingSince: number }

// Let a changed instruction settle before speaking; never queue every compression.
export function shouldSpeakCoach(notice: VoiceNotice, timing: VoiceTiming, now: number): boolean {
  if (notice.text !== timing.pendingText || now - timing.pendingSince < 800) return false;
  const changed = notice.text !== timing.lastText;
  const gap = changed && notice.kind === 'offline' ? 0 : changed ? 3500 : notice.kind === 'good' || notice.kind === 'offline' ? 15000 : 8000;
  return now - timing.lastAt >= gap;
}

export interface VoiceNoticeInput {
  connected: boolean; hasStarted: boolean; measuring: boolean; depth: number; depthRange: [number, number]; bpm: number; secondsRemaining: number;
}
/** Every spoken coaching phrase lives here so demo and live use identical wording. */
export const VOICE_PHRASES = {
  offline: '센서 연결이 끊겼어요. 연결을 확인해 주세요.',
  start: '압박을 시작하세요.',
  deeper: '더 깊게 누르세요.',
  shallower: '너무 깊어요. 조금 약하게 누르세요.',
  faster: '속도를 높이세요.',
  slower: '속도를 낮추세요.',
  good: '좋아요. 이대로 유지하세요.',
  measuring: '리듬을 맞춰 계속 누르세요.',
  lastSeconds: '곧 종료돼요. 끝까지 힘내세요.',
  handoff: '수고하셨어요. 다음 참가자와 교대해 주세요.',
  results: '실습이 모두 끝났어요. 결과를 확인하세요.',
  retry: '재도전을 시작합니다. 준비하고 압박을 시작하세요.'
} as const;
export function buildVoiceNotice(input: VoiceNoticeInput): VoiceNotice {
  if (!input.connected) return { text: VOICE_PHRASES.offline, kind: 'offline' };
  if (!input.hasStarted) return { text: VOICE_PHRASES.start, kind: 'waiting' };
  if (input.depth < input.depthRange[0]) return { text: VOICE_PHRASES.deeper, kind: 'correction' };
  if (input.depth > input.depthRange[1]) return { text: VOICE_PHRASES.shallower, kind: 'correction' };
  if (input.measuring || input.bpm <= 0) return { text: VOICE_PHRASES.measuring, kind: 'waiting' };
  if (input.bpm < 100) return { text: VOICE_PHRASES.faster, kind: 'correction' };
  if (input.bpm > 120) return { text: VOICE_PHRASES.slower, kind: 'correction' };
  if (input.secondsRemaining > 0 && input.secondsRemaining <= 5) return { text: VOICE_PHRASES.lastSeconds, kind: 'correction' };
  return { text: VOICE_PHRASES.good, kind: 'good' };
}
