import type { AttemptPayload, SaveAttemptResult, SaveStatus } from '../types/exhibition.types';

export const MAX_SAVE_RETRIES = 5;
export const SAVE_RETRY_DELAY_MS = 3000;
type EntryState = 'saving' | 'retrying' | 'saved' | 'failed';
interface Entry { payload: AttemptPayload; state: EntryState; retries: number; timer: ReturnType<typeof setTimeout> | null }
export interface SaveQueueOptions {
  send: (payload: AttemptPayload) => Promise<SaveAttemptResult>;
  onChange?: () => void;
  retryDelayMs?: number;
  maxRetries?: number;
}

/**
 * Saves each attempt independently: a 재도전 round or the next participant finishing never
 * cancels another attempt's pending retry, and one attemptUuid is only ever submitted once.
 * (The server is also idempotent on attempt_uuid as a second safety net.)
 */
export function createSaveQueue(options: SaveQueueOptions) {
  const entries = new Map<string, Entry>();
  const delay = options.retryDelayMs ?? SAVE_RETRY_DELAY_MS;
  const maxRetries = options.maxRetries ?? MAX_SAVE_RETRIES;
  let lastResult: SaveAttemptResult | null = null;
  let disposed = false;
  const changed = () => { if (!disposed) options.onChange?.(); };

  async function attempt(uuid: string): Promise<void> {
    const entry = entries.get(uuid);
    if (!entry || disposed) return;
    entry.state = 'saving'; entry.timer = null; changed();
    try {
      const result = await options.send(entry.payload);
      if (entries.get(uuid) !== entry) return;
      entry.state = 'saved'; lastResult = result;
    } catch {
      if (entries.get(uuid) !== entry || disposed) return;
      if (entry.retries < maxRetries) {
        entry.retries += 1; entry.state = 'retrying';
        entry.timer = setTimeout(() => { void attempt(uuid); }, delay);
      } else entry.state = 'failed';
    }
    changed();
  }
  const clearTimers = () => entries.forEach((entry) => { if (entry.timer) clearTimeout(entry.timer); });
  return {
    save(payload: AttemptPayload): Promise<void> {
      if (entries.has(payload.attemptUuid)) return Promise.resolve();
      entries.set(payload.attemptUuid, { payload, state: 'saving', retries: 0, timer: null });
      return attempt(payload.attemptUuid);
    },
    /** Manual retry for attempts that used up their automatic retries. */
    retryFailed(): Promise<void[]> {
      return Promise.all([...entries.entries()].filter(([, entry]) => entry.state === 'failed').map(([uuid, entry]) => { entry.retries = 0; return attempt(uuid); }));
    },
    reset() { clearTimers(); entries.clear(); lastResult = null; changed(); },
    /** Re-arm after a (StrictMode) simulated unmount. */
    activate() { disposed = false; },
    dispose() { disposed = true; clearTimers(); },
    getStatus(): SaveStatus {
      const states = [...entries.values()].map((entry) => entry.state);
      if (states.includes('failed')) return 'failed';
      if (states.includes('retrying')) return 'retrying';
      if (states.includes('saving')) return 'saving';
      return states.length ? 'saved' : 'idle';
    },
    getLastResult: () => lastResult,
    size: () => entries.size
  };
}
