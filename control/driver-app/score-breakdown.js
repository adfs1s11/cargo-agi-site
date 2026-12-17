export const sampleScore={
 base:77.5,available:100,count:80,days:12,customers:5,destinations:20,used:8,checked:10,bonus:4,
 targets:{volume:100,days:16,destRatio:0.64,customers:5},
 weights:{volume:20,continuity:20,destVariety:20,customerVariety:20,systemUse:20},
 scores:{volume:16,continuity:13,destVariety:12.5,customerVariety:20,systemUse:16},
 grades:[['S',80],['A',72],['B',65],['C',60],['D',50],['F',0]]
};
const fmt=n=>Number.isFinite(n)?n.toLocaleString('ko-KR',{maximumFractionDigits:2}):'—';
export function scoreBreakdown(r){
 const d=r.detail, t=d.targets;
 const panel=document.createElement('section');panel.className='score-box';
 const metrics=[
  ['volume','운송량',fmt(d.count)+'대 운송 · 기준 '+fmt(t.volume)+'대'],
  ['continuity','근무 지속성',fmt(d.days)+'일 근무 · 기준 '+fmt(t.days)+'일 · 근속 가점 '+fmt(d.bonus)+'점(20점 기준)'],
  ['destVariety','도착지 다양성',fmt(d.destinations)+'곳 · 운송량 대비 '+fmt(100*d.destinations/d.count)+'% · 기준 '+fmt(t.destRatio*100)+'%'],
  ['customerVariety','거래처 다양성',fmt(d.customers)+'곳 · 기준 '+fmt(t.customers)+'곳'],
  ['systemUse','시스템 활용',d.checked?fmt(d.checked)+'일 확인 중 '+fmt(d.used)+'일 사용':'기록이 없어 환산 대상에서 제외']
 ];
 const append=(el,str,where=panel)=>{const v=document.createElement(el);v.textContent=str;where.append(v);return v};
 append('h2','점수 산정 내역');
 for(const [key,name,desc] of metrics){
  const line=append('div',''),score=d.scores[key],max=d.weights[key];
  append('strong',name,line);
  append('b',score==null?'평가 제외':fmt(score)+' / '+fmt(max)+'점',line);
  const meter=append('progress','',line);meter.max=max||1;meter.value=score||0;meter.setAttribute('aria-label',name);meter.hidden=score==null||max===0;
  append('small',desc,line);
 }
 const raw=Object.values(d.scores).reduce((sum,s)=>sum+(s||0),0);
 append('p',fmt(raw)+' / '+fmt(d.available)+'점 → 100점 환산 '+fmt(d.base)+'점');
 append('strong','확정 사고 감점 '+fmt(r.penalty)+'점 반영 후 '+fmt(r.score)+'점');
 const details=append('details','');append('summary','계산 방법과 등급 기준',details);
 append('p','운송량·거래처 수는 기준 대비 비율로 계산합니다. 근무 지속성은 근무일 달성률 60%에 근속 가점을 더합니다. 도착지는 기준 대비 비율의 제곱근, 시스템 활용은 확인일 대비 사용일 비율을 적용합니다. 각 항목에는 배점 한도가 있습니다.',details);
 append('p',d.grades.map(([g,n])=>g+' '+fmt(n)+'점 이상').join(' · '),details);
 return panel;
}
