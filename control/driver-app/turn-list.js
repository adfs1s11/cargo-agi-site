export const division=r=>r.departmentLabel==='KGM'?'KGM':'수입차';
export const turn=r=>r.turn&&String(r.turn)!=='0'?String(r.turn)+'회전':'회전 미지정';
export const sortTurns=(a,b)=>a.localeCompare(b,'ko',{numeric:true});
export const groupLabel=r=>division(r)+' · '+turn(r);
export const isMissing=r=>!String(r.position||'').trim()&&!r.yardReleased;
export function locationLabel(r){
 if(r.yardReleased)return '반출 기록 · 이전 위치 '+(r.lastYardPosition||'미확인');
 return String(r.position||'').trim()||'위치 미등록';
}
