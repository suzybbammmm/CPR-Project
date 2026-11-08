import { describe, expect, it } from 'vitest';
import { TEAM_ROUND_MS, createTeamSession, startTeamRound, recordTeamFrame, finishTeamRound, nextTeamRound, retryTeamRound, selectBestResults, bestResultFor, compareResults, attemptsFor, buildAttemptPayload, type TeamSession, type TeamRoundResult } from './teamSession';
import type { SensorReading } from './sensorState';

const frame = (count: number, overrides: Partial<SensorReading> = {}): SensorReading => ({ type: 'reading', deviceId: 'one', sequence: count, timestamp: count * 500, depth: 0, bpm: 110, compressionCount: count, compressionPeakCm: 5.5, compressionBpm: 110, recoilPercent: 98, accelZ: 0, gyroZ: 0, ...overrides });
const people = [{ studentNumber: '20240001', name: '김하나', phone: '01011112222' }, { studentNumber: '20240002', name: '이두리' }];

/** Play one round with `n` completions whose depth decides the score (5.5cm = perfect, 2cm = miss). */
function play(state: TeamSession, startAt: number, n: number, depth: number, baseCount = 100): TeamSession {
  let t = startAt;
  for (let i = 1; i <= n; i++) { t += 550; state = recordTeamFrame(state, frame(baseCount + i, { compressionPeakCm: depth }), t, true, t); }
  return finishTeamRound(state, (state.startedAt ?? startAt) + TEAM_ROUND_MS);
}
const registered = (players: number): TeamSession => ({ ...createTeamSession(players, 'child'), participants: people.slice(0, players) });

describe('retry (재도전) state transitions', () => {
  it('keeps participant, order and victim type, makes a new attemptUuid and resets round state', () => {
    let s = startTeamRound(registered(1), 1000, frame(100));
    s = play(s, 1000, 6, 4.5);
    expect(s.phase).toBe('results');
    const first = s.results[0];
    const retried = retryTeamRound(s, 0, 50_000, frame(200));
    expect(retried).toMatchObject({ phase: 'active', startedAt: 50_000, currentPlayerIndex: 0, victimType: 'child', compressionCount: 0, missingCount: 0, events: [], history: [], lastReceivedAt: null });
    expect(retried.previousFrame?.compressionCount).toBe(200);   // baseline re-captured, not the old round's counter
    expect(retried.participants).toEqual(s.participants);
    expect(retried.sessionUuid).toBe(s.sessionUuid);
    expect(retried.results).toEqual([first]);                        // earlier attempt untouched
    const done = play(retried, 50_000, 3, 5.0, 200);
    expect(done.results).toHaveLength(2);
    expect(done.results[1].attemptUuid).not.toBe(first.attemptUuid);
    expect(done.results[1]).toMatchObject({ playerIndex: 0, roundNumber: 2, participant: people[0] });
    expect(done.results[1].compressionCount).toBe(3);                // no events from the first round leaked in
    expect(done.results[1].history).toHaveLength(3);                 // graph history starts empty for the new round
    expect(first.history).toHaveLength(6);
    expect(done.results[0].roundNumber).toBe(1);
  });

  it('ignores sensor frames that belong to the previous round or arrive before the retry started', () => {
    let s = startTeamRound(registered(1), 1000, frame(100));
    s = play(s, 1000, 2, 5.5);
    s = retryTeamRound(s, 0, 40_000, frame(130));
    s = recordTeamFrame(s, frame(131), 40_100, true, 39_000);        // stale (received before the retry)
    expect(s.events).toHaveLength(0);
    s = recordTeamFrame(s, frame(131), 40_700, true, 40_700);
    s = recordTeamFrame(s, frame(132), 41_300, true, 41_300);
    expect(s.events).toHaveLength(2);                                // only completions 131 and 132 relative to the retry baseline (130)
    expect(s.compressionCount).toBe(2);
  });

  it('retry from a hand-off returns to that hand-off and keeps the participant order', () => {
    let s = startTeamRound(registered(2), 1000, frame(100));
    s = play(s, 1000, 4, 5.5);
    expect(s.phase).toBe('handoff');
    expect(retryTeamRound(s, 1, 40_000, frame(100))).toBe(s);        // only the participant who just played may retry here
    s = retryTeamRound(s, 0, 40_000, frame(100));
    s = play(s, 40_000, 5, 5.5);
    expect(s).toMatchObject({ phase: 'handoff', currentPlayerIndex: 0 });
    s = nextTeamRound(s, 80_000, frame(100));
    expect(s).toMatchObject({ phase: 'active', currentPlayerIndex: 1 });
    s = play(s, 80_000, 4, 5.5);
    expect(s.phase).toBe('results');
    expect(s.results.map((r) => [r.playerIndex, r.roundNumber])).toEqual([[0, 1], [0, 2], [1, 1]]);
  });

  it('retry after the last participant goes straight back to final results (also for earlier participants)', () => {
    let s = startTeamRound(registered(2), 1000, frame(100));
    s = play(s, 1000, 4, 5.5);
    s = nextTeamRound(s, 40_000, frame(100));
    s = play(s, 40_000, 4, 5.5);
    expect(s.phase).toBe('results');
    s = retryTeamRound(s, 0, 80_000, frame(100));                    // first participant retries from the final screen
    expect(s).toMatchObject({ phase: 'active', currentPlayerIndex: 0 });
    s = play(s, 80_000, 4, 5.5);
    expect(s.phase).toBe('results');                                 // not 'handoff'
    s = retryTeamRound(s, 1, 120_000, frame(100));
    s = play(s, 120_000, 4, 5.5);
    expect(s.phase).toBe('results');
    expect(s.results.map((r) => `${r.playerIndex}:${r.roundNumber}`)).toEqual(['0:1', '1:1', '0:2', '1:2']);
  });

  it('refuses retry before anything was played or while a round is active', () => {
    const setup = registered(1);
    expect(retryTeamRound(setup, 0, 1, null)).toBe(setup);
    const active = startTeamRound(setup, 1000, frame(1));
    expect(retryTeamRound(active, 0, 2000, frame(1))).toBe(active);
  });
});

