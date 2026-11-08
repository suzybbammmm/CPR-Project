import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { AdminAttemptsTable } from './AdminAttemptsTable';
import type { AdminAttempt } from '../api/admin';

const row = (over: Partial<AdminAttempt>): AdminAttempt => ({ id: 1, attemptUuid: 'u', playerOrder: 0, victimType: 'adult', score: 70, grade: 'B', xp: 70, maxCombo: 3, compressionCount: 40, observedCount: 40, missingCount: 0, averageDepth: 5.1, averageBpm: 110, averageRecoil: 90, depthGoodPercent: 80, rateGoodPercent: 80, elapsedSeconds: 30, completedAt: '2026-11-08T03:00:00Z', invalidatedAt: null, invalidatedReason: null, studentNumber: '20240001', name: '김하나', phone: '01012345678', attemptNo: 1, attemptTotal: 1, isBest: true, ...over });

it('lists every challenge of a participant and marks only the representative one', () => {
  const html = renderToStaticMarkup(<AdminAttemptsTable attempts={[row({ id: 3, attemptNo: 3, attemptTotal: 3, score: 40, isBest: false }), row({ id: 2, attemptNo: 2, attemptTotal: 3, score: 90, grade: 'S', isBest: true }), row({ id: 1, attemptNo: 1, attemptTotal: 3, score: 70, isBest: false })]} />);
  expect(html.match(/<tr/g)).toHaveLength(4);                        // header + 3 attempts
  for (const text of ['1회차/3', '2회차/3', '3회차/3', '<th>도전</th>']) expect(html).toContain(text);
  expect(html.match(/adm-badge-best/g)).toHaveLength(1);
  expect(html).toContain('010-1234-5678');                           // admin keeps full contact details
});
it('does not badge single-attempt participants and flags invalidated attempts', () => {
  const html = renderToStaticMarkup(<AdminAttemptsTable attempts={[row({}), row({ id: 2, invalidatedAt: '2026-11-08T04:00:00Z', isBest: false })]} />);
  expect(html).not.toContain('adm-badge-best');
  expect(html).toContain('adm-badge-invalid');
  expect(html).toContain('adm-row-invalid');
});
