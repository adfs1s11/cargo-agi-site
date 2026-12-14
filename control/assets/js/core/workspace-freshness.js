import {workspaceProfile,workspaceRpc,workspaceSession} from './supabase-session.js';

const format=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
export function koreaTime(value,missing='기록 없음'){
  const time=value?Date.parse(value):NaN;
  return Number.isFinite(time)?format.format(time):missing;
}
const scope=()=>JSON.stringify([workspaceProfile()?.id,workspaceProfile()?.accessRevision,workspaceSession()?.nonce]);
// A sleeping tab can miss midnight. Recheck the day immediately on return,
// independently of sheet timestamps, with one timer per mounted view.
export function watchDispatchClock(anchor,tick){
  let timer,running=false,again=false,stopped=false;
  function stop(){
    stopped=true;clearTimeout(timer);
    document.removeEventListener('visibilitychange',check);
    window.removeEventListener('pageshow',check);
    window.removeEventListener('focus',check);
    observer.disconnect();
  }
  async function check(){
    if(stopped||!anchor.isConnected)return stop();
    if(running){again=true;return;}
    clearTimeout(timer);
    if(document.hidden)return;
    running=true;
    try{await tick();}
    finally{
      running=false;
      if(stopped||!anchor.isConnected)stop();
      else{
        const untilMidnight=86400000-(Date.now()+9*3600000)%86400000;
        timer=setTimeout(check,again?0:Math.min(60000,untilMidnight+30));
        again=false;
      }
    }
  }
  const observer=new MutationObserver(()=>{if(!anchor.isConnected)stop();});
  for(let el=anchor.parentElement;el;el=el.parentElement)observer.observe(el,{childList:true});
  document.addEventListener('visibilitychange',check);
  window.addEventListener('pageshow',check);
  window.addEventListener('focus',check);
  timer=setTimeout(check,0);
  return stop;
}
export function relativeBoardRange(params,today,addDays){
  if(params.has('date')||params.has('from'))return null;
  const mode=params.get('follow');
  if(mode==='tomorrow'){
    const tomorrow=addDays(today,1);
    return {from:tomorrow,to:tomorrow,mode};
  }
  if(mode==='next-day')return {from:today,to:addDays(today,1),mode};
  if(mode==='today'||!params.get('q'))return {from:today,to:today,mode:'today'};
  return null;
}
export function sheetWindowVersion(days,from,to){
  return days.filter(d=>d.day>=from&&d.day<=to&&d.applied_at)
    .map(d=>d.day+'='+d.applied_at).sort().join('|');
}
let latestTime,latestSheet;
export const revisionLabel=value=>Number.isSafeInteger(value)?'원장 개정 '+value.toLocaleString('ko-KR')+'차':'원장 개정 미확인';
export function showRevisionTime(host,manifest,label='표시 원장',compact=false){
  if(!host||!manifest||!Number.isSafeInteger(manifest.revision))return;
  const key=JSON.stringify([scope(),manifest.baseImportId,manifest.revision]);
  host.dataset.basis=key;
  const prefix=compact?label+' · ':label+(Number.isSafeInteger(manifest.counts?.dispatch)?' '+manifest.counts.dispatch.toLocaleString('ko-KR')+'건':'')+' · '+revisionLabel(manifest.revision)+' · 기록 시각 ';
  host.textContent=prefix+'조회 중…';
  if(latestTime?.key!==key){
    const request=workspaceRpc('tms_workspace_revision_time',{p_base:manifest.baseImportId,p_revision:manifest.revision},{timeoutMs:6000});
    latestTime={key,request};
    request.catch(()=>{if(latestTime?.request===request)latestTime=null;});
  }
  const set=value=>{if(host.isConnected&&host.dataset.basis===key)host.textContent=prefix+value;};
  latestTime.request.then(value=>set(compact?(Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value))+' 기준':'기준 시각 미확인'):koreaTime(value,'시각 미확인')+' (한국시간)'),()=>set('확인 불가'));
}
export function readSheetStatus({force=false}={}){
  const key=scope();
  if(latestSheet?.key===key&&!latestSheet.done)return latestSheet.request;
  const entry={key,done:false};
  entry.request=workspaceRpc('mm_sheet_status',{},{timeoutMs:22000}).then(data=>{
    entry.done=true;entry.at=Date.now();return data;
  },error=>{if(latestSheet===entry)latestSheet=null;throw error;});
  latestSheet=entry;return entry.request;
}
export function sheetRunLabel(day){
 const count=Array.isArray(day.issues)?day.issues.length:0;
 const editing=(day.issues||[]).filter(i=>String(i.reason||'').startsWith('조회 도중 원본 변경')).length;
 if(day.status==='verified'){
   const amount=value=>Number.isSafeInteger(value)&&value>=0?value.toLocaleString('ko-KR')+'건':'미집계';
   const changed=editing?' · 편집 중 변경 '+editing+'건은 다음 갱신에서 재확인':'';
   return '대조 완료 '+amount(day.reviewed)+' · 신규 '+amount(day.inserted)+' · 수정 '+amount(day.updated)+' · 확인 필요 '+amount(Array.isArray(day.issues)?count:null)+changed;
 }
 if(day.status!=='failed')return ({no_tab:'날짜 탭 없음',queued:'실행 대기',running:'확인 중'})[day.status]||'상태 확인';
 const detail=[day.stage,day.error_code].filter(Boolean).join(' ');
 if(/조회 도중 원본 탭 또는 열 변경|원본 편집 확인/.test(detail))return '구글시트 편집 중 변경이 확인됐습니다. 잠시 후 다시 갱신하세요.';
 if(/57014/.test(detail))return '서버 쿼리 시간 초과';
 if(/토큰.{0,10}만료/i.test(detail))return '시트 연결 토큰 만료';
 if(/timeout|timed out|시간 초과/i.test(detail))return '시간 초과';
 if(/401|403|42501|권한|permission/i.test(detail))return '접근 권한 확인';
 if(/429|quota|rate.limit|할당량/i.test(detail))return '호출 한도 초과';
 if(/연결 오류|network|연결 실패|502|503|504/i.test(detail))return '연결·응답 오류';
 return '대조 실패 · '+(day.stage||'상세 원인 미기록');
}
export function sheetDayText(d){
  return d.day+' 배차 · '+sheetRunLabel(d)+' · 마지막 성공 '+koreaTime(d.verified_at)+' · 최근 시도 '+koreaTime(d.started)+' · 마지막 실패 '+(d.last_failure?koreaTime(d.failed_at)+' '+d.last_failure:'기록 없음');
}
export function showStartupSheets(host){
  if(!['admin','dispatch'].includes(workspaceProfile()?.role))return;
  host.textContent='금일·익일 구글시트 갱신 이력 확인 중…';
  readSheetStatus().then(data=>{
    if(!host.isConnected)return;
    host.textContent=[data.enabled?'구글시트 자동 갱신 (한국시간)':'구글시트 자동 갱신 중지',...(data.days||[]).map(sheetDayText)].join('\n');
    if(!data.days?.length)host.textContent+=' · 금일·익일 확인 기록 없음';
  },()=>{if(host.isConnected)host.textContent='구글시트 갱신 이력 확인 불가 · 운영 원장 조회는 계속합니다.';});
}
