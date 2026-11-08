import type { TeamRoundResult } from '../live/teamSession';
import type { VictimType } from './cprGuidance';
import { analyzeSession, type SessionAnalysis } from './sessionAnalysis';

/**
 * Bridges one round result to the rule-based "AI 세션 분석" engine (NOT generative AI).
 * Demo and live both call this, so the analysis is identical in both modes.
 */
export function analyzeTeamResult(result: TeamRoundResult, victimType: VictimType): SessionAnalysis {
  return analyzeSession({
    victimType,
    elapsedSeconds: result.elapsedSeconds,
    compressionCount: result.compressionCount,
    events: (result.events ?? []).map(({ depth, bpm, recoil, time }) => ({ depth, bpm, recoil, time })),
    history: result.history,
    missingCount: result.missingCount,
    score: result.score,
    grade: result.grade
  });
}