describe('representative (best) record', () => {
  const result = (over: Partial<TeamRoundResult>): TeamRoundResult => ({ attemptUuid: 'u', playerIndex: 0, elapsedSeconds: 30, compressionCount: 5, observedCount: 5, missingCount: 0, score: 50, avgDepth: 5, avgBpm: 110, avgRecoil: 90, depthGoodPercent: 50, rateGoodPercent: 50, maxCombo: 1, history: [], roundNumber: 1, ...over });

  it('keeps the old best when a retry scores lower and switches when a retry scores higher', () => {
    const a = result({ attemptUuid: 'a', score: 80, roundNumber: 1 });
    const lower = result({ attemptUuid: 'b', score: 55, roundNumber: 2 });
    expect(selectBestResults([a, lower]).map((r) => r.attemptUuid)).toEqual(['a']);
    const higher = result({ attemptUuid: 'c', score: 92, roundNumber: 3, maxCombo: 7 });
    const best = selectBestResults([a, lower, higher]);
    expect(best).toHaveLength(1);
    expect(best[0]).toBe(higher);                                     // score, grade, XP, combo, history all come from this one record
    expect(attemptsFor([a, lower, higher], 0)).toHaveLength(3);
  });

  it('breaks equal scores by depth%, rate%, max combo, then the earlier attempt', () => {
    const base = result({ attemptUuid: 'base', score: 70 });
    expect(compareResults(result({ attemptUuid: 'd', score: 70, depthGoodPercent: 60 }), base)).toBeLessThan(0);
    expect(compareResults(result({ attemptUuid: 'r', score: 70, rateGoodPercent: 60 }), base)).toBeLessThan(0);
    expect(compareResults(result({ attemptUuid: 'c', score: 70, maxCombo: 5 }), base)).toBeLessThan(0);
    expect(compareResults(base, result({ attemptUuid: 'later', score: 70, roundNumber: 2 }))).toBeLessThan(0);
    expect(compareResults(result({ score: 71, depthGoodPercent: 0 }), result({ score: 70, depthGoodPercent: 100 }))).toBeLessThan(0);
  });

  it('treats a missing score as the lowest and selects per participant in participant order', () => {
    const rs = [result({ attemptUuid: 'n', playerIndex: 1, score: null }), result({ attemptUuid: 'p1', playerIndex: 1, score: 10 }), result({ attemptUuid: 'z', playerIndex: 0, score: 0 })];
    expect(selectBestResults(rs).map((r) => r.attemptUuid)).toEqual(['z', 'p1']);
    expect(bestResultFor(rs, 1)?.attemptUuid).toBe('p1');
  });
});

describe('attempt payloads', () => {
  it('builds a server payload per attempt from the stored events and skips unregistered demo rounds', () => {
    let s = startTeamRound(registered(1), 1000, frame(100));
    s = play(s, 1000, 3, 5.0);
    const payload = buildAttemptPayload(s.results[0], s)!;
    expect(payload).toMatchObject({ attemptUuid: s.results[0].attemptUuid, sessionUuid: s.sessionUuid, studentNumber: '20240001', name: '김하나', phone: '01011112222', scoringVersion: 2, victimType: 'child', playerOrder: 0, playerCount: 1 });
    expect(payload.compressionEvents).toHaveLength(3);
    const demo = startTeamRound(createTeamSession(1, 'adult'), 1000, frame(100));
    expect(buildAttemptPayload(play(demo, 1000, 2, 5.5).results[0], demo)).toBeNull();
  });
});
