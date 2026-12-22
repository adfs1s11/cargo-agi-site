export const metricDefaults = Object.freeze({
  volume:20, continuity:20, destVariety:20, customerVariety:20, systemUse:20,
});

export function validEvaluationWeights(weights) {
  const values = Object.keys(metricDefaults).map(key => weights?.[key]);
  return values.every(n => Number.isInteger(n) && n >= 0 && n <= 100)
    && values.reduce((a,b) => a+b,0) === 100 && weights.systemUse < 100;
}

export function evaluationWeights(saved) {
  // Six-metric settings must not leak obsolete metrics into period scores.
  if (!validEvaluationWeights(saved)) return {...metricDefaults};
  return Object.fromEntries(Object.keys(metricDefaults).map(key => [key,saved[key]]));
}

export const accidentGrades = [
  ['중대사고','차량 교환·환불'],['대형사고','수리 및 감가 지원'],['일반사고','수리 후 재출고'],
  ['미세데미지','광택 및 기타 조치'],['클레임','단순 클레임·원인 불명 데미지']
];
export const gradeLabel=row=>accidentGrades[row.accidentGrade-1]
  ? row.accidentGrade+'등급 '+accidentGrades[row.accidentGrade-1][0]+(row.gradePending?' (예상 · 확인 필요)':'') : '등급 미정';
export function suggestGrade(type,description='',request='',extra=''){
  const result=(accidentGrade,gradeBasis,gradePending=true)=>({accidentGrade,gradePending,gradeBasis});
  if(['클레임','원인 불명 데미지'].includes(type))return result(5,'유형 기준 · '+type,false);
  if(type!=='사고')return result(0,'',false);
  const note=[description,request,extra].join(' ').replace(/\s/g,'');
  if(!note)return result(0,'');
  if(/(?:차량|신차|차량전체|완성차)(?:을|으로|대금)?(?:교환|교체|환불)|전액환불/.test(note)&&!/(?:미정|아님|불가|취소|없음|거절|요청|검토)/.test(note))
    return result(1,'차량 교환 또는 환불 언급 · 실제 처리 확인');
  if(/감가(?:상각)?(?:비|액|비용|보상금)?(?:지원|보상|지급)/.test(note)&&!/미지원|없음|취소|거절|요청|검토|아님/.test(note))
    return result(2,'감가 지원 언급 · 수리 및 지원 여부 확인');
  if(/원인(?:불명|미상)|오상차|상차전데미지|도장불량|빗물유비|빗물유입|듀빌건|단순민원/.test(note))return result(5,'클레임 또는 상차 전 이상 정황 · 유형 확인');
  if(/수리비|수리후|재출고|정비완료|판금|도색|글래스교환|교체|파손|찢김|칠까짐|돌빵|유리/.test(note))
    return result(3,'수리·부품 손상 정황 · 재출고 여부 확인');
  if(/광택|폴리싱|컴파운드|시트오염|가니[시쉬]|가니쉬|몰딩|자체처리|페인트|나뭇가지/.test(note))
    return result(4,'표면 손상 또는 자체 조치 정황 · 수리 여부 확인');
  if(/스크래치|스크레치|스크래[취치]|scratch/i.test(note)&&!/공제|보험/.test(note))
    return result(4,'긁힘 기록 · 광택 등으로 복구했는지 확인');
  if(/사고부위미기재/.test(note)&&!/범퍼|찍힘|휠|타이어|파손|긁힘/.test(note))return result(0,'손상 부위와 조치 내용 확인 필요');
  if(!/손상|데미지|손실|손해|충돌|접촉|추돌|사고|찍힘|수리|휠|타이어|부식|긁힘|범퍼|루프|도어|휀다|문콕|트렁크|스크래치|몰딩|휀더|라이트|램프/.test(note))return result(0,'손상과 조치 확인 필요');
  return result(3,'손상 기록 기준 추정 · 실제 수리 및 재출고 여부 미확인');
}

export function usageInPeriod(days,from,to) {
  let used=0,unused=0;
  for(const [day,value] of Object.entries(days||{})){
    if(day<from||day>to)continue;
    if(value==='used')used++;
    if(value==='unused')unused++;
  }
  return {used,unused,checked:used+unused};
}

export const isMailClaim=i=>i.type==='클레임'&&/^inc_mc_[a-f0-9]{32}$/.test(i.id);
export const reviewableIncident=i=>i.type==='사고'||isMailClaim(i);
export const reviewPoints=(i,points={})=>isMailClaim(i)?Math.max(0,Number(points[i.severity]??({상:8,중:4,하:1})[i.severity])||0):accidentPoints(i.severity,points);
export function confirmedAccident(i){
  const r=i.incidentReview;
  return i.status!=='history'&&reviewableIncident(i)&&!!i.driverId&&r?.confirmed===true&&r.fault===true&&r.evidence===true&&!!r.reason?.trim()&&!!r.actor;
}
export function accidentPoints(severity,points={}){
  return Math.min(20,Math.max(0,Number(points[severity]??({상:8,중:4,하:1})[severity])||0)*2);
}
export function confirmedPenalty(records,points={}){
  return Math.min(20,records.filter(confirmedAccident).reduce((sum,i)=>sum+reviewPoints(i,points),0));
}
export function incidentEstimate(records,points={}) {
  const defaults={상:8,중:4,하:1};
  let total=0;
  for(const event of records) {
    if(!['사고','클레임'].includes(event.type)||!Object.hasOwn(defaults,event.severity))continue;
    if(event.status==='history'||confirmedAccident(event))continue;
    total+=event.type==='사고'?accidentPoints(event.severity,points):Math.max(0,Number(points[event.severity]??defaults[event.severity])||0);
  }
  return Math.min(20,total);
}
