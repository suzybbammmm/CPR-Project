/**
 * Deterministic, guideline-based session analysis ("AI 세션 분석").
 *
 * This is NOT generative AI: no LLM, no external API, no machine-learning model and no random
 * wording. It is a rule-based expert system: statistics are computed from the completed
 * compression events, compared with fixed CPR guideline thresholds, and every sentence is
 * produced from a fixed template filled with those measured numbers. The same input always
 * yields exactly the same output, and every conclusion can be traced to a rule below.
 *
 * Only depth, rate and sensor displacement (recoil) are analysed. Hand position, posture,
 * ventilation and patient condition are not measured, so they are never analysed or claimed.
 */
import { CPR_PROFILES, type VictimType } from './cprGuidance';

/* ---- guideline thresholds (single source of truth for demo and live) ---- */
export const RATE_RANGE: readonly [number, number] = [100, 120];
export const RECOIL_TARGET_PERCENT = 90;
export const MIN_VALID_EVENTS = 5;
export const MIN_SEGMENT_EVENTS = 2;
export const LOW_RATIO_PERCENT = 60;
export const GOOD_RATIO_PERCENT = 70;
export const LATE_DEPTH_DROP_CM = 0.5;
export const STABLE_DEPTH_DROP_CM = 0.3;
export const FATIGUE_MIN_SECONDS = 90;
export const DEPTH_SD_HIGH_CM = 0.8;
export const DEPTH_SD_LOW_CM = 0.5;
export const BPM_SD_HIGH = 15;
export const SENSOR_UNSTABLE_MISSING_RATIO = 0.3;

export const LIMITATION_LINES: readonly string[] = [
  '깊이·속도·센서 변위만 분석했습니다.',
  '손 위치·자세·환기량·환자 상태는 측정하지 않았습니다.',
  '복귀율은 센서가 계산한 변위 기준 참고값입니다.',
  '피로 분석은 의학적 진단이 아니라 데이터 추세 분석입니다.',
  '이 결과는 교육용 피드백이며 실제 의료 판단을 대체하지 않습니다.'
];
export const FATIGUE_DISCLAIMER = '피로 분석은 의학적 진단이 아니라 센서 데이터의 시간 추세 분석입니다.';

export interface AnalysisEventInput { depth: number; bpm: number | null; recoil: number | null; /** seconds since round start, optional */ time?: number }
export interface SessionAnalysisInput {
  victimType: VictimType;
  elapsedSeconds: number;
  compressionCount: number;
  events: AnalysisEventInput[];
  /** Frame history of the round. Only used to know the real practice length when it is longer than `elapsedSeconds`. */
  history?: Array<{ time: number; depth: number; bpm: number }>;
  /** Compressions the firmware counted but the app could not observe individually. */
  missingCount?: number;
  score: number | null;
  grade?: string | null;
}

export type SegmentStatus = '안정' | '깊이 부족' | '깊이 과다' | '속도 부족' | '속도 과다' | '깊이 변동 증가' | '속도 변동 증가' | '이완 부족 가능성' | '데이터 부족';
export interface SegmentAnalysis {
  label: string; startSeconds: number; endSeconds: number; status: SegmentStatus;
  count: number; rateCount: number; avgDepth: number | null; avgBpm: number | null; avgRecoil: number | null;
  depthGoodPercent: number | null; rateGoodPercent: number | null;
  depthChange: number | null; bpmChange: number | null;
  line: string; detail: string;
}
export interface SessionMetrics {
  victimLabel: string; practiceSeconds: number; completedCount: number; validCount: number; rateValidCount: number;
  score: number | null; grade: string | null;
  avgDepth: number | null; avgBpm: number | null; avgRecoil: number | null;
  depthGoodPercent: number | null; rateGoodPercent: number | null; properPercent: number | null;
  firstHalfDepth: number | null; secondHalfDepth: number | null; lateDepthDrop: number | null;
  depthSd: number | null; bpmSd: number | null; droppedCount: number;
}
export type FatigueState = 'short-session' | 'insufficient-data' | 'decline' | 'stable';
export interface SessionAnalysis {
  sufficient: boolean;
  metrics: SessionMetrics;
  summary: string[];
  strengths: string[];
  correction: { id: string; lines: string[] } | null;
  goals: string[];
  segments: SegmentAnalysis[];
  fatigue: { state: FatigueState; lines: string[] };
  limitations: readonly string[];
}

