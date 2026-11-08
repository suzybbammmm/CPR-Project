import { createTeamSession, startTeamRound, recordTeamFrame, finishTeamRound } from '../live/teamSession';
import type { SensorReading } from '../live/sensorState';
const sensorFrame: SensorReading={type:'reading',deviceId:'one',sequence:10,timestamp:1000,depth:0.7,bpm:110,compressionCount:10,compressionPeakCm:5.4,compressionBpm:110,recoilPercent:95,accelZ:0,gyroZ:0};
import { summarizeChart } from '../utils/practiceChart';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TeamPracticeScreen, TeamPracticeScreenProps } from './TeamPracticeScreen';
import type { TeamRoundResult } from '../live/teamSession';
import { ANALYSIS_SCENARIOS } from '../utils/sessionAnalysisScenarios';
import { getParticipantReading } from '../demo/scenario';
const base: TeamPracticeScreenProps = {
 mode:'live',victimType:'adult',playerCount:4,phase:'setup',currentPlayerIndex:0,elapsedSeconds:0,remainingSeconds:30,connected:false,
 reading:{...getParticipantReading(0),recoil:null},results:[],coach:{severity:'offline',title:'연결 대기',action:'센서를 연결하세요.',rationale:'새 데이터가 없습니다.',criterion:'실제 센서'},
 onConfigure:()=>undefined,onStart:()=>undefined,onEndRound:()=>undefined,onNextPlayer:()=>undefined,onChangeSettings:()=>undefined
};
describe('TeamPracticeScreen',()=>{
 it('offers all team sizes and 30-second rounds',()=>{const html=renderToStaticMarkup(<TeamPracticeScreen {...base}/>);for(const n of [1,2,3,4])expect(html).toContain(`>${n}명<`);expect(html).toContain('한 사람당 30초');expect(html).toContain('영아');});
 it('hides stale readings and unknown recoil',()=>{const html=renderToStaticMarkup(<TeamPracticeScreen {...base} phase="active"/>);expect(html).toContain('센서 연결 대기');expect(html).toContain('측정 대기');expect(html).not.toContain('NaN');});
 it('shows the next person handoff',()=>{const html=renderToStaticMarkup(<TeamPracticeScreen {...base} phase="handoff"/>);expect(html).toContain('2번 참가자');expect(html).toContain('준비 완료');});
 it('keeps missing scores unknown',()=>{const result={attemptUuid:'test-uuid-0',playerIndex:0,elapsedSeconds:120,compressionCount:0,observedCount:0,missingCount:0,score:null,avgDepth:null,avgBpm:null,avgRecoil:null,depthGoodPercent:null,rateGoodPercent:null,history:[]};const html=renderToStaticMarkup(<TeamPracticeScreen {...base} phase="results" results={[result]}/>);expect(html).toContain('분석 대기');expect(html).toContain('유효 기록 0회');expect(html).not.toContain('NaN');});
});

it('shows live XP/combo and explains the scoring rules',()=>{
 const html=renderToStaticMarkup(<TeamPracticeScreen {...base} phase="active" connected game={{xp:12,combo:6,maxCombo:6,scoredCount:6,score:100,grade:'S'}}/>);
 for(const text of ['100점','12 XP','>6</strong><span>콤보','MISS 0','BAD 5','GOOD 10','GREAT 15','PERFECT 20'])expect(html).toContain(text);
});

it('ranks four participants and displays score, grade, XP and best combo',()=>{
 const results=[90,80,80,60].map((score,playerIndex)=>({attemptUuid:`test-uuid-${playerIndex}`,playerIndex,elapsedSeconds:120,compressionCount:200,observedCount:200,missingCount:0,score,xp:score*4,maxCombo:12,grade:score>=90?'S':'A',avgDepth:5.4,avgBpm:110,avgRecoil:98,depthGoodPercent:90,rateGoodPercent:90,history:[]}));
 const html=renderToStaticMarkup(<TeamPracticeScreen {...base} phase="results" results={results}/>);
 for(const text of ['1번 참가자 1위','2번 참가자 2위','3번 참가자 2위','4번 참가자 4위','등급 S','최대 12콤보'])expect(html).toContain(text);
});

