/**
 * Deterministic synthetic sessions used to reproduce every analysis case in demo mode, docs and
 * tests. No randomness: the small "wobble" is a fixed sine pattern, so output never changes.
 */
import type { VictimType } from './cprGuidance';
import type { SessionAnalysisInput } from './sessionAnalysis';

export interface ScenarioOptions {
  victimType?: VictimType; seconds?: number; perSecond?: number;
  depth?: (t: number, seconds: number) => number;
  bpm?: (t: number, seconds: number) => number;
  recoil?: (t: number, seconds: number) => number | null;
  firstBpmNull?: boolean;
}
const wobble = (i: number, amplitude: number) => Math.sin(i * 2.1) * amplitude;

export function buildScenario(options: ScenarioOptions = {}): SessionAnalysisInput {
  const victimType = options.victimType ?? 'adult';
  const seconds = options.seconds ?? 30;
  const perSecond = options.perSecond ?? 1.8;
  const mid = victimType === 'adult' ? 5.5 : victimType === 'child' ? 4.5 : 4;
  const depth = options.depth ?? (() => mid);
  const bpm = options.bpm ?? (() => 110);
  const recoil = options.recoil ?? (() => 95);
  const count = Math.round(seconds * perSecond);
  const events = Array.from({ length: count }, (_, i) => {
    const t = Math.round(((i + 0.5) / count) * seconds * 100) / 100;
    return {
      time: t,
      depth: Math.round((depth(t, seconds) + wobble(i, 0.12)) * 100) / 100,
      bpm: options.firstBpmNull && i === 0 ? null : Math.round(bpm(t, seconds) + wobble(i, 2)),
      recoil: recoil(t, seconds)
    };
  });
  return { victimType, elapsedSeconds: seconds, compressionCount: count, events, score: null, missingCount: 0 };
}

export const ANALYSIS_SCENARIOS = {
  stable: () => buildScenario(),
  lateDepthDrop: () => buildScenario({ seconds: 120, depth: (t) => (t < 60 ? 5.6 : 4.6) }),
  tooFast: () => buildScenario({ bpm: () => 138 }),
  tooSlow: () => buildScenario({ bpm: () => 82 }),
  poorRecoil: () => buildScenario({ recoil: () => 72 }),
  insufficient: () => buildScenario({ seconds: 30, perSecond: 0.1 }),
  short30: () => buildScenario({ seconds: 30 }),
  long120: () => buildScenario({ seconds: 120, depth: () => 5.5 })
} as const;
export type AnalysisScenarioName = keyof typeof ANALYSIS_SCENARIOS;