/* ---- helpers ---- */
interface CleanEvent { depth: number; bpm: number | null; recoil: number | null; time: number }
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const mean = (values: number[]): number | null => values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;
const sd = (values: number[]): number | null => {
  if (values.length < 2) return null;
  const m = mean(values) as number;
  return Math.sqrt(values.reduce((sum, v) => sum + (v - m) ** 2, 0) / values.length);
};
const pct = (part: number, whole: number): number | null => whole > 0 ? Math.round(100 * part / whole) : null;
const cm = (value: number | null) => value === null ? '-' : `${value.toFixed(1)}cm`;
const sec = (value: number) => `${Math.round(value)}초`;

/** Drop events that cannot be analysed (no depth, duplicates) and fix invalid optional values. */
function cleanEvents(events: AnalysisEventInput[], duration: number): { events: CleanEvent[]; dropped: number } {
  const seen = new Set<string>();
  const kept: AnalysisEventInput[] = [];
  let dropped = 0;
  for (const event of events) {
    if (!finite(event.depth) || event.depth <= 0) { dropped += 1; continue; }
    if (event.time !== undefined && finite(event.time)) {
      const key = `${event.time}|${event.depth}|${event.bpm}|${event.recoil}`;
      if (seen.has(key)) { dropped += 1; continue; }
      seen.add(key);
    }
    kept.push(event);
  }
  return {
    dropped,
    events: kept.map((event, index) => ({
      depth: event.depth,
      bpm: finite(event.bpm) && event.bpm > 0 ? event.bpm : null,
      recoil: finite(event.recoil) ? event.recoil : null,
      time: event.time !== undefined && finite(event.time) ? Math.min(duration, Math.max(0, event.time)) : duration * (index + 0.5) / kept.length
    }))
  };
}

interface Stats {
  count: number; rateCount: number; avgDepth: number | null; avgBpm: number | null; avgRecoil: number | null;
  depthGoodPercent: number | null; rateGoodPercent: number | null; properPercent: number | null; depthSd: number | null; bpmSd: number | null;
}
function computeStats(list: CleanEvent[], range: { min: number; max: number }): Stats {
  const rated = list.filter((e) => e.bpm !== null);
  const depthGood = (e: CleanEvent) => e.depth >= range.min && e.depth <= range.max;
  const rateGood = (e: CleanEvent) => (e.bpm as number) >= RATE_RANGE[0] && (e.bpm as number) <= RATE_RANGE[1];
  return {
    count: list.length, rateCount: rated.length,
    avgDepth: mean(list.map((e) => e.depth)),
    avgBpm: mean(rated.map((e) => e.bpm as number)),
    avgRecoil: mean(list.flatMap((e) => e.recoil === null ? [] : [e.recoil])),
    depthGoodPercent: pct(list.filter(depthGood).length, list.length),
    rateGoodPercent: pct(rated.filter(rateGood).length, rated.length),
    properPercent: pct(rated.filter((e) => depthGood(e) && rateGood(e)).length, rated.length),
    depthSd: sd(list.map((e) => e.depth)), bpmSd: sd(rated.map((e) => e.bpm as number))
  };
}

/** 30s → 3 × 10s, 60s → 4 × 15s, 120s+ → 30s blocks. Other lengths use 3 or 4 equal parts. */
export function segmentBounds(duration: number): Array<[number, number]> {
  const length = Math.max(1, duration);
  if (length >= 120) {
    const count = Math.ceil(length / 30);
    return Array.from({ length: count }, (_, i) => [i * 30, Math.min(length, (i + 1) * 30)] as [number, number]);
  }
  const count = length < 45 ? 3 : 4;
  return Array.from({ length: count }, (_, i) => [length * i / count, length * (i + 1) / count] as [number, number]);
}

