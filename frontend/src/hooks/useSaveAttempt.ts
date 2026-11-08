import { useCallback, useEffect, useState } from 'react';
import { saveAttempt } from '../api/attempts';
import { createSaveQueue } from '../api/saveQueue';
import type { AttemptPayload } from '../types/exhibition.types';

export { MAX_SAVE_RETRIES, SAVE_RETRY_DELAY_MS } from '../api/saveQueue';

export function useSaveAttempt() {
  const [, setVersion] = useState(0);
  const [queue] = useState(() => createSaveQueue({ send: saveAttempt, onChange: () => setVersion((value) => value + 1) }));
  useEffect(() => { queue.activate(); return () => queue.dispose(); }, [queue]);
  const save = useCallback((payload: AttemptPayload) => { void queue.save(payload); }, [queue]);
  const retryFailed = useCallback(() => { void queue.retryFailed(); }, [queue]);
  const reset = useCallback(() => queue.reset(), [queue]);
  return { status: queue.getStatus(), lastResult: queue.getLastResult(), save, retryFailed, reset };
}