it('shows both depth and rate corrections using the completed peak',()=>{
 const html=renderToStaticMarkup(<TeamPracticeScreen {...base} phase="active" connected reading={{...base.reading,depthCm:0,rate:90,compressionCount:7}} game={{xp:12,combo:6,maxCombo:6,scoredCount:6,score:100,grade:'S',gamePoints:160,assessmentDepth:4}}/>);
 for(const text of ['더 깊게 누르세요!','속도를 더 올리세요!','×2','160','완료 압박 기준']) expect(html).toContain(text);
});
it('renders live depth immediately and does not keep the completed peak on screen',()=>{
 const html=renderToStaticMarkup(<TeamPracticeScreen {...base} phase="active" connected reading={{...base.reading,depthCm:5.2,rate:110,compressionCount:7}} game={{xp:2,combo:0,maxCombo:1,scoredCount:2,score:50,grade:'D',gamePoints:20,assessmentDepth:4,lastJudgement:'miss'}}/>);
 expect(html).toContain('5.2<small>cm');
 expect(html).toContain('GOOD');
 expect(html).toContain('기준에 가까워요');
});
it('shows the registered participant name in the live header',()=>{
 const html=renderToStaticMarkup(<TeamPracticeScreen {...base} phase="active" connected participants={[{name:'제수지',studentNumber:'202245830'}]} />);
 expect(html).toContain('<h1>제수지 <small>1/4</small></h1>');
 expect(html).not.toContain('<h1>1번 참가자');
});
it('suppresses stale combo encouragement while disconnected',()=>{
 const html=renderToStaticMarkup(<TeamPracticeScreen {...base} phase="active" game={{xp:12,combo:6,maxCombo:6,scoredCount:6,score:100,grade:'S'}}/>);
 expect(html).toContain('보너스 일시 정지');
 expect(html).not.toContain('보너스까지');
});

it('moves depth and rate charts from the active screen to the scrollable results',()=>{
 const history=[{time:0,depth:0,bpm:0},{time:1,depth:5.4,bpm:110}];
 const result={attemptUuid:'chart-result',playerIndex:0,elapsedSeconds:12,compressionCount:2,observedCount:2,missingCount:0,score:100,avgDepth:5.4,avgBpm:110,avgRecoil:100,depthGoodPercent:100,rateGoodPercent:100,history};
 const active=renderToStaticMarkup(<TeamPracticeScreen {...base} phase="active" connected/>);
 const results=renderToStaticMarkup(<TeamPracticeScreen {...base} phase="results" playerCount={1} results={[result]}/>);
 expect(active).not.toContain('실시간 압박 그래프');
 expect(active).not.toContain('30초 압박 깊이 그래프');
 expect(active).not.toContain('30초 압박 속도 그래프');
 for(const text of ['참가자별 깊이·속도 기록','30초 압박 깊이 그래프','30초 압박 속도 그래프','아래로 스크롤']) expect(results).toContain(text);
 expect(results).toContain('viewBox="0 0 610 250"');
});

it('compresses the whole waveform into smooth result curves',()=>{
 const history=Array.from({length:301},(_,index)=>({time:index/10,depth:index%10===5?5.4:0,bpm:110}));
 const result={attemptUuid:'spaced-chart',playerIndex:0,elapsedSeconds:30,compressionCount:50,observedCount:50,missingCount:0,score:100,avgDepth:5.4,avgBpm:110,avgRecoil:100,depthGoodPercent:100,rateGoodPercent:100,history};
 const html=renderToStaticMarkup(<TeamPracticeScreen {...base} phase="results" playerCount={1} results={[result]}/>);
 const lines=[...html.matchAll(/data-sample-count="(\d+)" d="([^"]*)"/g)];
 expect(lines).toHaveLength(2);
 expect(Number(lines[0][1])).toBeLessThanOrEqual(120);
 expect(Number(lines[1][1])).toBe(60);
 expect(lines[0][2]).toContain(' C ');
 const depths=summarizeChart(history,'depth').map(point=>point.value);
 expect(Math.max(...depths)).toBe(5.4);
 expect(Math.min(...depths)).toBe(0);
});