function classifySegment(stats: Stats, previous: Stats | null, range: { min: number; max: number }): SegmentStatus {
  if (stats.count < MIN_SEGMENT_EVENTS) return '데이터 부족';
  if (stats.avgDepth !== null && stats.avgDepth < range.min) return '깊이 부족';
  if (stats.avgDepth !== null && stats.avgDepth > range.max) return '깊이 과다';
  if (stats.rateCount >= MIN_SEGMENT_EVENTS && stats.avgBpm !== null) {
    if (stats.avgBpm < RATE_RANGE[0]) return '속도 부족';
    if (stats.avgBpm > RATE_RANGE[1]) return '속도 과다';
  }
  if (stats.avgRecoil !== null && stats.avgRecoil < RECOIL_TARGET_PERCENT) return '이완 부족 가능성';
  if (previous && stats.depthSd !== null && stats.depthSd > DEPTH_SD_HIGH_CM && stats.depthSd - (previous.depthSd ?? 0) >= 0.2) return '깊이 변동 증가';
  if (previous && stats.bpmSd !== null && stats.bpmSd > BPM_SD_HIGH && stats.bpmSd - (previous.bpmSd ?? 0) >= 5) return '속도 변동 증가';
  return '안정';
}

const fmt = (value: number | null, digits = 0, unit = '') => value === null ? '측정 없음' : `${value.toFixed(digits)}${unit}`;

