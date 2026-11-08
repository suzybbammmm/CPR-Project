import type { TeamRoundResult } from '../live/teamSession';
import type { VictimType } from '../utils/cprGuidance';
import { LIMITATION_LINES } from '../utils/sessionAnalysis';
import { analyzeTeamResult } from '../utils/teamResultAnalysis';

const List = ({ items }: { items: readonly string[] }) => <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>;

export function SessionAnalysisPanel({ result, victimType, label }: { result: TeamRoundResult; victimType: VictimType; label?: string }) {
  const analysis = analyzeTeamResult(result, victimType);
  return <article className="tp-analysis tp-panel" aria-label={label ? `${label} AI 세션 분석` : 'AI 세션 분석'}>
    <header className="tp-analysis-heading">
      <span className="tp-eyebrow">AI SESSION ANALYSIS</span>
      <h2>AI 세션 분석{label ? <small> · {label}</small> : null}</h2>
      <p>가이드라인 기반 규칙 분석 · 같은 기록은 항상 같은 결과가 나와요 (생성형 AI 아님)</p>
    </header>
    <section className="tp-analysis-block"><h3>이번 실습 요약</h3>{analysis.summary.map((line) => <p key={line}>{line}</p>)}</section>
    <div className="tp-analysis-columns">
      <section className="tp-analysis-block is-good"><h3>잘한 점</h3><List items={analysis.strengths}/></section>
      <section className="tp-analysis-block is-fix"><h3>가장 큰 교정</h3>{analysis.correction ? <List items={analysis.correction.lines}/> : <p>뚜렷하게 교정할 항목이 보이지 않습니다. 현재 수준을 유지하세요.</p>}</section>
      <section className="tp-analysis-block is-goal"><h3>다음 실습 목표</h3><List items={analysis.goals}/></section>
    </div>
    <section className="tp-analysis-block"><h3>시간대별 분석</h3>
      <ol className="tp-analysis-segments">{analysis.segments.map((segment) => <li key={segment.label} data-status={segment.status}><strong>[{segment.label}] {segment.status}</strong><span>{segment.detail}</span></li>)}</ol>
      <div className="tp-analysis-fatigue" data-state={analysis.fatigue.state}>{analysis.fatigue.lines.map((line) => <p key={line}>{line}</p>)}</div>
    </section>
  </article>;
}

export function SessionAnalysisLimits() {
  return <section className="tp-analysis-limits tp-panel" aria-labelledby="analysis-limits-title"><h3 id="analysis-limits-title">분석 범위와 한계</h3><List items={LIMITATION_LINES}/></section>;
}
