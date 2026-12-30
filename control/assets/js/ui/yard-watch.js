import {workspaceRpc,workspaceProfile,workspaceSession,supabaseMode} from '../core/supabase-session.js';
import {canEditBoard} from '../core/workspace-access.js';

const name={PH:'PH선광',PLS:'PLS',SONA:'SONA'};
const reason={LOGIN:'전용 창 로그인 확인',DENIED:'자동 로그인 중지 · 전용 창 확인',VPN:'VPN 확인',
 NETWORK:'연결 지연',STORE:'저장 확인',BROWSER:'전용 창 확인',SETTINGS:'검색 조건 확인',PORTAL:'조회 화면 확인',
 REVIEW:'원본 대조 필요',SYNC:'시트 갱신 확인',DELAY:'수신 지연'};
const at=t=>t?new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(t)):'미확인';
let timer,current,failures=0,lastPoll=0;
function context(){
 const role=workspaceProfile()?.role;
 return supabaseMode()&&['admin','dispatch'].includes(role)&&canEditBoard(role)&&
 !document.body.classList.contains('role-mode')&&workspaceSession()?.nonce;
}
function clear(){
 clearTimeout(timer);current=null;lastPoll=0;failures=0;
 document.getElementById('yard-watch')?.remove();
}
export function paintYards(host,rows){
 const active=rows.filter(r=>!r.recovered&&name[r.site]);
 const healthy=rows.filter(r=>r.recovered&&name[r.site]);
 const summary=active.map(r=>name[r.site]+' '+at(r.due)+' '+(reason[r.reason]||reason.DELAY));
 const restored=healthy.map(r=>name[r.site]+' '+at(r.received)+' 수신 복구');
 const title=[active.some(r=>r.escalated)?'배차 책임자 확인':'',...summary,...restored].filter(Boolean).join(' · ');
 const detail=active.map(r=>name[r.site]+'  원본 '+at(r.observed)+' · 관제 수신 '+at(r.received)+' · 시트 대조 '+at(r.sheet));
 const signature=JSON.stringify([title,detail]);
 if(host.dataset.signature===signature)return;
 host.dataset.signature=signature;
 host.hidden=!title;host.className=active.length?'yard-warning':'yard-restored';
 const opened=host.querySelector('details')?.open;
 host.replaceChildren();
 if(!active.length){host.textContent=title;return}
 const more=document.createElement('details'),head=document.createElement('summary');
 more.open=!!opened;head.textContent=title;more.append(head);
 for(const line of detail){const div=document.createElement('div');div.textContent=line;more.append(div)}
 host.append(more);
}
export function watchYards(){
 const session=context();
 if(!session){clear();return}
 if(current?.session!==session||!current.host.isConnected){
  clear();
  const host=document.createElement('div');host.id='yard-watch';host.hidden=true;host.setAttribute('aria-live','polite');
  const view=document.getElementById('view');if(!view)return;
  view.before(host);current={session,host,busy:false};
 }
 const run=current;
 async function poll(){
  if(run!==current)return;
  if(context()!==session){clear();return}
  clearTimeout(timer);
  if(document.hidden||run.busy)return;
  const now=Date.now(),m=new Date(now+32400000),minute=m.getUTCHours()*60+m.getUTCMinutes();
  if(minute<320||minute>=1050){paintYards(run.host,[]);timer=setTimeout(poll,30000);return}
  if(now>=lastPoll&&now-lastPoll<25000){timer=setTimeout(poll,25000-(now-lastPoll));return}
  run.busy=true;lastPoll=now;
  try{
   const rows=await workspaceRpc('mm_yard_watch',{},{timeoutMs:7000});
   if(current!==run||context()!==session)return;
   if(!Array.isArray(rows))throw Error();
   failures=0;paintYards(run.host,rows);
  }catch(e){
   if(current!==run||context()!==session)return;
   if(e?.status===401||e?.status===403||e?.code==='42501'){clear();return}
   if(++failures>=3){
    const host=run.host;
    host.hidden=false;host.className='yard-warning';delete host.dataset.signature;
    host.textContent='출고장 수신 상태를 확인할 수 없습니다. 미출고 조회에서 마지막 수신 시각을 확인하세요.';
   }
  }finally{
   run.busy=false;
   if(current===run){if(context()!==session)clear();else timer=setTimeout(poll,30000)}
  }
 }
 void poll();
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&current)watchYards()});