export function analyzeSession(input: SessionAnalysisInput): SessionAnalysis {
  const profile = CPR_PROFILES[input.victimType];
  const range = profile.targetDepthCm;
  const rangeText = `${range.min}~${range.max}cm`;
  const providedTimes = input.events.flatMap((e) => finite(e.time) ? [e.time as number] : []);
  const historyEnd = (input.history ?? []).reduce((max, p) => finite(p.time) && p.time > max ? p.time : max, 0);
  const duration = Math.max(finite(input.elapsedSeconds) ? input.elapsedSeconds : 0, historyEnd, ...providedTimes, 0);
  const { events, dropped } = cleanEvents(input.events, duration);
  const total = computeStats(events, range);
  const sufficient = total.count >= MIN_VALID_EVENTS;
  const completed = input.compressionCount > 0 ? input.compressionCount : total.count;

  // Late-vs-early depth trend: first half against second half of the practice time.
  const half = duration / 2;
  const firstHalf = events.filter((e) => e.time < half);
  const secondHalf = events.filter((e) => e.time >= half);
  const halvesOk = firstHalf.length >= 3 && secondHalf.length >= 3;
  const firstHalfDepth = halvesOk ? mean(firstHalf.map((e) => e.depth)) : null;
  const secondHalfDepth = halvesOk ? mean(secondHalf.map((e) => e.depth)) : null;
  const lateDepthDrop = firstHalfDepth !== null && secondHalfDepth !== null ? firstHalfDepth - secondHalfDepth : null;
  const lateDecline = lateDepthDrop !== null && lateDepthDrop >= LATE_DEPTH_DROP_CM;

  const metrics: SessionMetrics = {
    victimLabel: profile.label, practiceSeconds: duration, completedCount: completed, validCount: total.count, rateValidCount: total.rateCount,
    score: input.score, grade: input.grade ?? null,
    avgDepth: total.avgDepth, avgBpm: total.avgBpm, avgRecoil: total.avgRecoil,
    depthGoodPercent: total.depthGoodPercent, rateGoodPercent: total.rateGoodPercent, properPercent: total.properPercent,
    firstHalfDepth, secondHalfDepth, lateDepthDrop, depthSd: total.depthSd, bpmSd: total.bpmSd, droppedCount: dropped
  };

  /* ---- segments ---- */
  const bounds = segmentBounds(duration);
  const segments: SegmentAnalysis[] = [];
  let previousStats: Stats | null = null;
  bounds.forEach(([start, end], index) => {
    const last = index === bounds.length - 1;
    const members = events.filter((e) => e.time >= start && (last ? e.time <= end : e.time < end));
    const stats = computeStats(members, range);
    const status = classifySegment(stats, previousStats, range);
    const depthChange = previousStats && stats.avgDepth !== null && previousStats.avgDepth !== null ? stats.avgDepth - previousStats.avgDepth : null;
    const bpmChange = previousStats && stats.avgBpm !== null && previousStats.avgBpm !== null ? stats.avgBpm - previousStats.avgBpm : null;
    const label = `${Math.round(start)}~${Math.round(end)}초`;
    const detailParts = [`압박 ${stats.count}회`, `깊이 ${fmt(stats.avgDepth, 1, 'cm')}`, `속도 ${fmt(stats.avgBpm, 0, '회/분')}`];
    if (stats.avgRecoil !== null) detailParts.push(`복귀율 ${fmt(stats.avgRecoil, 0, '%')}`);
    if (depthChange !== null) detailParts.push(`이전 구간 대비 깊이 ${depthChange >= 0 ? '+' : ''}${depthChange.toFixed(1)}cm`);
    segments.push({ label, startSeconds: start, endSeconds: end, status, count: stats.count, rateCount: stats.rateCount, avgDepth: stats.avgDepth, avgBpm: stats.avgBpm, avgRecoil: stats.avgRecoil, depthGoodPercent: stats.depthGoodPercent, rateGoodPercent: stats.rateGoodPercent, depthChange, bpmChange, line: `[${label}] ${status}`, detail: detailParts.join(' · ') });
    previousStats = stats;
  });

  /* ---- summary ---- */
  const summary = [`${profile.label} CPR ${sec(duration)} 실습에서 총 ${completed}회의 완료 압박이 기록되었습니다.`];
  if (completed !== total.count) summary.push(`그중 깊이를 분석할 수 있는 유효 기록은 ${total.count}회입니다.`);
  summary.push(total.properPercent !== null ? `깊이와 속도 동시 적정률은 ${total.properPercent}%였습니다.` : '속도가 측정된 압박이 부족해 깊이와 속도 동시 적정률은 계산하지 않았습니다.');
  if (input.score !== null) summary.push(`최종 점수는 ${input.score}점${input.grade ? ` (등급 ${input.grade})` : ''}입니다.`);

  /* ---- fatigue / time trend ---- */
  const fatigue: SessionAnalysis['fatigue'] = (() => {
    if (duration < FATIGUE_MIN_SECONDS) {
      return { state: 'short-session' as const, lines: ['현재 기록은 2분 전후 피로 추세를 판단하기에 충분하지 않습니다.', '이번 라운드에서는 깊이·속도·이완 패턴만 분석했습니다.', FATIGUE_DISCLAIMER] };
    }
    if (!halvesOk) return { state: 'insufficient-data' as const, lines: ['전반부·후반부 비교에 필요한 유효 압박이 부족해 후반부 추세를 판단하지 않았습니다.', FATIGUE_DISCLAIMER] };
    if (lateDecline) return { state: 'decline' as const, lines: ['후반부에 압박 깊이가 감소하는 추세가 나타났습니다.', '이는 장시간 압박에서 나타날 수 있는 품질 저하 신호입니다.', '다음 실습에서는 압박 자세를 점검하고 90~120초 전후 교대를 고려하세요.', FATIGUE_DISCLAIMER] };
    return { state: 'stable' as const, lines: ['후반부에도 압박 깊이가 큰 폭으로 감소하지 않았습니다.', '현재 기록에서는 뚜렷한 후반부 깊이 저하 신호가 보이지 않습니다.', FATIGUE_DISCLAIMER] };
  })();

  /* ---- strengths ---- */
  const strengths: string[] = [];
  if (!sufficient) {
    strengths.push('분석할 유효 압박이 부족해 잘한 점은 판단하지 않았습니다.');
  } else {
    const inRange = total.avgDepth !== null && total.avgDepth >= range.min && total.avgDepth <= range.max;
    const nearRange = total.avgDepth !== null && total.avgDepth >= range.min - 0.3 && total.avgDepth <= range.max + 0.3;
    const candidates: string[] = [];
    if ((total.properPercent ?? 0) >= GOOD_RATIO_PERCENT) candidates.push(`깊이와 속도를 동시에 목표 범위로 유지한 압박이 ${total.properPercent}%였습니다.`);
    if (inRange || (nearRange && (total.depthGoodPercent ?? 0) >= GOOD_RATIO_PERCENT)) candidates.push(`평균 압박 깊이는 ${cm(total.avgDepth)}로 목표 범위(${rangeText})${inRange ? ' 안이었습니다' : '에 가까웠습니다'}.`);
    if ((total.rateGoodPercent ?? 0) >= GOOD_RATIO_PERCENT) candidates.push(`압박 속도 ${RATE_RANGE[0]}~${RATE_RANGE[1]}회/분 적정 비율이 ${total.rateGoodPercent}%였습니다.`);
    if (halvesOk && lateDepthDrop !== null && lateDepthDrop < STABLE_DEPTH_DROP_CM) candidates.push('후반부에도 압박 깊이가 전반부와 비슷하게 유지되었습니다.');
    if (total.avgRecoil !== null && total.avgRecoil >= RECOIL_TARGET_PERCENT) candidates.push(`평균 복귀율은 ${fmt(total.avgRecoil, 0, '%')}로 목표(${RECOIL_TARGET_PERCENT}% 이상)를 충족했습니다.`);
    if (total.depthSd !== null && total.depthSd <= DEPTH_SD_LOW_CM) candidates.push(`압박 간 깊이 변동이 작아 일정하게 눌렀습니다(표준편차 ${total.depthSd.toFixed(1)}cm).`);
    if (segments.length >= 3 && segments[0].status === '안정') candidates.push('초반 구간부터 안정적으로 압박을 시작했습니다.');
    strengths.push(...candidates.slice(0, 3));
    if (!strengths.length) strengths.push('이번 기록에서는 목표 기준을 충족한 항목이 뚜렷하지 않아 교정 항목에 집중하세요.');
  }

  /* ---- correction (priority order from the specification) ---- */
  const depthLow = total.depthGoodPercent !== null && total.depthGoodPercent < LOW_RATIO_PERCENT;
  const rateLow = total.rateGoodPercent !== null && total.rateGoodPercent < LOW_RATIO_PERCENT;
  const tooFast = total.avgBpm !== null && total.avgBpm > RATE_RANGE[1];
  const tooSlow = total.avgBpm !== null && total.avgBpm < RATE_RANGE[0];
  const depthCorrection = (): string[] => {
    const lines = total.avgDepth !== null && total.avgDepth < range.min
      ? [`평균 압박 깊이가 ${cm(total.avgDepth)}로 목표(${rangeText})보다 얕은 경향이 관찰되었습니다.`]
      : total.avgDepth !== null && total.avgDepth > range.max
        ? [`평균 압박 깊이가 ${cm(total.avgDepth)}로 목표(${rangeText})보다 깊은 경향이 관찰되었습니다.`]
        : [`평균 깊이는 ${cm(total.avgDepth)}였지만 압박마다 목표 범위(${rangeText})를 자주 벗어났습니다.`];
    lines.push(`깊이 적정 비율은 ${total.depthGoodPercent}%였습니다. 다음 연습에서 확인해보세요.`);
    return lines;
  };
  const rateCorrection = (): string[] => {
    const lines = tooFast ? [`평균 압박 속도가 ${fmt(total.avgBpm, 0, '회/분')}로 목표(${RATE_RANGE[0]}~${RATE_RANGE[1]}회/분)보다 빠른 경향이 있었습니다.`]
      : tooSlow ? [`평균 압박 속도가 ${fmt(total.avgBpm, 0, '회/분')}로 목표(${RATE_RANGE[0]}~${RATE_RANGE[1]}회/분)보다 느린 경향이 있었습니다.`]
        : [`평균 속도는 ${fmt(total.avgBpm, 0, '회/분')}였지만 압박마다 리듬 차이가 커서 목표 범위를 자주 벗어났습니다.`];
    lines.push(`속도 적정 비율은 ${total.rateGoodPercent}%였습니다. 메트로놈 박자에 맞춰 점검이 필요합니다.`);
    return lines;
  };
  let correction: SessionAnalysis['correction'] = null;
  const missingRatio = completed > 0 ? Math.max(0, (input.missingCount ?? 0)) / completed : 0;
  if (!sufficient) {
    correction = { id: 'insufficient-data', lines: [`유효하게 기록된 압박이 ${total.count}회뿐이라 깊이·속도 분석의 신뢰도가 낮습니다.`, '센서 연결과 압박 시작 상태를 확인한 뒤 다시 실습해 보세요.'] };
  } else if (depthLow && (!rateLow || (total.depthGoodPercent as number) <= (total.rateGoodPercent as number))) {
    correction = { id: 'depth-ratio', lines: depthCorrection() };
  } else if (rateLow) {
    correction = { id: 'rate-ratio', lines: rateCorrection() };
  } else if (lateDecline) {
    correction = { id: 'late-depth-drop', lines: [`후반부에 압박 깊이가 ${cm(firstHalfDepth)}에서 ${cm(secondHalfDepth)}로 감소하는 추세가 관찰되었습니다.`, duration >= FATIGUE_MIN_SECONDS ? `${sec(half)} 이후 깊이 저하 가능성이 나타났습니다.` : '짧은 실습이라 원인을 단정하지 않고, 다음 연습에서 같은 패턴이 반복되는지 확인해보세요.'] };
  } else if (tooFast) {
    correction = { id: 'rate-fast', lines: rateCorrection() };
  } else if (tooSlow) {
    correction = { id: 'rate-slow', lines: rateCorrection() };
  } else if (total.avgRecoil !== null && total.avgRecoil < RECOIL_TARGET_PERCENT) {
    correction = { id: 'recoil', lines: [`평균 복귀율이 ${fmt(total.avgRecoil, 0, '%')}로 목표(${RECOIL_TARGET_PERCENT}% 이상)보다 낮아 압박 후 이완 부족 가능성이 나타났습니다.`, '압박 사이에 가슴 위에서 체중을 완전히 풀어주는지 다음 연습에서 확인해보세요.'] };
  } else if ((total.depthSd !== null && total.depthSd > DEPTH_SD_HIGH_CM) || (total.bpmSd !== null && total.bpmSd > BPM_SD_HIGH)) {
    const depthVariable = total.depthSd !== null && total.depthSd > DEPTH_SD_HIGH_CM;
    correction = { id: 'variability', lines: [depthVariable ? `압박 깊이의 변동이 컸습니다(표준편차 ${(total.depthSd as number).toFixed(1)}cm).` : `압박 속도의 변동이 컸습니다(표준편차 ${(total.bpmSd as number).toFixed(0)}회/분).`, '일정한 깊이와 리듬을 유지하는지 다음 연습에서 확인해보세요.'] };
  } else if (missingRatio >= SENSOR_UNSTABLE_MISSING_RATIO) {
    correction = { id: 'sensor-unstable', lines: [`센서가 개별 압박을 놓친 비율이 ${Math.round(missingRatio * 100)}%로 높아 센서 데이터가 불안정했을 가능성이 있습니다.`, '센서 고정 상태와 연결을 점검한 뒤 다시 측정해보세요.'] };
  }

  // A shallow second half is usually *why* the depth ratio is low, so name it in the same card.
  if (correction?.id === 'depth-ratio' && lateDecline) {
    correction.lines.push(`특히 후반부에 깊이가 ${cm(firstHalfDepth)}에서 ${cm(secondHalfDepth)}로 감소하는 추세가 관찰되었습니다.`);
  }

  /* ---- next goals (3~4 max) ---- */
  const goals: string[] = [];
  if (!sufficient) goals.push('다음 실습에서 유효 압박 10회 이상 확보');
  else {
    if (total.avgDepth !== null && total.avgDepth > range.max) goals.push(`압박 깊이를 ${range.max}cm 이하로 조절`);
    else goals.push(`평균 깊이 ${range.min.toFixed(1)}cm 이상 유지 (목표 ${rangeText})`);
    if (total.rateCount > 0) goals.push(`속도 ${RATE_RANGE[0]}~${RATE_RANGE[1]}회/분 유지`);
    if (lateDecline) goals.push(`후반부에도 깊이 ${range.min}cm 이상 유지`);
    if (total.avgRecoil !== null && total.avgRecoil < RECOIL_TARGET_PERCENT) goals.push(`압박 후 복귀율 ${RECOIL_TARGET_PERCENT}% 이상 시도`);
    if ((total.depthSd !== null && total.depthSd > DEPTH_SD_HIGH_CM) || (total.bpmSd !== null && total.bpmSd > BPM_SD_HIGH)) goals.push('압박 사이의 리듬 차이를 줄이기');
    if (lateDecline && duration >= FATIGUE_MIN_SECONDS) goals.push('장시간 실습 시 90~120초 전후 교대 고려');
  }
  if (!goals.length) goals.push('다음 실습에서 유효 압박 10회 이상 확보');

  return { sufficient, metrics, summary, strengths, correction, goals: goals.slice(0, 4), segments, fatigue, limitations: LIMITATION_LINES };
}
