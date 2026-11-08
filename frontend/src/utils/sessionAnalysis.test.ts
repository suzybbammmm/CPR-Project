import { describe, expect, it } from 'vitest';
import { FATIGUE_DISCLAIMER, LIMITATION_LINES, analyzeSession, segmentBounds, type SessionAnalysisInput } from './sessionAnalysis';
import { ANALYSIS_SCENARIOS, buildScenario } from './sessionAnalysisScenarios';

const allText = (a: ReturnType<typeof analyzeSession>) => [...a.summary, ...a.strengths, ...(a.correction?.lines ?? []), ...a.goals, ...a.segments.flatMap((s) => [s.line, s.detail]), ...a.fatigue.lines].join('\n');

describe('analyzeSession — baseline and per-victim targets', () => {
  it('rates a stable adult session as stable with strengths and no correction', () => {
    const a = analyzeSession(ANALYSIS_SCENARIOS.stable());
    expect(a.sufficient).toBe(true);
    expect(a.metrics.properPercent).toBe(100);
    expect(a.correction).toBeNull();
    expect(a.strengths.length).toBeGreaterThan(0);
    expect(a.strengths.join()).toContain('목표 범위(5~6cm)');
    expect(a.segments.every((s) => s.status === '안정')).toBe(true);
  });
  it('uses the child (4~5cm) and infant (3.5~4.5cm) ranges instead of the adult range', () => {
    const child = analyzeSession(buildScenario({ victimType: 'child' }));
    const infant = analyzeSession(buildScenario({ victimType: 'infant' }));
    expect(child.metrics.depthGoodPercent).toBe(100);
    expect(infant.metrics.depthGoodPercent).toBe(100);
    expect(child.strengths.join()).toContain('4~5cm');
    expect(infant.strengths.join()).toContain('3.5~4.5cm');
    expect(child.goals.join()).toContain('4~5cm');
    expect(infant.goals.join()).toContain('3.5~4.5cm');
    // adult depth applied to an infant is clearly too deep
    const tooDeep = analyzeSession(buildScenario({ victimType: 'infant', depth: () => 5.5 }));
    expect(tooDeep.correction?.id).toBe('depth-ratio');
    expect(tooDeep.correction?.lines.join()).toContain('깊은 경향');
  });
  it('is fully deterministic: the same input gives byte-identical output', () => {
    const input = ANALYSIS_SCENARIOS.lateDepthDrop();
    expect(JSON.stringify(analyzeSession(input))).toBe(JSON.stringify(analyzeSession(input)));
  });
});