it('keeps the completed judgement during release while displaying live depth',()=>{
 const html=renderToStaticMarkup(<TeamPracticeScreen {...base} phase="active" connected reading={{...base.reading,depthCm:0,rate:110,compressionCount:7}} game={{xp:20,combo:1,maxCombo:1,scoredCount:1,score:100,grade:'S',assessmentDepth:5.4,assessmentBpm:110}}/>);
 expect(html).toContain('0.0<small>cm');
 expect(html).toContain('PERFECT');
});

it('renders actual recorded metrics with a resting sensor offset',()=>{
 let state=startTeamRound(createTeamSession(1,'adult'),1000,{...sensorFrame,depth:0.7});
 state=recordTeamFrame(state,{...sensorFrame,sequence:11,timestamp:1600,compressionCount:11,depth:0.8,compressionPeakCm:5.4},1600,true,1600);
 state=recordTeamFrame(state,{...sensorFrame,sequence:12,timestamp:2200,compressionCount:12,depth:0.7,compressionPeakCm:4.5},2200,true,2200);
 state=finishTeamRound(state,3000);
 const html=renderToStaticMarkup(<TeamPracticeScreen {...base} phase="results" results={state.results}/>);
 for(const text of ['>75</strong>','>5.0 ','>110 ','평균 깊이','평균 속도','완료 압박']) expect(html).toContain(text);
 expect(html).not.toContain('분석 대기');
});

const attempt = (over: Partial<TeamRoundResult>): TeamRoundResult => ({ attemptUuid: 'a', playerIndex: 0, elapsedSeconds: 30, compressionCount: 40, observedCount: 40, missingCount: 0, score: 60, avgDepth: 5.2, avgBpm: 108, avgRecoil: 92, depthGoodPercent: 70, rateGoodPercent: 70, maxCombo: 3, xp: 60, grade: 'C', history: [], roundNumber: 1, participant: { studentNumber: '20240001', name: '김하나' }, ...over });
const normalizeMode = (html: string) => html.replace(/시연 · 가상 센서|실제 센서 연결됨|시연 모드 · 가상 센서 데이터|교육용 프로토타입 · 실제 센서 측정/g, 'MODE');

