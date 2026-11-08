import type { ParticipantChartPoint } from '../pages/ParticipantSessionScreen';
import { CPR_PROFILES, type VictimType } from '../utils/cprGuidance';
import { assessPracticeCompression, practiceBonus } from '../utils/practiceGame';
import { calculateGrade } from '../utils/grading';
import type { SensorReading } from './sensorState';
import type { AttemptPayload, ParticipantInfo } from '../types/exhibition.types';

export const TEAM_ROUND_SECONDS = 30;
export const TEAM_ROUND_MS = TEAM_ROUND_SECONDS * 1000;
export type TeamPhase = 'setup' | 'active' | 'handoff' | 'results';
export interface TeamEvent { depth: number; bpm: number | null; recoil: number | null; points?: number; combo?: number; /** Seconds since the round started; lets the session analysis split events into time segments. */ time?: number }
export interface TeamRoundResult {
  playerIndex: number;
  participant?: ParticipantInfo;
  attemptUuid: string;
  elapsedSeconds: number;
  compressionCount: number;
  observedCount: number;
  missingCount: number;
  score: number | null;
  gamePoints?: number; xp?: number; maxCombo?: number; grade?: string | null;
  avgDepth: number | null;
  avgBpm: number | null;
  avgRecoil: number | null;
  depthGoodPercent: number | null;
  rateGoodPercent: number | null;
  history: ParticipantChartPoint[];
  /** 1-based challenge number of this participant (retries increase it). */
  roundNumber?: number;
  /** Completed compression events kept so each attempt can be saved and re-verified on its own. */
  events?: TeamEvent[];
  properPercent?: number;
}
export interface TeamSession {
  phase: TeamPhase;
  playerCount: number;
  victimType: VictimType;
  currentPlayerIndex: number;
  startedAt: number | null;
  events: TeamEvent[];
  history: ParticipantChartPoint[];
  compressionCount: number;
  missingCount: number;
  previousFrame: SensorReading | null;
  lastReceivedAt: number | null;
  armed: boolean;
  results: TeamRoundResult[];
  participants: ParticipantInfo[];
  sessionUuid: string;
  /** True once the last participant has finished their first round; retries then return to results. */
  finished: boolean;
}
export function createTeamSession(playerCount: number, victimType: VictimType): TeamSession {
  return { phase: 'setup', playerCount: Math.max(1, Math.min(4, Math.trunc(playerCount))), victimType, currentPlayerIndex: 0, startedAt: null, events: [], history: [], compressionCount: 0, missingCount: 0, previousFrame: null, lastReceivedAt: null, armed: false, results: [], participants: [], sessionUuid: crypto.randomUUID(), finished: false };
}
export function startTeamRound(state: TeamSession, now: number, baseline: SensorReading | null): TeamSession {
  if (state.phase !== 'setup' && state.phase !== 'handoff') return state;
  return { ...state, phase: 'active', startedAt: now, events: [], history: [], compressionCount: 0, missingCount: 0, previousFrame: baseline, lastReceivedAt: null, armed: baseline !== null && baseline.depth < 1.5 };
}
const average = (values: number[]): number | null => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
export function summarizeTeamRound(state: TeamSession, now: number): TeamRoundResult {
  const target = CPR_PROFILES[state.victimType].targetDepthCm;
  const depthGood = (event: TeamEvent) => event.depth >= target.min && event.depth <= target.max;
  const rates = state.events.filter((event) => event.bpm !== null && event.bpm > 0);
  const rateGood = (event: TeamEvent) => (event.bpm??0) >= 100 && (event.bpm??0) <= 120;
  return {
    playerIndex: state.currentPlayerIndex,
    participant: state.participants[state.currentPlayerIndex],
    attemptUuid: crypto.randomUUID(),
    roundNumber: 1 + state.results.filter((result) => result.playerIndex === state.currentPlayerIndex).length,
    events: state.events.map((event) => ({ ...event })),
    elapsedSeconds: Math.min(TEAM_ROUND_MS, Math.max(0, now - (state.startedAt ?? now))) / 1000,
    compressionCount: state.compressionCount, observedCount: state.events.length, missingCount: state.missingCount,
    ...teamGameStats(state.events, state.victimType),
    avgDepth: average(state.events.map((event) => event.depth)), avgBpm: average(rates.map((event) => (event.bpm??0))),
    avgRecoil: average(state.events.flatMap((event) => event.recoil === null ? [] : [event.recoil])),
    depthGoodPercent: state.events.length ? Math.round(100 * state.events.filter(depthGood).length / state.events.length) : null,
    rateGoodPercent: rates.length ? Math.round(100 * rates.filter(rateGood).length / rates.length) : null,
    history: state.history
  };
}
export function finishTeamRound(state: TeamSession, now: number): TeamSession {
  if (state.phase !== 'active') return state;
  // A retry of a participant who is not last in the original order returns to the handoff
  // screen (order preserved); once everyone has played, retries always return to results.
  const hasNext = !state.finished && state.currentPlayerIndex + 1 < state.playerCount;
  return { ...state, phase: hasNext ? 'handoff' : 'results', finished: state.finished || !hasNext, results: [...state.results, summarizeTeamRound(state, now)] };
}
/**
 * Start a brand-new round for an already-played participant. Participant info, order and
 * victim type are kept; timer, events, history, compression count and sensor baseline are
 * reset exactly like a normal round start, and previous attempts stay in `results`.
 */