describe('analyzeSession — corrections by priority', () => {
  it('flags shallow average depth', () => {
    const a = analyzeSession(buildScenario({ depth: () => 4.2 }));
    expect(a.correction?.id).toBe('depth-ratio');
    expect(a.correction?.lines[0]).toContain('얕은 경향');
    expect(a.goals[0]).toContain('5.0cm 이상');
  });
  it('flags excessive average depth', () => {
    const a = analyzeSession(buildScenario({ depth: () => 6.8 }));
    expect(a.correction?.id).toBe('depth-ratio');
    expect(a.correction?.lines[0]).toContain('깊은 경향');
    expect(a.goals[0]).toContain('6cm 이하');
  });
  it('flags rate too fast and too slow', () => {
    const fast = analyzeSession(ANALYSIS_SCENARIOS.tooFast());
    const slow = analyzeSession(ANALYSIS_SCENARIOS.tooSlow());
    expect(fast.correction?.lines[0]).toContain('빠른 경향');
    expect(slow.correction?.lines[0]).toContain('느린 경향');
    expect(fast.segments.every((s) => s.status === '속도 과다')).toBe(true);
    expect(slow.segments.every((s) => s.status === '속도 부족')).toBe(true);
  });
  it('prefers the weaker of depth and rate ratios', () => {
    const a = analyzeSession(buildScenario({ depth: () => 4.0, bpm: () => 110 }));
    expect(a.correction?.id).toBe('depth-ratio');
    const b = analyzeSession(buildScenario({ depth: () => 5.5, bpm: () => 140 }));
    expect(b.correction?.id).toBe('rate-ratio');
  });
  it('flags low recoil as possible insufficient release, only as a data observation', () => {
    const a = analyzeSession(ANALYSIS_SCENARIOS.poorRecoil());
    expect(a.correction?.id).toBe('recoil');
    expect(a.correction?.lines[0]).toContain('이완 부족 가능성');
    expect(a.goals.join()).toContain('복귀율 90% 이상');
    expect(a.segments[0].status).toBe('이완 부족 가능성');
  });
  it('detects a late depth drop and says so even when the depth ratio is also low', () => {
    const a = analyzeSession(ANALYSIS_SCENARIOS.lateDepthDrop());
    expect(a.metrics.lateDepthDrop).toBeGreaterThanOrEqual(0.5);
    expect(a.correction?.lines.join()).toContain('후반부');
    expect(a.goals.join()).toContain('후반부에도 깊이 5cm 이상 유지');
    expect(a.goals.join()).toContain('90~120초 전후 교대');
  });
  it('detects a late drop on its own when the overall depth ratio stays acceptable', () => {
    const a = analyzeSession(buildScenario({ seconds: 120, depth: (t) => (t < 60 ? 5.9 : 5.3) }));
    expect(a.metrics.depthGoodPercent).toBe(100);
    expect(a.correction?.id).toBe('late-depth-drop');
    expect(a.correction?.lines[1]).toContain('깊이 저하 가능성');
  });
  it('reports a stable second half without inventing a decline', () => {
    const a = analyzeSession(ANALYSIS_SCENARIOS.long120());
    expect(a.fatigue.state).toBe('stable');
    expect(a.fatigue.lines.join()).toContain('뚜렷한 후반부 깊이 저하 신호가 보이지 않습니다');
  });
  it('flags unstable sensor data last, when everything else is fine', () => {
    const a = analyzeSession({ ...buildScenario(), missingCount: 40 });
    expect(a.correction?.id).toBe('sensor-unstable');
  });
  it('flags large variability when the ratios are acceptable but pressing is uneven', () => {
    const a = analyzeSession(buildScenario({ perSecond: 2, depth: (t) => (Math.floor(t * 2) % 5 < 3 ? 5.5 : 2.5) }));
    expect(a.metrics.depthGoodPercent).toBe(60);
    expect(a.correction?.id).toBe('variability');
    expect(a.goals).toContain('압박 사이의 리듬 차이를 줄이기');
  });
});

describe('analyzeSession — insufficient data and data cleaning', () => {
  it('stops analysing and does not praise when there are fewer than 5 valid events', () => {
    const a = analyzeSession(ANALYSIS_SCENARIOS.insufficient());
    expect(a.sufficient).toBe(false);
    expect(a.correction?.id).toBe('insufficient-data');
    expect(a.strengths).toEqual(['분석할 유효 압박이 부족해 잘한 점은 판단하지 않았습니다.']);
    expect(a.goals).toEqual(['다음 실습에서 유효 압박 10회 이상 확보']);
    expect(a.segments.every((s) => s.status === '데이터 부족')).toBe(true);
  });
  it('handles an empty session without NaN or crashes', () => {
    const a = analyzeSession({ victimType: 'adult', elapsedSeconds: 120, compressionCount: 0, events: [], score: null });
    expect(a.sufficient).toBe(false);
    expect(allText(a)).not.toMatch(/NaN|undefined|Infinity/);
    expect(a.summary[0]).toContain('0회');
  });
  it('excludes null/zero BPM from rate statistics but keeps them for depth', () => {
    const input = buildScenario({ firstBpmNull: true });
    input.events.push({ depth: 5.5, bpm: 0, recoil: 95, time: 29.9 }, { depth: 5.5, bpm: -3, recoil: 95, time: 29.95 });
    const a = analyzeSession(input);
    expect(a.metrics.validCount).toBe(input.events.length);
    expect(a.metrics.rateValidCount).toBe(input.events.length - 3);
    expect(a.metrics.avgBpm).toBeGreaterThan(100);
    expect(a.metrics.avgBpm).toBeLessThan(120);
  });
  it('drops duplicate and invalid events', () => {
    const input = buildScenario();
    const first = input.events[0];
    input.events.push({ ...first }, { depth: 0, bpm: 110, recoil: 95, time: 5 }, { depth: Number.NaN, bpm: 110, recoil: 95, time: 6 });
    const a = analyzeSession(input);
    expect(a.metrics.droppedCount).toBe(3);
    expect(a.metrics.validCount).toBe(input.events.length - 3);
  });
  it('mentions that only some compressions had usable detail when the firmware counted more', () => {
    const a = analyzeSession({ ...buildScenario(), compressionCount: 80 });
    expect(a.summary.join()).toContain('총 80회의 완료 압박');
    expect(a.summary.join()).toContain('유효 기록은');
  });
});