describe('retry (재도전) UI',()=>{
 it('puts the retry button below the result content (after the graphs) and explains what a retry does',()=>{
  const html=renderToStaticMarkup(<TeamPracticeScreen {...base} phase="results" playerCount={1} results={[attempt({})]}/>);
  expect(html).toContain('재도전하기');
  expect(html).toContain('이전 기록은 모두 보존');
  expect(html).toContain('가장 높은 점수가 대표 기록');
  expect(html.indexOf('tp-retry-section')).toBeGreaterThan(html.indexOf('30초 압박 속도 그래프'));
  expect(html.indexOf('tp-retry-section')).toBeGreaterThan(html.indexOf('tp-result-note'));
  expect(html.indexOf('tp-retry-section')).toBeGreaterThan(html.lastIndexOf('tp-result-history-group'));
 });
 it('shows only the highest-score attempt as the representative result and lists every attempt',()=>{
  const first=attempt({attemptUuid:'a',score:60,roundNumber:1}), second=attempt({attemptUuid:'b',score:90,grade:'S',roundNumber:2,avgDepth:5.5,maxCombo:9,xp:90}), third=attempt({attemptUuid:'c',score:40,roundNumber:3});
  const html=renderToStaticMarkup(<TeamPracticeScreen {...base} phase="results" playerCount={1} results={[first,second,third]}/>);
  expect(html).toContain('<strong>90</strong>');
  expect(html).not.toContain('<strong>60</strong>');
  expect(html).toContain('도전 3회 중 최고 점수 · 2회차');
  expect(html).toContain('등급 S');
  expect(html).toContain('최대 9콤보');
  expect(html.match(/tp-result-history-group/g)?.length).toBe(1);
  for(const text of ['1회차','2회차','3회차','60점','90점','40점','대표']) expect(html).toContain(text);
  expect(html).toContain('1위');
 });
 it('lets each participant retry on the final screen and ranks by representative scores',()=>{
  const results=[attempt({attemptUuid:'p0a',playerIndex:0,score:50}),attempt({attemptUuid:'p0b',playerIndex:0,score:95,roundNumber:2}),attempt({attemptUuid:'p1a',playerIndex:1,score:80,participant:{studentNumber:'20240002',name:'이두리'}})];
  const html=renderToStaticMarkup(<TeamPracticeScreen {...base} phase="results" playerCount={2} results={results}/>);
  expect(html).toContain('김하나 재도전하기');
  expect(html).toContain('이두리 재도전하기');
  expect(html).toContain('김하나 · 20240001 1위');
  expect(html).toContain('이두리 · 20240002 2위');
 });
 it('offers a retry on the hand-off screen without breaking the next-participant flow',()=>{
  const results=[attempt({attemptUuid:'a',score:60}),attempt({attemptUuid:'b',score:80,roundNumber:2})];
  const html=renderToStaticMarkup(<TeamPracticeScreen {...base} phase="handoff" playerCount={2} currentPlayerIndex={0} participants={[{studentNumber:'20240001',name:'김하나'},{studentNumber:'20240002',name:'이두리'}]} results={results}/>);
  expect(html).toContain('준비 완료 · 다음 30초 시작');
  expect(html).toContain('2회차 도전 · 최고 80점이 대표 기록');
  expect(html).toContain('재도전하기');
  expect(html.indexOf('재도전하기')).toBeGreaterThan(html.indexOf('준비 완료 · 다음 30초 시작'));
  expect(html).toContain('이두리님, 준비됐나요?');
 });
 it('labels the active screen as a retry',()=>{
  const html=renderToStaticMarkup(<TeamPracticeScreen {...base} phase="active" connected playerCount={1} participants={[{studentNumber:'20240001',name:'김하나'}]} results={[attempt({})]}/>);
  expect(html).toContain('김하나 · 재도전 1회');
 });
 it('renders identical retry screens in demo and live mode',()=>{
  const results=[attempt({attemptUuid:'a',score:60}),attempt({attemptUuid:'b',score:80,roundNumber:2})];
  for(const phase of ['results','handoff'] as const){
   const props={...base,connected:true,phase,playerCount:2,currentPlayerIndex:0,results};
   const demo=normalizeMode(renderToStaticMarkup(<TeamPracticeScreen {...props} mode="demo"/>));
   const live=normalizeMode(renderToStaticMarkup(<TeamPracticeScreen {...props} mode="live"/>));
   expect(demo).toBe(live);
   expect(demo).toContain('재도전하기');
  }
 });
 it('keeps save status visible and offers a manual re-save after failure',()=>{
  const html=renderToStaticMarkup(<TeamPracticeScreen {...base} phase="results" playerCount={1} results={[attempt({})]} saveStatus="failed" onRetrySave={()=>undefined}/>);
  expect(html).toContain('저장 실패');
  expect(html).toContain('다시 저장');
 });
});

