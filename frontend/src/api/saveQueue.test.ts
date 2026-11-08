import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSaveQueue } from './saveQueue';
import type { AttemptPayload, SaveAttemptResult } from '../types/exhibition.types';

const payload = (id: string): AttemptPayload => ({ attemptUuid: id, sessionUuid: 's', studentNumber: '2024', name: '김하나', playerOrder: 0, elapsedSeconds: 30, victimType: 'adult', score: 80, compressionEvents: [] });
const ok: SaveAttemptResult = { attemptId: 1, score: 80, grade: 'A', xp: 1, maxCombo: 1, scoreCorrected: false, existing: false };
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('save queue', () => {
  it('submits the same attemptUuid only once', async () => {
    const send = vi.fn().mockResolvedValue(ok);
    const q = createSaveQueue({ send });
    await q.save(payload('a')); await q.save(payload('a'));
    expect(send).toHaveBeenCalledTimes(1);
    expect(q.getStatus()).toBe('saved');
  });

  it('keeps retrying a failed attempt even when another attempt (a retry round) is saved meanwhile', async () => {
    const send = vi.fn(async (p: AttemptPayload) => { if (p.attemptUuid === 'a' && send.mock.calls.filter(([x]) => x.attemptUuid === 'a').length < 3) throw new Error('offline'); return ok; });
    const q = createSaveQueue({ send, retryDelayMs: 1000, maxRetries: 5 });
    await q.save(payload('a'));
    expect(q.getStatus()).toBe('retrying');
    await q.save(payload('b'));                                       // would have cancelled 'a' in the old single-slot hook
    expect(q.getStatus()).toBe('retrying');
    await vi.advanceTimersByTimeAsync(1000); await vi.advanceTimersByTimeAsync(1000);
    expect(q.getStatus()).toBe('saved');
    expect(send.mock.calls.filter(([x]) => x.attemptUuid === 'a')).toHaveLength(3);
    expect(send.mock.calls.filter(([x]) => x.attemptUuid === 'b')).toHaveLength(1);
  });

  it('shows failed after the retry limit and allows a manual retry', async () => {
    let healthy = false;
    const send = vi.fn(async () => { if (!healthy) throw new Error('down'); return ok; });
    const q = createSaveQueue({ send, retryDelayMs: 10, maxRetries: 2 });
    await q.save(payload('a'));
    await vi.advanceTimersByTimeAsync(100);
    expect(q.getStatus()).toBe('failed');
    expect(send).toHaveBeenCalledTimes(3);
    healthy = true;
    await q.retryFailed();
    expect(q.getStatus()).toBe('saved');
  });
});
