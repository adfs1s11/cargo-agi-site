// Driver operating history only. No link to equipment, capacity or dispatch eligibility.
export const loadBands=['세이프티로더','파비스','세미트레일러','풀트레일러'];
export const loadRanges=['1~2대','3~5대','6대','7대 이상'];
export function loadIndex(units){
  if(!Number.isSafeInteger(units)||units<1)throw Error('회전별 적재 대수를 확인하세요.');
  return units<3?0:units<6?1:units===6?2:3;
}
function summarize(list){
  const distribution=loadBands.map(()=>0);
  let units=0;
  for(const t of list){distribution[loadIndex(t.units)]++;units+=t.units;}
  const max=Math.max(...distribution);
  const last=[...list].reverse().find(t=>distribution[loadIndex(t.units)]===max);
  return {trips:list.length,units,distribution,category:loadBands[loadIndex(last.units)]};
}
export function driverPeriod(trips,from,to){
  const seq=trips.filter(t=>t.date>=from&&t.date<=to).sort((a,b)=>a.date.localeCompare(b.date)||a.turn-b.turn);
  if(!seq.length)return null;
  if(seq.some((x,i)=>!Number.isInteger(x.turn)||x.turn<1||(i>0&&x.date===seq[i-1].date&&x.turn===seq[i-1].turn)))throw Error('기사별 운행일·회전이 중복되거나 누락됐습니다.');
  const months=[...new Set(seq.map(t=>t.date.slice(0,7)))].map(month=>({month,...summarize(seq.filter(t=>t.date.startsWith(month)))}));
  const recent=seq.slice(-10),sample=summarize(recent),last=seq.at(-1);
  const tail=recent.slice(-3);
  const shift=tail.length===3&&tail.every(t=>loadIndex(t.units)===loadIndex(last.units))&&loadBands[loadIndex(last.units)]!==sample.category;
  const basis=shift?tail:recent;
  const chosen=summarize(basis);
  return {from,to,first:seq[0].date,last:last.date,trips:seq.length,units:months.reduce((s,m)=>s+m.units,0),months,
    category:chosen.category,provisional:seq.length<3,reason:shift?'last3':'recent10',basisFrom:basis[0].date,sample:chosen,
    lastTurn:last.turn,lastUnits:last.units,source:'dispatch-h2-v1'};
}
export function currentLoad(driver){
  const records=driver?.driverLoadHistory;
  return Array.isArray(records)?records.filter(x=>x?.to&&loadBands.includes(x.category)).sort((a,b)=>b.to.localeCompare(a.to))[0]:null;
}
export function loadLabel(row){
  return row?row.category+(row.provisional?' (잠정)':''):'미분류';
}