export function retryTeamRound(state: TeamSession, playerIndex: number, now: number, baseline: SensorReading | null): TeamSession {
  if (state.phase !== 'handoff' && state.phase !== 'results') return state;
  if (state.phase === 'handoff' && playerIndex !== state.currentPlayerIndex) return state;
  if (!state.results.some((result) => result.playerIndex === playerIndex)) return state;
  return startTeamRound({ ...state, phase: 'handoff', currentPlayerIndex: playerIndex }, now, baseline);
}
export function nextTeamRound(state: TeamSession, now: number, baseline: SensorReading | null): TeamSession {
  if (state.phase !== 'handoff') return state;
  return startTeamRound({ ...state, currentPlayerIndex: state.currentPlayerIndex + 1 }, now, baseline);
}
export function tickTeamSession(state: TeamSession, now: number): TeamSession {
  return state.phase === 'active' && state.startedAt !== null && now - state.startedAt >= TEAM_ROUND_MS ? finishTeamRound(state, state.startedAt + TEAM_ROUND_MS) : state;
}
export function recordTeamFrame(state: TeamSession, frame: SensorReading, now: number, online: boolean, receivedAt: number): TeamSession {
  const current = tickTeamSession(state, now);
  if (current.phase !== 'active' || current.startedAt === null || !online || receivedAt < current.startedAt || now - receivedAt >= 1000 || receivedAt === current.lastReceivedAt) return current;
  const previous = current.previousFrame;
  // Reordered packets cannot become new completed events. A restarted counter,
  // device or clock establishes a fresh baseline instead of producing a count gap.
  const restarted = !previous || frame.deviceId !== previous.deviceId || frame.compressionCount < previous.compressionCount || frame.timestamp < previous.timestamp;
  if (previous && !restarted && frame.sequence > 0 && previous.sequence > 0 && frame.sequence <= previous.sequence) return current;
  const history = [...current.history, { time: Math.min(TEAM_ROUND_SECONDS, (receivedAt - current.startedAt) / 1000), depth: frame.depth, bpm: frame.bpm }];
  const next = { ...current, history, previousFrame: frame, lastReceivedAt: receivedAt };
  const difference = frame.compressionCount - (previous?.compressionCount??frame.compressionCount);
  // The firmware owns completed-cycle detection. A resting offset below its
  // 1.5cm start threshold must not block all results. If starting mid-press,
  // discard that inherited cycle once, then accept subsequent completions.
  if (restarted || !current.armed) return { ...next, armed: frame.depth < 1.5 || (!restarted && difference > 0) };
  if (difference <= 0) return next;
  return {
    ...next, compressionCount: current.compressionCount + difference, missingCount: current.missingCount + difference - 1,
    // Only the last completed peak is transmitted; intermediate peaks are unknown.
    events: [...current.events, { depth: frame.compressionPeakCm, bpm: current.events.length > 0 && frame.compressionBpm !== null && frame.compressionBpm > 0 ? frame.compressionBpm : null, recoil: frame.recoilPercent, time: Math.min(TEAM_ROUND_SECONDS, Math.max(0, (receivedAt - current.startedAt) / 1000)) }]
  };
}

export function teamGameStats(events: TeamEvent[], victimType: VictimType) {
 let xp=0, scoredCount=0, perfectCount=0, nearCount=0;
 const bonus=practiceBonus(events,victimType);
 const judgementCounts={miss:0,bad:0,good:0,great:0,perfect:0};
 for (const event of events) {
   if (event.bpm === null || event.bpm <= 0) continue;
   const assessment=assessPracticeCompression(event,victimType);
   judgementCounts[assessment.judgement]++;
   xp+=assessment.basePoints;
   scoredCount++;
   if(assessment.judgement==='perfect') perfectCount++;
   else if(assessment.judgement==='great'||assessment.judgement==='good') nearCount++;
 }
 const score=scoredCount ? Math.round(100*xp/(20*scoredCount)) : null;
 const validBpms=events.flatMap(event=>event.bpm!==null&&event.bpm>0?[event.bpm]:[]);
 const recoils=events.flatMap(event=>event.recoil!==null?[event.recoil]:[]);
 return {
  ...bonus,xp,scoredCount,perfectCount,nearCount,judgementCounts,
  lastJudgement:bonus.lastAssessment?.judgement??'miss',
  properPercent:events.length?Math.round(100*judgementCounts.perfect/events.length):0,
  averageDepth:events.length?average(events.map(event=>event.depth))??0:0,
  averageBpm:validBpms.length?average(validBpms)??0:0,
  averageRecoil:recoils.length?average(recoils):null,
  score,grade:score===null?null:calculateGrade(score)
 };
}

