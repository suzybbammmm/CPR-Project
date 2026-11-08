import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { shouldSpeakCoach, type VoiceNotice, type VoiceTiming } from '../utils/voiceCoach';
import { cancelSpeech, getVoiceEnabled, isSpeechSupported, primeSpeech, setVoiceEnabled, speakText, subscribeVoiceEnabled } from '../utils/voiceEngine';

export function VoiceCoach({ notice, eventCount }: { notice: VoiceNotice; eventCount: number }) {
  const supported = isSpeechSupported();
  // The toggle shows the real shared setting, so the label always matches whether speech can play.
  const enabled = useSyncExternalStore(subscribeVoiceEnabled, getVoiceEnabled, () => false) && supported;
  const [error, setError] = useState('');
  const latest = useRef(notice);
  const lastEvent = useRef({ count: eventCount, at: Date.now() });
  useEffect(() => { lastEvent.current = { count: eventCount, at: Date.now() }; }, [eventCount]);
  const timing = useRef<VoiceTiming>({ lastText: '', lastAt: 0, pendingText: notice.text, pendingSince: 0 });
  useEffect(() => { latest.current = notice; }, [notice]);

  useEffect(() => {
    if (!enabled) return;
    timing.current = { lastText: '', lastAt: 0, pendingText: latest.current.text, pendingSince: Date.now() };
    const timer = window.setInterval(() => {
      const now = Date.now();
      const current: VoiceNotice = latest.current.kind !== 'offline' && lastEvent.current.count > 0 && now - lastEvent.current.at > 3000
        ? { text: '압박을 이어가세요.', kind: 'waiting' } : latest.current;
      if (timing.current.pendingText !== current.text) {
        timing.current.pendingText = current.text;
        timing.current.pendingSince = now;
      }
      if (!shouldSpeakCoach(current, timing.current, now)) return;
      const urgent = current.kind === 'offline' && current.text !== timing.current.lastText;
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        // A phrase never lasts this long; a stalled queue (known browser quirk) must not silence the coach.
        const stalled = now - timing.current.lastAt > 8000;
        if (!urgent && !stalled) return;
        cancelSpeech();
      }
      const utterance = speakText(current.text, {
        onError: () => { setVoiceEnabled(false); setError('음성을 재생하지 못했어요. 기기의 한국어 음성과 소리 설정을 확인해주세요.'); }
      });
      if (utterance) { timing.current.lastText = current.text; timing.current.lastAt = now; }
    }, 500);
    return () => { window.clearInterval(timer); cancelSpeech(); };
  }, [enabled]);

  const toggle = () => {
    if (!supported) return;
    if (enabled) { setVoiceEnabled(false); return; }
    setError('');
    setVoiceEnabled(true);
    primeSpeech();
    // The first utterance runs directly from the button gesture.
    speakText('음성 코치를 켰습니다. 깊이와 속도를 안내할게요.', { interrupt: true });
  };
  return <div className="tp-voice-control"><button type="button" className="tp-voice-toggle" aria-pressed={enabled} onClick={toggle} disabled={!supported} title={!supported ? '이 브라우저에서는 음성 코치를 사용할 수 없습니다' : '기기 스피커로 한국어 안내를 재생합니다'}>{enabled ? <Volume2 size={17}/> : <VolumeX size={17}/>} {!supported ? '음성 미지원' : enabled ? '음성 코치 끄기' : '음성 코치 켜기'}</button>{error && <span className="tp-voice-error" role="status">{error}</span>}</div>;
}