describe('AI 세션 분석 (규칙 기반) on the result screen',()=>{
 const withEvents=(name:keyof typeof ANALYSIS_SCENARIOS,over:Partial<TeamRoundResult>={})=>{const s=ANALYSIS_SCENARIOS[name]();return attempt({elapsedSeconds:s.elapsedSeconds,compressionCount:s.compressionCount,events:s.events.map(({depth,bpm,recoil,time})=>({depth,bpm,recoil,time})),...over});};
 const render=(mode:'demo'|'live',results:TeamRoundResult[],players=1)=>renderToStaticMarkup(<TeamPracticeScreen {...base} mode={mode} connected phase="results" playerCount={players} results={results}/>);
 it('shows every analysis section in the required order, ending with the limits and the retry button',()=>{
  const html=render('live',[withEvents('lateDepthDrop')]);
  const order=['tp-results-grid','AI 세션 분석','이번 실습 요약','잘한 점','가장 큰 교정','다음 실습 목표','시간대별 분석','tp-result-note','tp-result-history-group','분석 범위와 한계','tp-retry-section'].map(text=>html.indexOf(text));
  expect(order.every(index=>index>=0)).toBe(true);
  expect([...order].sort((a,b)=>a-b)).toEqual(order);
  expect(html).toContain('[90~120초]');
  expect(html).toContain('90~120초 전후 교대');
 });
 it('uses real measured values and 30s segments for the default practice',()=>{
  const html=render('live',[withEvents('stable')]);
  for(const text of ['[0~10초] 안정','[10~20초] 안정','[20~30초] 안정','성인 CPR 30초 실습','2분 전후 피로 추세를 판단하기에 충분하지 않습니다'])expect(html).toContain(text);
  expect(html).not.toContain('NaN');
 });
 it('states the scope limits and never claims to analyse hand position, ventilation or patient condition',()=>{
  const html=render('live',[withEvents('tooFast')]);
  expect(html).toContain('손 위치·자세·환기량·환자 상태는 측정하지 않았습니다');
  expect(html).toContain('피로 분석은 의학적 진단이 아니라 데이터 추세 분석입니다');
  expect(html).toContain('생성형 AI 아님');
  const analysisOnly=html.slice(html.indexOf('tp-analysis-list'),html.indexOf('tp-result-note'));
  expect(analysisOnly).not.toMatch(/손 위치|환기|환자 상태/);
 });
 it('explains insufficient data instead of inventing praise',()=>{
  const html=render('live',[attempt({events:[],compressionCount:0,observedCount:0})]);
  expect(html).toContain('분석할 유효 압박이 부족해 잘한 점은 판단하지 않았습니다');
  expect(html).toContain('데이터 부족');
 });
 it('renders one analysis per participant (representative attempt) in a team',()=>{
  const results=[withEvents('stable',{attemptUuid:'x1',playerIndex:0,score:90}),withEvents('tooSlow',{attemptUuid:'x2',playerIndex:1,score:50,participant:{studentNumber:'20240002',name:'이두리'}})];
  const html=render('live',results,2);
  expect(html.match(/<article class="tp-analysis tp-panel"/g)?.length).toBe(2);
  expect(html).toContain('속도 부족');
 });
 it('uses exactly the same analysis structure and text in demo and live',()=>{
  const results=[withEvents('lateDepthDrop')];
  const cut=(html:string)=>html.slice(html.indexOf('tp-analysis-list'),html.indexOf('tp-result-note'));
  expect(cut(render('demo',results))).toBe(cut(render('live',results)));
  expect(normalizeMode(render('demo',results))).toBe(normalizeMode(render('live',results)));
 });
 it('analyses the representative (best) attempt only, matching the score shown',()=>{
  const low=withEvents('tooFast',{attemptUuid:'low',score:30,roundNumber:1}),high=withEvents('stable',{attemptUuid:'high',score:95,roundNumber:2});
  const html=render('live',[low,high]);
  expect(html).not.toContain('빠른 경향');
  expect(html).toContain('최종 점수는 95점');
 });
});