/** Build compression_events array ready to POST to /api/v1/attempts */
export function buildCompressionPayload(events: TeamEvent[], victimType: VictimType) {
 let combo=0;
 return events.map((event,i)=>{
   if(event.bpm===null||event.bpm<=0){combo=0;return{seq:i,depth_cm:event.depth,bpm:event.bpm,recoil_pct:event.recoil,points:0,combo_at:0};}
   const result=assessPracticeCompression(event,victimType,combo);
   combo=result.combo;
   return{seq:i,depth_cm:event.depth,bpm:event.bpm,recoil_pct:event.recoil,points:result.basePoints,combo_at:combo};
 });
}


/** Tie-break order used everywhere (front end, public ranking SQL, admin): score → depth-good% → rate-good% → max combo → earlier attempt. */
export const BEST_RESULT_PRIORITY = ['score', 'depthGoodPercent', 'rateGoodPercent', 'maxCombo', 'earlierAttempt'] as const;

/** Same definitions the backend stores in depth_good_percent / rate_good_percent so both sides pick the same attempt. */
export function rankingMetrics(result: TeamRoundResult, victimType: VictimType) {
  const scored = (result.events ?? []).filter((event) => event.bpm !== null && event.bpm > 0);
  if (!result.events) return { depth: result.depthGoodPercent ?? 0, rate: result.rateGoodPercent ?? 0 };
  const target = CPR_PROFILES[victimType].targetDepthCm;
  const percent = (hits: number) => scored.length ? Math.round(100 * hits / scored.length) : 0;
  return {
    depth: percent(scored.filter((event) => event.depth >= target.min - 1 && event.depth <= target.max + 1).length),
    rate: percent(scored.filter((event) => (event.bpm ?? 0) >= 85 && (event.bpm ?? 0) <= 135).length)
  };
}
/** Negative when `a` is the better (representative) record. */
export function compareResults(a: TeamRoundResult, b: TeamRoundResult, victimType: VictimType = 'adult'): number {
  const am = rankingMetrics(a, victimType), bm = rankingMetrics(b, victimType);
  return ((b.score ?? -1) - (a.score ?? -1))
    || (bm.depth - am.depth) || (bm.rate - am.rate)
    || ((b.maxCombo ?? 0) - (a.maxCombo ?? 0))
    || ((a.roundNumber ?? 0) - (b.roundNumber ?? 0));
}
export function bestResultFor(results: TeamRoundResult[], playerIndex: number, victimType: VictimType = 'adult'): TeamRoundResult | undefined {
  return results.filter((result) => result.playerIndex === playerIndex).sort((a, b) => compareResults(a, b, victimType))[0];
}
/** One representative (highest-score) record per participant, ordered by participant order. */
export function selectBestResults(results: TeamRoundResult[], victimType: VictimType = 'adult'): TeamRoundResult[] {
  const indexes = [...new Set(results.map((result) => result.playerIndex))].sort((a, b) => a - b);
  return indexes.flatMap((index) => bestResultFor(results, index, victimType) ?? []);
}
export function attemptsFor(results: TeamRoundResult[], playerIndex: number): TeamRoundResult[] {
  return results.filter((result) => result.playerIndex === playerIndex);
}

/** Payload for POST /api/v1/attempts. Demo rounds (no registered participant) are never saved. */
export function buildAttemptPayload(result: TeamRoundResult, session: Pick<TeamSession, 'sessionUuid' | 'victimType' | 'playerCount'>): (AttemptPayload & { playerCount: number }) | null {
  if (!result.participant) return null;
  return {
    attemptUuid: result.attemptUuid, sessionUuid: session.sessionUuid,
    studentNumber: result.participant.studentNumber, name: result.participant.name, phone: result.participant.phone,
    playerOrder: result.playerIndex, elapsedSeconds: result.elapsedSeconds, victimType: session.victimType,
    score: result.score, scoringVersion: 2, playerCount: session.playerCount,
    compressionEvents: buildCompressionPayload(result.events ?? [], session.victimType)
  };
}