describe('segments and time trend', () => {
  it('splits a 30s practice into three 10s segments', () => {
    expect(segmentBounds(30)).toEqual([[0, 10], [10, 20], [20, 30]]);
    expect(analyzeSession(ANALYSIS_SCENARIOS.short30()).segments.map((s) => s.label)).toEqual(['0~10초', '10~20초', '20~30초']);
  });
  it('splits 60s into four 15s segments and 120s into four 30s segments', () => {
    expect(segmentBounds(60)).toEqual([[0, 15], [15, 30], [30, 45], [45, 60]]);
    expect(analyzeSession(ANALYSIS_SCENARIOS.long120()).segments.map((s) => s.label)).toEqual(['0~30초', '30~60초', '60~90초', '90~120초']);
    expect(segmentBounds(150)).toHaveLength(5);
  });
  it('puts every event into exactly one segment', () => {
    const a = analyzeSession(ANALYSIS_SCENARIOS.long120());
    expect(a.segments.reduce((sum, s) => sum + s.count, 0)).toBe(a.metrics.validCount);
  });
  it('classifies the later segments of a late drop and reports change versus the previous segment', () => {
    const a = analyzeSession(ANALYSIS_SCENARIOS.lateDepthDrop());
    expect(a.segments.map((s) => s.status)).toEqual(['안정', '안정', '깊이 부족', '깊이 부족']);
    expect(a.segments[2].depthChange).toBeLessThan(-0.5);
  });
  it('spreads events evenly over the practice time when they carry no timestamps', () => {
    const input = ANALYSIS_SCENARIOS.long120();
    const noTime: SessionAnalysisInput = { ...input, events: input.events.map((event) => ({ depth: event.depth, bpm: event.bpm, recoil: event.recoil })) };
    expect(analyzeSession(noTime).segments.map((s) => s.status)).toEqual(analyzeSession(input).segments.map((s) => s.status));
  });
  it('does not judge fatigue from a 30s practice', () => {
    const a = analyzeSession(buildScenario({ depth: (t) => (t < 15 ? 5.8 : 5.0) }));
    expect(a.fatigue.state).toBe('short-session');
    expect(a.fatigue.lines.join()).toContain('2분 전후 피로 추세를 판단하기에 충분하지 않습니다');
    expect(a.fatigue.lines).toContain(FATIGUE_DISCLAIMER);
    // the late drop is still described as a data pattern, not as fatigue
    expect(a.correction?.lines.join()).not.toContain('피로');
  });
  it('always carries the fatigue disclaimer and the scope limitations', () => {
    for (const make of Object.values(ANALYSIS_SCENARIOS)) {
      const a = analyzeSession(make());
      expect(a.fatigue.lines).toContain(FATIGUE_DISCLAIMER);
      expect(a.limitations).toEqual(LIMITATION_LINES);
    }
  });
});

describe('wording safety (no diagnosis, nothing unmeasured)', () => {
  it('never uses forbidden claims and never analyses hand position, posture or ventilation', () => {
    const banned = ['피로가 진단', '근력이 부족', '환자에게 위험', '생존율', '손 위치가 잘못', '환기가 부족', '자세가 잘못'];
    for (const make of Object.values(ANALYSIS_SCENARIOS)) {
      const text = allText(analyzeSession(make()));
      for (const phrase of banned) expect(text).not.toContain(phrase);
      expect(text).not.toMatch(/손 위치|환기|환자 상태/);
    }
  });
  it('states clearly what was not measured', () => {
    expect(LIMITATION_LINES.join('\n')).toContain('손 위치·자세·환기량·환자 상태는 측정하지 않았습니다');
    expect(LIMITATION_LINES.join('\n')).toContain('실제 의료 판단을 대체하지 않습니다');
  });
});
