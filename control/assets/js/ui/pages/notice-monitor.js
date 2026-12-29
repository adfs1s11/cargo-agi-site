import {workspaceAction,workspaceProfile,workspaceRpc} from '../../core/supabase-session.js';
import {esc,confirmBox,BRANDS} from '../../core/utils.js';
import {canonicalProductBrand} from '../../core/brand-policy.js';

const brands=new Map(BRANDS.map(name=>[canonicalProductBrand(name),name]));
const dateAt=delta=>new Date(Date.now()+(9+24*delta)*3600000).toISOString().slice(0,10);
const hhmm=slot=>String(slot).slice(0,2)+':'+String(slot).slice(2);
const when=t=>t?new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'—';
const slots=[1900,1930,2000];
const route=(day,source,brand)=>'#/customer-share?tab=showrooms&brand='+encodeURIComponent(brand)+'&day='+encodeURIComponent(day)+'&source='+encodeURIComponent(source);
const phase={ready:'마감 확인',empty:'대상 없음',held:'보류',queued:'실행 대기',running:'확인 중',more:'분할 처리 중',done:'처리 완료',error:'확인 필요'};
const alertLabel={accepted:'알림 접수',failed:'알림 실패',uncertain:'알림 결과 확인',sending:'알림 전송 중'};
const isFinalPart=run=>run?.slot===2100&&/^21시 부분 발송 · 발송사 접수 [1-9]/.test(run.info||'');
const runLabel=run=>isFinalPart(run)?'부분 발송':phase[run.state]||'확인 필요';
const stateOf=r=>{
 if(r.paused)return ['당일 중지','warn'];
 if(!r.total)return ['운송 없음','idle'];
 if(r.manualClear||r.changed)return [r.manualClear?'직접 해제':'변경 확인','warn'];
 if(r.brand==='ZEEKR'&&r.runs.some(isFinalPart)&&(r.missing||r.issues||r.pending||r.failed||r.uncertain))return ['부분 발송 · 확인 필요','warn'];
 if(r.missing||r.issues||r.review||!r.ready)return ['보완 필요','warn'];
 if(r.failed||r.uncertain)return ['결과 확인','warn'];
 if(!r.target)return ['발송 대상 없음','idle'];
 if(r.delivered===r.target)return ['전달 완료','ok'];
 if(!r.pending&&r.accepted)return ['전달 확인 중','wait'];
 const last=r.runs.filter(x=>x.slot>=slots[2]).at(-1);
 if(last&&['held','error','done'].includes(last.state)&&r.pending)return [last.slot<2100&&r.autoSeal&&last.state!=='done'?'재확인 대기':'미발송 확인','warn'];
 if(!r.enabled)return ['예약 꺼짐','idle'];
 if(r.sealed)return ['마감 완료','ok'];
 return r.autoSeal?['자동 마감 대기','wait']:['수동 마감 필요','warn'];
};
function step(r,i){
 const slot=slots[i],run=r.runs.find(j=>j.slot===slot),alert=r.alerts.find(j=>j.slot===slot);
 const status=alert?(alertLabel[alert.outcome]||'알림 확인'):run?(phase[run.state]||'상태 확인'):r.enabled?'실행 전':'예약 없음';
 return `<div><b>${hhmm(slot)} · ${['1차','2차','관리자'][i]}</b><span>${esc(r.staff[i]||'담당자 미지정')}</span>
 <strong>${status}</strong>${run?.info?`<small>${esc(run.info)}</small>`:''}</div>`;
}
function messageCard(r,i){
 const [state,tone]=stateOf(r);
 const retries=r.runs.filter(x=>x.slot>2000);
 const finalPass=r.brand==='ZEEKR'&&r.source==='dispatch'&&retries.find(isFinalPart);
 const info=[r.missing?'기사 미배정 '+r.missing+'대':'',r.recipientIssues?'담당자 누락 '+r.recipientIssues+'대':'',
  r.review?'배차·문안 확인 '+r.review+'대':'',!r.ready?'발신 설정 확인':'',r.manualClear?'수동으로 다시 마감해야 합니다.':'',
  r.changed?'이전 마감 후 변경됨 · 다시 마감하세요.':'',r.paused?'해당 배송일의 예약 실행을 중지했습니다.':'',
  r.failed?'발송 실패 '+r.failed+'대':'',r.uncertain?'접수 결과 확인 '+r.uncertain+'대':''].filter(Boolean);
 return `<article class="card card-pad nd-card">
 <header><div><h3>${esc(brands.get(r.brand)||r.brand)} <small>${r.source==='kgm'?'KGM 배차판':'수입차 배차판'}</small></h3>
 <span>${r.enabled?(r.autoSeal?'자동 마감·발송':'수동 마감 후 예약 발송'):'예약 꺼짐'}</span></div>
 <span class="nd-status nd-${tone}">${state}</span></header>
 <div class="nd-counts">${[['전체 운송',r.total],['기사 미배정',r.missing],['문자 대상',r.target],['미발송',r.pending],['접수 후 대기',r.accepted],['전달 완료',r.delivered]].map(([k,v])=>`<div>${k}<b>${v}대</b></div>`).join('')}</div>
 <p><b>${r.sealed?(r.automatic?'자동 마감':'수동 마감'):r.changed?'재마감 대기':'미마감'}</b> ${r.closedAt?esc(when(r.closedAt)):''}
 · 실제 문자 ${r.log.sent||0}건 접수 (자동 ${r.log.auto||0}건) · 전달 ${r.log.delivered||0}건 · 미발송분 예상 ${r.messages}건</p>
 ${info.length?`<p class="nd-warning">${esc(info.join(' · '))}</p>`:''}
 ${finalPass?`<p><strong>21시 배정분 안내</strong> · ${esc(finalPass.info.replace(/^21시 부분 발송 · /,''))} · 발송 당시 기준</p>`:r.brand==='ZEEKR'&&r.autoSeal&&r.enabled&&!r.paused&&r.source==='dispatch'&&!retries.some(x=>x.slot===2100)?'<p><strong>21시 최종 확인</strong> · 미배정이 남아도 기사와 요청서 수신처가 확인된 미발송 차량은 먼저 안내합니다. 미배정 차량은 마감하지 않습니다.</p>':''}
 <div class="nd-steps">${slots.map((_,n)=>step(r,n)).join('')}</div>
 ${retries.length?`<details class="nd-log"><summary>10분 간격 재확인 · ${retries.length}회 · 최근 ${hhmm(retries.at(-1).slot)} ${esc(runLabel(retries.at(-1)))}</summary>${retries.map(x=>`<p>${hhmm(x.slot)} · ${esc(runLabel(x))} · ${esc(x.info||'')}</p>`).join('')}</details>`:''}
 <footer><a class="btn btn-primary" href="${esc(route(r.day,r.source,r.brand))}">대상 확인</a>
 ${workspaceProfile()?.role==='admin'&&r.day===dateAt(1)&&r.enabled?`<button class="btn" data-pause="${i}">${r.paused?'중지 해제':'이 배송일만 자동 발송 중지'}</button>`:''}</footer>
 </article>`;
}
export default async function render(view){
 if(!['admin','dispatch','safety'].includes(workspaceProfile()?.role)){view.textContent='문자 현황 조회 권한을 확인하세요.';return;}
 const root=document.createElement('section');root.className='nd-board';view.replaceChildren(root);
 const options=[...brands].filter(([b])=>b!=='TESLA').map(([b,n])=>`<option value="${esc((b==='KGM'?'kgm':'dispatch')+'/'+b)}">${esc(n)}</option>`).join('');
 root.innerHTML=`<div class="card card-pad"><div class="nd-tools">
  <label>배송일<input class="input" type="date" data-day value="${dateAt(1)}"></label>
  <button class="btn" data-shift="0">오늘</button><button class="btn" data-shift="1">내일</button>
  <label>브랜드<select class="select" data-scope><option value="">예약·이력 있는 브랜드</option>${options}<option value="dispatch/KGM">KGM · 수입차 배차판</option></select></label>
  <button class="btn btn-primary" data-refresh>조회</button><span role="status" data-status></span></div>
  <p>배송 전날 한국시간 기준 · 19:00 1차 → 19:30 2차 → 20:00 마감 및 배정 안내 → 미완료 시 21:00까지 10분 간격 재확인</p>
  <small>기사와 수신처를 확인한 뒤 한 번도 발송하지 않은 대상만 처리합니다. 마감 후 변경·직접 해제는 담당자가 다시 확인합니다. 테슬라는 자체 안내 대상입니다.</small></div>
  <div class="card card-pad" data-delivery-quick></div>
  <div class="nd-summary"></div><div data-list></div>
  <small>차량 대수와 실제 발송 건수는 묶음 발송으로 다를 수 있습니다. 이 화면에서는 문자가 발송되지 않습니다. 화면을 열어 두면 1분마다 조회합니다.</small>`;
 const q=k=>root.querySelector('[data-'+k+']'),day=q('day'),scope=q('scope'),list=q('list'),status=q('status'),summary=root.querySelector('.nd-summary');
 const args=new URLSearchParams(location.hash.split('?')[1]);
 if(/^20\d\d-\d\d-\d\d$/.test(args.get('day')||''))day.value=args.get('day');
 const initial=(args.get('source')==='kgm'?'kgm':'dispatch')+'/'+args.get('brand');
 if([...scope.options].some(x=>x.value===initial))scope.value=initial;
 const api=(mode,r,extra={})=>workspaceAction('showroom.notice',{mode,source:r.source,brand:r.brand,day:r.day,stage:'assigned',...extra});
 let quickRun=0;
 async function recent(){
  const id=++quickRun,when=dateAt(0),pane=q('delivery-quick');
  try{
   const s=await workspaceRpc('mm_desk_activity',{p_day:when,p_section:'sms',p_offset:0},{timeoutMs:8000});
   if(id!==quickRun||!root.isConnected)return;
   const today=(s.deliveryRows||[]).filter(v=>v.stage==='assigned'&&v.brand==='ZEEKR'&&v.status==='delivered');
   const texts=today.reduce((t,v)=>t+Number(v.n),0),cars=today.reduce((t,v)=>t+Number(v.vehicles),0);
   const sent=s.rows.filter(v=>v.stage==='assigned'&&v.brand==='ZEEKR'&&v.status==='delivered').reduce((t,v)=>t+Number(v.n),0);
   pane.innerHTML='<strong>지커 · 오늘 배송분 '+when+'</strong>　배정 문자 전달 완료 '+texts+'건 · '+cars+'대　/　오늘 발송한 전달 완료 문자 '+sent+'건　<button class="btn btn-sm" data-today-report>오늘 배송분 보기</button>　<a class="btn btn-sm" href="#/customer-share?tab=zmail&day='+day.value+'">요청 메일 대조</a>';
   q('today-report').onclick=()=>{rolling=false;day.value=when;scope.value='dispatch/ZEEKR';load();};
  }catch{if(id===quickRun)pane.textContent='오늘 지커 문자 이력 조회 지연 · 다시 조회하세요.';}
 }
 let token=0,data=[],saving=false,timer,rolling=day.value===dateAt(1);
 async function load(){
  if(saving)return;
  clearTimeout(timer);recent();
  const run=++token,date=day.value;
  list.replaceChildren();summary.replaceChildren();data=[];
  if(!date||!day.validity.valid){status.textContent='배송일을 확인하세요.';return;}
  status.textContent='브랜드별 발송 현황 확인 중…';
  try{
   const [src,brand]=scope.value.split('/');
   const items=brand?[{brand,source:src}]:await api('monitorIndex',{day:date,source:'dispatch',brand:'ZEEKR'});
   if(token!==run||!root.isConnected)return;
   const rows=[];
   for(const item of items){
    if(item.brand==='TESLA')continue;
    const r={...item,day:date};
    try{rows.push(await api('monitor',r));}
    catch{rows.push({...r,failedRead:true});}
    if(token!==run||!root.isConnected)return;
   }
   data=rows;
   const valid=rows.filter(r=>!r.failedRead),failed=rows.length-valid.length;
   const sum=k=>valid.reduce((n,r)=>n+r[k],0);
   summary.innerHTML=valid.length?[[failed?'조회된 브랜드':'브랜드',valid.length+'개'],['기사 미배정',sum('missing')+'대'],['배정 안내 미발송',sum('pending')+'대'],['전달 완료',sum('delivered')+'대']].map(([k,v])=>`<div>${k}<b>${v}</b></div>`).join(''):'';
   list.innerHTML=rows.map((r,i)=>r.failedRead?`<div class="card card-pad nd-warning">${esc(brands.get(r.brand)||r.brand)} 조회 실패 · 다시 조회하세요.</div>`:messageCard(r,i)).join('')||'<div class="card card-pad">해당 배송일에 예약 또는 기록이 없습니다. 브랜드를 선택해 설정을 확인하세요.</div>';
   status.textContent=when(new Date())+' 조회'+(failed?' · 일부 조회 실패':'');
  }catch(e){if(run===token)status.textContent='현황 조회 실패 · '+e.message;}
  finally{if(run===token&&root.isConnected)timer=setTimeout(tick,60000);}
 }
 function tick(){
  if(!root.isConnected)return;
  if(document.hidden||saving){timer=setTimeout(tick,60000);return;}
  if(rolling)day.value=dateAt(1);
  load();
 }
 q('refresh').onclick=load;scope.onchange=load;
 day.onchange=()=>{rolling=false;load();};
 for(const b of root.querySelectorAll('[data-shift]'))b.onclick=()=>{rolling=b.dataset.shift==='1';day.value=dateAt(+b.dataset.shift);load();};
 list.onclick=async e=>{
  const b=e.target.closest('[data-pause]');if(!b||saving)return;
  const r=data[Number(b.dataset.pause)];if(!r||r.day!==dateAt(1))return;
  const action=r.paused?'중지 해제':'자동 발송 중지';
  saving=true;
  const controls=[...root.querySelectorAll('button,select,input')];controls.forEach(c=>c.disabled=true);
  try{
   const ok=await confirmBox(r.day+' '+(brands.get(r.brand)||r.brand)+' · '+(r.paused?'남은 예약 시각부터 실행됩니다. 지난 시각의 문자는 다시 보내지 않습니다.':'해당 배송일의 남은 예약 알림과 고객 발송을 중지합니다. 이미 접수한 문자는 취소되지 않습니다.'),{title:action,ok:action});
   if(!ok||!root.isConnected)return;
   await api(r.paused?'resumeDay':'holdDay',r,{version:r.version});
  }catch(e){status.textContent='설정 변경 실패 · '+e.message;return;}
  finally{saving=false;controls.forEach(c=>c.disabled=false);}
  await load();
 };
 await load();
}
