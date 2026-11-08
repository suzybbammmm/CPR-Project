/**
 * Optional demo-only variations so every "AI 세션 분석" case can be reproduced on /participant?mode=demo:
 *   ?scenario=fast | slow | shallow | deep | recoil | decline
 * Without the parameter the demo behaves exactly as before. Live mode never reads it.
 */
export type DemoScenario = 'fast' | 'slow' | 'shallow' | 'deep' | 'recoil' | 'decline';
const NAMES: readonly DemoScenario[] = ['fast', 'slow', 'shallow', 'deep', 'recoil', 'decline'];
export interface DemoValues { depthCm: number; rate: number; recoil: number | null }

export function readDemoScenario(search: string = typeof window === 'undefined' ? '' : window.location.search): DemoScenario | null {
  const value = new URLSearchParams(search).get('scenario');
  return NAMES.find((name) => name === value) ?? null;
}
export function adjustDemoValues(scenario: DemoScenario | null, elapsedMs: number, values: DemoValues): DemoValues {
  switch (scenario) {
    case 'fast': return { ...values, rate: 138 };
    case 'slow': return { ...values, rate: 82 };
    case 'shallow': return { ...values, depthCm: values.depthCm * 0.78 };
    case 'deep': return { ...values, depthCm: values.depthCm * 1.25 };
    case 'recoil': return { ...values, recoil: 72 };
    case 'decline': return { ...values, depthCm: Math.max(1, values.depthCm - Math.min(1.2, (elapsedMs / 30000) * 1.2)) };
    default: return values;
  }
}
