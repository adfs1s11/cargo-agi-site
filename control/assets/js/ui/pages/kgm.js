import {priority,completedStage,stages} from '../../core/kgm-wait.js';
import {warning,backlog,filters,wire} from '../kgm-wait.js';
import {chooseRoute,orderMatch,legLabel,pathText,isSplit} from '../kgm-routes.js';
import {tripSections,tripPage,cardsPerPage,transportNote} from '../kgm-trip-cards.js';
import {showRelease,stageCell} from '../kgm-release-panel.js';
import {canOpenPage} from '../../core/workspace-access.js';
import {workspaceProfile,syncKgmMap} from '../../core/supabase-session.js';
import {locateBar,mountLocate,matchKgmOrder} from '../kgm-locate.js';
import {bindKgmScroll} from '../kgm-views.js';
import {listOrder} from '../column-order.js';
import {KGM_PAGE_SIZE,kgmPager,sortButton,sortIndicator,orderBands,bandClass,bandLabel,releaseCell} from '../kgm-display.js';
import {ordered,destinationSequence} from '../../core/kgm-planner.js';
import {capacityBar,openCapacity} from '../kgm-capacity.js';
import {openSets,setSummary,withPlanning} from '../kgm-sets.js';
import {openKgmGrid,syncSummary} from '../kgm-grid.js';
import {matchMany} from '../../core/multi-search.js';
import {reviewShift,sheetState} from '../../core/kgm-shifts.js';
import {renderNotices,noticeTable,openNotice} from '../kgm-notifications.js';
import {operationLabel} from '../../core/operation-profile.js';
import {equipmentStructure} from '../../core/equipment-policy.js';
import {normalizePlate,norm} from '../../core/utils.js';
import {workspaceRpc,workspaceAction} from '../../core/supabase-session.js';
import {planKgmAssignments,executeKgmAssignments} from '../../core/kgm-auto-match.js';
import {seoulWorkday} from '../../core/data.js';
import {esc,addDays} from '../../core/utils.js';
import {readKgm,writeKgm,requireKgmServer} from '../../core/kgm-store.js';
import {KGM_STATUS as STATUS,KGM_AVAILABILITY as AVAIL,parseKgmRows,parseKgmPaste,resourceCandidates,csv,text,validDay} from '../../core/kgm-model.js';
const titles={kgm:'KGM 전용 배차판','kgm-notify':'고객 안내','kgm-import':'배차표 불러오기','kgm-resources':'KGM 가용 기사·차량'};
const badge=(key,labels=STATUS)=>`<span class="kgm-badge ${esc(key)}">${esc(labels[key]||key)}</span>`;
const button=(label,action,id='',primary=false)=>`<button class="btn ${primary?'btn-primary':'btn-ghost'} btn-sm" data-action="${action}" data-id="${esc(id)}">${label}</button>`;
const input=(name,label,value='',type='text',required=false)=>`<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${required?'required':''} ${type==='number'?'min="1" max="20" step="1"':''}></label>`;
const select=(name,label,value,options)=>`<label>${label}<select name="${name}">${Object.entries(options).map(([k,v])=>`<option value="${esc(k)}" ${String(k)===String(value)?'selected':''}>${esc(v)}</option>`).join('')}</select></label>`;
const table=(headers,rows)=>`<div class="kgm-table-wrap"><table class="kgm-table"><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.join(''):`<tr><td colspan="${headers.length}" class="kgm-empty">조회할 자료가 없습니다.</td></tr>`}</tbody></table></div>`;
const errorText=e=>e?.name==='AbortError'?'서버 응답 시간이 길어졌습니다. 입력은 유지되며 같은 내용으로 다시 저장할 수 있습니다.':e.message||String(e);
function exportCsv(name,rows){const url=URL.createObjectURL(new Blob([csv(rows)],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
export default async function renderKgm(view,{section='kgm',params=new URLSearchParams(),api={read:readKgm,write:writeKgm,planning:date=>workspaceRpc('tms_kgm_planning',{p_day:date}),capacity:date=>workspaceRpc('tms_kgm_capacity',{p_day:date})},preview=false,fleetRead=day=>workspaceRpc('tms_shared_fleet',{p_day:day})}={}){
 if(!document.querySelector('link[data-kgm-style]')){
  const appCss=document.querySelector('link[rel="stylesheet"][href*="assets/css/app.css"]');
  const version=appCss&&new URL(appCss.href).searchParams.get('v');
  const css=document.createElement('link');
  css.rel='stylesheet';css.href='./assets/css/kgm.css?v='+encodeURIComponent(version||'kgm-workday');
  css.dataset.kgmStyle='true';document.head.append(css);
 }
 view.classList.add('kgm-workspace');view.dataset.kgmHash=location.hash;
 const day=params.get('date')||seoulWorkday();
 const role=workspaceProfile()?.role;
 if(role==='kgm_closing'||(workspaceProfile()?.kgmSale&&['sales','purchases'].includes(params.get('mode'))))return mountKgmSale(view,null,params.get('mode')||'sales');
 const mode=section==='kgm-import'&&['base','work'].includes(params.get('release'))?params.get('release'):section==='kgm-notify'&&params.get('release')==='gate'?'gate':'';
 const releaseApi=p=>api.release?api.release({...p,day}):workspaceRpc('mm_kgm_release',{p:{...p,day}},{timeoutMs:21000});
 let summary={rows:[]},releaseError='',workById=new Map();
 const extraLinks=()=>!data?.canWrite?'':[['base','기본자료 업로드','kgm-import'],['work','작업 현황 업로드','kgm-import'],['gate','출문 문자','kgm-notify']].filter(([key,,page])=>canOpenPage(role,page)&&(key!=='gate'||role==='admin')).map(([key,label,page])=>'<a data-link class="kr-link '+(mode===key?'active':'')+'" href="'+dayLink(page)+'&amp;release='+key+'">'+label+'</a>').join('');
 let boardLocate;
 const locateRpc=preview?api.locate:(args=>workspaceRpc('mm_kgm_locate',args,{timeoutMs:12000}));
 const showLocate=()=>!!(data.canWrite&&locateRpc);
 const stagesOn=new Set(Object.keys(stages));let delays=false;
 let areaMode='near',cardLimit=6;
 let boardOrder='destination',boardDesc=false,grouped=true,firstVisible='';
 const work=(id,r)=>r&&isSplit(r)&&(r.routeKind==='recover'||Number(r.leg)<r.routeCount)?'중간·회수 구간':releaseError?'작업 단계 조회 실패':stageCell(workById.get(id))+(r?transportNote(r,workById.get(id)):'')+(r?warning(r,workById.get(id))+(r.source?.carriedFrom?'<small>이월 · 최초 '+esc(r.source.initialDay||r.source.carriedFrom)+'</small>':''):'');
 let data=null,query=params.get('waitVin')||'',filter='',page=0,selected=new Set(),busy=false,worker=null,workerCounter=0,pending=new Map(),file=null,sha='',sheets=[],sheet='',parsed=null,review=[],candidateList=[],importOffset=0,lastImportResult=null,commonRoster=null,commonRosterError='',phase=day===seoulWorkday()?'daytime':'evening',reviewFilter='all';
 const connected=()=>view.isConnected;
 const dayType=(d,today=seoulWorkday())=>d===today?'당일 배차':d===addDays(today,1)?'익일 배차':'지정일 배차';
 const dayCaption=()=>dayType(day)+' · '+day;
 const dayLink=(name,date=day)=>'#/'+name+'?date='+encodeURIComponent(date);
 const dayKey=day.slice(5).replace('-','');
 function matchesTab(tab){
  const t=text(tab).replace(/\s+/g,'').replace(/(?:[_-]?(?:배차_연동검토|연동검토|주간배차|저녁배차|야간배차|배차|주간|저녁|야간|마감))$/,'');
  const compact=t.match(/^(?:(20\d{2}))?(\d{2})(\d{2})$/);
  const parts=compact||t.match(/^(?:(20\d{2})[-.년])?(\d{1,2})[-.월](\d{1,2})일?$/);
  return !!parts&&(!parts[1]||parts[1]===day.slice(0,4))&&parts[2].padStart(2,'0')+parts[3].padStart(2,'0')===dayKey;
 }
 function ensureTab(){
  if(!sheet||!matchesTab(sheet))throw Error('선택한 '+(sheet||'엑셀')+' 탭과 배차 기준일 '+day+'이 다릅니다. '+dayKey+' 탭을 선택하거나 기준일을 변경하세요.');
 }
 function tabNotice(){
  if(!sheets.length)return '';
  if(!sheet)return sheets.some(matchesTab)?'일치하는 날짜 탭이 여러 개입니다. 가져올 탭을 하나 선택하세요.':day+'에 해당하는 탭이 없습니다. '+dayKey+' 탭이 있는 파일을 선택하세요.';
  return matchesTab(sheet)?'':'선택한 '+sheet+' 탭과 배차 기준일 '+day+'이 다릅니다. 같은 날짜만 반영할 수 있습니다.';
 }
 function tabState(){
  const box=view.querySelector('[data-tab-status]');
  if(!box)return;
  const notice=tabNotice();
  box.textContent=notice;box.hidden=!notice;
  view.querySelector('#kgm-date-confirm').disabled=!!notice;
  view.querySelector('[data-action=parse]').disabled=!!notice;
 }
 function dayControls(){
  const today=seoulWorkday(),tomorrow=addDays(today,1);
  const quick=[today,tomorrow].map(d=>'<button type="button" data-kgm-date="'+d+'" aria-pressed="'+(day===d)+'">'+dayType(d,today)+' <span>'+d.slice(5).replace('-','.')+'</span></button>').join('');
  return '<div class="kgm-datebox" role="group" aria-label="운송일 선택"><div class="kgm-date-quick">'+quick+'</div>'+
   '<label>배차 기준일<input type="date" id="kgm-day" value="'+esc(day)+'" min="2000-01-01" max="2099-12-31"></label></div>';
 }
 function changeDate(next){
  const picker=view.querySelector('#kgm-day');
  if(picker)picker.value=validDay(day)?day:'';
  if(!validDay(next))return message('배차 기준일을 확인하세요.',true);
  if(next===day)return;
  if(busy)return message('진행 중인 작업이 끝난 뒤 운송일을 바꿔 주세요.',true);
  location.hash=dayLink(section,next)+(mode?'&release='+mode:'');
 }
 const stopWorker=()=>{worker?.terminate();worker=null;for(const p of pending.values())p.reject(Error('엑셀 읽기가 취소됐습니다.'));pending.clear();};
 const observer=new MutationObserver(()=>{if(!connected()){stopWorker();observer.disconnect();}});observer.observe(view.parentNode,{childList:true});
 const message=(msg,error=false)=>{const el=view.querySelector('[data-message]');if(el){el.className=error?'kgm-error':'kgm-message';el.textContent=msg;}};
 function shell(body){view.innerHTML=`<div class="kgm-hero"><div><span class="kgm-tag">KGM 전용</span><h2>${titles[section]}</h2><p>${esc(dayCaption())} · 운송일 기준</p></div>${dayControls()}</div><nav class="kgm-tabs">${Object.entries(titles).filter(([key])=>!['kgm-import','kgm-notify'].includes(key)||data?.canWrite).map(([id,label])=>`<a data-link href="${dayLink(id)}" class="${!mode&&section===id?'active':''}">${label}</a>`).join('')}${extraLinks()}${workspaceProfile()?.kgmSale?'<a data-link class="kr-link" href="#/kgm?mode=sales">KGM 매출 마감</a><a data-link class="kr-link" href="#/kgm?mode=purchases">KGM 매입 마감</a>':''}</nav><p data-message role="status"></p>${body}`;
  view.querySelector('#kgm-day').onchange=e=>changeDate(e.target.value);
  view.querySelectorAll('[data-kgm-date]').forEach(b=>b.onclick=()=>changeDate(b.dataset.kgmDate));
  bind();
 }
 async function load(){try{if(!preview)requireKgmServer();if(!validDay(day))throw Error('배차 기준일을 확인하세요.');let fallback=false;
 if(['kgm','kgm-resources'].includes(section)&&api.planning){
  try{data=await (api.capacity||api.planning)(day);}catch{
   if(!connected())return;
   try{data=await api.planning(day);}catch{if(!connected())return;data=await api.read(day);fallback=true;}
  }
 }else data=await api.read(day);
 if(!connected())return;if(data?.day!==day)throw Error('선택한 운송일과 응답이 다릅니다. 다시 조회하세요.');data=withPlanning({...data,fallback,orders:data.orders.map(r=>({...r.details,...r}))});if(parsed){review=reviewShift(parsed.rows,data.orders);view.dataset.kgmDirty=String(sheetState(review,true,phase).unsaved);}if(section==='kgm-resources'){try{commonRoster=await fleetRead(day);commonRosterError='';}catch(error){commonRoster=null;commonRosterError=errorText(error);}}if(!connected())return;selected.clear();
 if(data.canWrite&&(!preview||api.release)&&(section==='kgm'||mode)){
   releaseError='';workById=new Map();
   try{summary=await releaseApi({op:'list'});workById=new Map(summary.rows.map(r=>[r.id,r]));}
   catch(e){releaseError=e.message||'작업 시각 조회 실패';if(mode)throw e;}
   if(!connected())return;
   if(mode)return showRelease({view,day,mode,shell,workerCall,stopWorker,call:releaseApi,load,summary:{...summary,orders:data.orders},canMap:preview?null:async()=>{const m=await syncKgmMap();if(!m?.ok)throw Error(m?.error||'주소표를 확인하세요.');return m}});
 }
 if(section==='kgm-resources')resources();else if(section==='kgm-import')importer();else if(section==='kgm-notify')notices();else board();if(releaseError)message('작업 단계 미확인 · '+releaseError,true);return true;}catch(e){if(!connected())return;shell(`<div class="kgm-panel"><h3>KGM 자료를 불러오지 못했습니다</h3><p class="kgm-subtle">${esc(errorText(e))}</p>${button('다시 조회','refresh')}</div>`);}}
 function bind(root=view){root.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>act(b.dataset.action,b.dataset.id));}
 function openGrid(ids=[...selected],position=null,result=''){
  if(!data.canWrite||!connected())return;
  openKgmGrid(view,data,day,p=>api.grid?api.grid(p):workspaceRpc('tms_kgm_grid',p),load,{
   locate:locateRpc,work,result,
   state:(action,rows)=>act(action,'',rows),
   route:(kind,picked,pos)=>chooseRoute(view,kind,day,data.orders,picked,
    p=>api.route?api.route(p):workspaceRpc('mm_kgm_route',{p},{timeoutMs:18000}),async (msg,result,request)=>{
     const orders=result.orders||[];
     const dates=orders.map(o=>(o.orderNo?o.orderNo+' ':'')+o.day).join(' / ');
     query='';filter='';page=0;delays=false;
     selected.clear();Object.keys(stages).forEach(k=>stagesOn.add(k));
     const text=msg+' · 추가 '+result.added+'건 · '+dates;
     if(!await load()){message(text+' · 배차표를 다시 조회하세요.');return}
     message(text);
     const onDay=orders.filter(o=>o.day===day).map(o=>o.id);
     const row=data.orders.find(o=>o.id===onDay[0]);
     const next={...pos,query:row?.chassis||request.chassis||'',stage:'',zone:'',left:0,top:0,selection:[]};
     openGrid([],next,text);
    }),

   selection:ids,position,startId:page||query||filter?firstVisible:null,order:boardOrder,descending:boardDesc,
   capacity:data.planning?.capacity?(keys,pos)=>capacityScreen(keys,false,()=>openGrid(pos.selection,pos)):null,
   group:(keys,pos)=>openPlanner(keys,()=>openGrid(keys,pos))
  });
  view.querySelector('dialog.kg-grid')?.addEventListener('close',()=>boardLocate?.load(),{once:true});
 }
 const capWrite=(action,input,key)=>api.capacityWrite?api.capacityWrite(action,input,key):workspaceRpc('tms_kgm_capacity_write',{p_day:day,p_action:action,p_input:input,p_request:key});
 function capacityScreen(ids=[],zones=false,back=null,turn=1){
  if(!connected()||!data.canWrite)return;
  if(!data.planning?.capacity)return message('권역과 가용 차량 조회가 지연되고 있습니다. 새로고침해 주세요.',true);
  if(!zones&&!ids.length&&!back&&section==='kgm'&&(query||filter||delays)){
   ids=data.orders.filter(matchesBoard).map(o=>o.id);
   if(!ids.length)return message('현재 검색 결과에 편성할 차량이 없습니다. 필터를 확인하세요.',true);
  }
  openCapacity(view,data,{work:workById,stages:stagesOn,ids,zones,back,turn,save:capWrite,saved:async(action,result,tr)=>{
   if(!await load())return;
   if(action==='zones'){
    if(section==='kgm-resources')return message('차량 권역·가용 설정 저장 완료');
    return capacityScreen(ids,false,back,tr);
   }
   if(!data.planning?.capacity)return message('세트 저장 완료 · 편성 세트를 다시 조회하세요.');
   await openPlanner([],null,result.batches);
  }});
 }
 async function openPlanner(ids=[],back=null,saved=[]){
  if(!data.planning&&api.planning){
   if(!await load())return;
  }
  if(!data.planning)return message('기사·차량 정보를 불러오지 못했습니다. 서버 새로고침으로 다시 시도하세요.',true);
  const keys=new Set(ids),rows=data.orders.filter(o=>keys.has(o.id));
  if(rows.length!==keys.size)return message('선택한 배차가 변경됐습니다. 다시 선택하세요.',true);
  const batches=saved.filter(id=>data.orders.some(o=>o.draft?.id===id));
  openSets(view,data,rows,{write:api.write,back,batches,capWrite,
   plan:(action,input,key)=>api.plan?api.plan(action,input,key):workspaceRpc('tms_kgm_plan_write',{p_day:day,p_action:action,p_input:input,p_request:key}),
   done:async msg=>{if(await load()){message(msg);if(batches.length&&data.orders.some(o=>batches.includes(o.draft?.id)))await openPlanner([],null,batches);}}
  });
 }
 function selection(){return data.orders.filter(r=>selected.has(r.id));}
 function boardRows(){
  const rows=data.orders.filter(matchesBoard);
  if(delays)return rows.sort((a,b)=>priority(b,workById.get(b.id))-priority(a,workById.get(a.id)));
  if(!boardOrder)return rows;
  const lookup=new Map(rows.map(r=>[r.id,r]));
  const read=id=>lookup.get(id);
  return ordered([...lookup.keys()],read,boardOrder,data.planning,boardDesc).map(read);
 }
 function orderTable(rows,write=true){
  const groups=orderBands(data);
  const head=(k,l)=>sortButton(k,l,boardOrder,boardDesc);
  return table([write?'<input type="checkbox" id="kgm-all" aria-label="현재 페이지 모두 선택">':'',head('status','배차 상태'),head('driver','기사 / TP · 차량'),head('model','차종 / 차대번호'),...(data.canWrite?['출고 작업 · 현재 단계']:[]),...(showLocate()?['<span class="kg-found-cell">인도완료 <span data-located-count></span></span>']:[]),head('dispatchMemo','특이사항'),head('destination','세부 도착지 / 권역'),head('releaseTime','출고일시 / 원본'),head('customer','매출처 / 고객'),head('note','비고'),'처리'],rows.map(r=>`<tr class="${bandClass(groups.get(r.id))}" data-id="${esc(r.id)}" data-status="${r.status}"><td>${write?`<input type="checkbox" data-select="${r.id}" aria-label="${esc(r.model+' '+r.chassis)} 선택" ${selected.has(r.id)?'checked':''}>`:''}</td><td>${bandLabel(groups.get(r.id))}${r.source?.carriedTo?'<b>이월 → '+esc(r.source.carriedTo)+'</b>':badge(r.status)}${r.source?.carriedFrom?'<small>'+esc(r.source.carriedFrom)+' 이월분</small>':''}${r.assignment?.sheetConfirmed?'<small>기사명 확인 · 회전 지정 필요</small>':''}${r.draft?'<small class="kg-draft-label">편성 대기</small>':''}${r.sourceDriver&&r.status==='pending'?'<small>엑셀 기사 배정 확인 필요</small>':''}</td><td>${r.assignment?`<b>${esc(r.assignment.driverName)}</b><small>TP ${esc(r.assignment.tp)} · ${r.turn?esc(r.turn)+'회전':'회전 미입력'}</small><small>${esc(r.assignment.vehicleNo||'전체 차량번호 미등록')}</small>`:`<span class="kgm-subtle">미지정</span>${r.sourceDriver?`<small>엑셀: ${esc(r.sourceDriver)} / ${esc(r.sourceTp)}</small>`:''}`}</td><td><b>${esc(r.model)}</b><small>${esc(r.chassis)} · ${r.orderNo?'오더 '+esc(r.orderNo):'구간 '+esc(r.leg||1)}</small><small>${esc(r.color)} ${esc(r.spec)}</small></td>${data.canWrite?'<td class="kr-work">'+work(r.id,r)+'</td>':''}${showLocate()?'<td class="kg-found-cell"></td>':''}<td class="kg-manual" title="${esc(r.dispatchMemo||'')}">${esc(r.dispatchMemo||'')}</td><td>${r.routeKind?'<b class="kroute-tag">'+esc(legLabel(r))+'</b> ':''}${esc(pathText(r))}<small>${destinationSequence(r)?'도착지 '+destinationSequence(r)+'번':'순번 미확인'} · ${esc(r.region)} ${esc(r.section)}</small></td><td ${releaseCell(r,day)}<small>${esc([r.source?.sourceSheet,r.sourceRow?r.sourceRow+'행':''].filter(Boolean).join(' · '))}</small></td><td>${esc(r.customer)}<small>${esc(r.customerName)}</small></td><td>${esc(r.note||"")}</td><td>${button('상세·수정','detail',r.id)}</td></tr>`));}
 function shiftBasis(){
  const last=data.imports?.find(i=>i.result?.phase);
  if(!last)return '';
  const kind=/\.xlsx?$/i.test(last.filename)?'엑셀':'직접 가져오기';
  const at=new Date(last.createdAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
  const result=last.result;
  const phaseName=result.phase==='closing'?'배차 마감':result.phase==='daytime'?'주간 실제 배차':'저녁 기본 배차';
  return '<div class="kgm-note" data-file-receipt><b>'+kind+' 저장 내역 · '+esc(day)+' · '+phaseName+'</b> · '+esc(last.filename)+' · '+esc(last.sheet)+' 탭'+
   '<br>'+esc(at)+' · '+esc(historyCounts(result))+' · 현재 원장 '+data.orders.length+'건</div>';
 }
 const pendingType=r=>r.status!=='pending'?'':text(r.closeState?r.sourceDriver:(r.source?.sourceDriver??r.sourceDriver))?'pendingNamed':'pendingBlank';
 function matchesBoard(r){
  return stagesOn.has(completedStage(workById.get(r.id)))&&(!delays||priority(r,workById.get(r.id)))&&(!filter||r.status===filter||pendingType(r)===filter)&&(!query||(orderMatch(r,query)??matchKgmOrder(r,[r.model,r.chassis,r.origin,legLabel(r),r.dispatchMemo,r.customer,r.customerName,r.destination,r.region,r.assignment?.driverName,r.sourceDriver,r.assignment?.tp,r.sourceTp,r.assignment?.vehicleNo],query)));
 }
 function pendingPanel(){
  const named=data.orders.filter(r=>pendingType(r)==='pendingNamed').length;
  const blank=data.orders.filter(r=>pendingType(r)==='pendingBlank').length;
  if(!named&&!blank)return '';
  return '<div class="kgm-actions" data-pending-breakdown><b>미배차 '+(named+blank)+'건</b>'+
   button('원본 기사명 있음 · 배정 확인 '+named+'건','pending-filter','pendingNamed',filter==='pendingNamed')+
   button('원본 기사명 없음 '+blank+'건','pending-filter','pendingBlank',filter==='pendingBlank')+
   button('전체 보기','pending-filter')+'</div>';
 }
 function board(){
 const today=day===seoulWorkday(),canWait=data.canWrite&&today&&(!preview||api.waiting);
 const late=data.orders.filter(r=>priority(r,workById.get(r.id)));
 const urgent=late.filter(r=>priority(r,workById.get(r.id))>=48);
 const waitPanel=data.canWrite?'<div class="kw-panel"><div class="kw-tools"><b>선택일 · 인도 후 미출발</b><span class="kw-age kw-age-2">긴급 '+urgent.length+'건</span><span class="kw-age kw-age-1">주의 '+(late.length-urgent.length)+'건</span><button class="btn btn-sm" data-kw-focus aria-pressed="'+delays+'">'+(delays?'전체 보기':'지연 차량만 보기')+'</button><span class="kw-hint">'+(releaseError?'인도 시각 조회 실패':'24시간 주의 · 48시간 긴급 · 인도 시각 미등록 제외')+'</span></div>'+(canWait?'<div data-waiting></div>':'')+'</div>':'';
 const active=data.orders.filter(r=>r.status!=='cancelled'&&!r.source?.carriedTo),counts=Object.fromEntries(Object.keys(STATUS).map(k=>[k,data.orders.filter(r=>r.status===k&&!r.source?.carriedTo).length]));let rows=boardRows(),unranked=rows.filter(r=>!destinationSequence(r)).length;
 let visible=[];
 function pageContent(target){
  const items=grouped?tripSections(data,rows,areaMode,cardLimit):rows;
  const size=grouped?cardsPerPage:KGM_PAGE_SIZE;
  if(target){
   const idx=items.findIndex(x=>grouped?x.rows.some(r=>r.id===target):x.id===target);
   if(idx>=0)page=Math.floor(idx/size);
  }
  page=Math.min(page,Math.max(0,Math.ceil(items.length/size)-1));
  const part=items.slice(page*size,(page+1)*size);
  visible=grouped?part.flatMap(g=>g.rows):part;
  firstVisible=visible[0]?.id;
  const groupedCount=grouped?items.filter(g=>g.kind!=='loose').length:0;
  const loose=grouped?items.filter(g=>g.kind==='loose').reduce((n,g)=>n+g.rows.length,0):0;
  const tools='<div class="kt-switch" role="group" aria-label="배차판 표시 방식">'+
   '<button type="button" class="btn btn-sm" data-kt-view="group" aria-pressed="'+grouped+'">편성 묶음</button>'+
   '<button type="button" class="btn btn-sm" data-kt-view="list" aria-pressed="'+(!grouped)+'">목록 보기</button>'+
   (grouped?'<label>미편성 묶기 <select class="input" data-area-mode>'+[['near','인접 지역'],['region','동일 지역 코드'],['order','배차표 순서']].map(([k,v])=>'<option value="'+k+'" '+(areaMode===k?'selected':'')+'>'+v+'</option>').join('')+'</select></label><label>카드당 <select class="input" data-area-limit>'+[3,4,5,6,7].map(n=>'<option '+(cardLimit===n?'selected':'')+' value="'+n+'">'+n+'대</option>').join('')+'</select></label><span>편성 '+groupedCount+'묶음 · 별도 표시 '+loose+'건 · 묶음 선택은 현재 보이는 차량만 포함합니다.</span>':'')+'</div>';
  return tools+'<div class="kg-pages" role="group" aria-label="주문 목록 페이지">'+kgmPager(items.length,page,size,grouped?'개 카드':'건')+'</div>'+
   (grouped?tripPage(part,{write:data.canWrite,selected,locate:showLocate(),work}):orderTable(visible,data.canWrite));
 }
 shell(`<div class="kv-main"><b>${esc(dayCaption())} · ${data.orders.length}건</b>
 ${data.canWrite?button('배차표 편집','open-grid','',true)+button('편성 세트','sets')+(data.planning?.capacity?button('CAPA 묶음 편성','capacity'):''):''}
 <details class="kv-more"><summary>추가 작업</summary><div>${data.canWrite?button('엑셀 기사 자동매칭','auto-match')+(data.planning?.capacity?button('차량 권역 · 가용 설정','zones'):''):''}${button('검색 결과 CSV','export')}</div></details>
 ${data.canWrite?'<small>수기 오더 · 역탁송 · 회수 · 특장작업은 배차표 편집에서 처리합니다.</small>':''}</div>
 ${data.fallback?'<p class="kgm-error">편성 조회 지연 · 서버 새로고침으로 다시 확인하세요.</p>':''}
 ${waitPanel}
 <details class="kv-fold"><summary>권역별 가용 차량 · 업로드 및 동기화 현황</summary>
 ${data.planning?setSummary(data):''}${capacityBar({...data,canWrite:false})}${shiftBasis()}${syncSummary(data.sheetSync,day,data.orders.length)}</details><div class="kgm-kpis kv-kpis">${[['pending','미배차'],['assigned','배차 확정'],['transit','운송 중'],['completed','배송 완료'],['hold','보류']].map(([k,l])=>`<div class="kgm-kpi ${k}">${l}<strong>${counts[k]}<small data-ui-layout="layout-font-size-13px-5e461f"> 건</small></strong></div>`).join('')}</div><div class="kgm-panel"><div class="kgm-actions"><b>운송 ${active.length}건 · 상품차량 ${new Set(active.map(r=>r.model+"|"+r.chassis)).size}대</b><span class="kgm-subtle">취소 ${counts.cancelled}건 · 이월 ${data.orders.filter(r=>r.source?.carriedTo).length}건 별도 · 가용 확인 ${data.resources.filter(r=>r.active&&r.availability==='available').length}대</span>${button('새로고침','refresh')}</div><div class="kgm-bars" aria-label="배송 진행 비율">${[['pending','#d08b19'],['assigned','#2874ba'],['transit','#7950c5'],['completed','#218664'],['hold','#c84b46']].map(([k,c])=>`<span title="${STATUS[k]} ${counts[k]}대" data-meter="${Math.max(0,Math.min(100,Math.round(active.length?counts[k]/active.length*100:0))) || 0}" data-phase="${k}"></span>`).join('')}</div>${data.canWrite?'<details class="kv-fold"><summary>작업 단계 선택 · 미배차 구분</summary>'+pendingPanel()+'<div data-kw-main>'+filters(data.orders,workById,stagesOn)+'</div></details>':''}${showLocate()?locateBar:''}<div class="kgm-actions"><label>목록 검색<input type="search" id="kgm-search" placeholder="오더번호·차대번호·도착지·기사" value="${esc(query)}"></label>${select('filter','진행 상태',filter,{'':'전체',...STATUS,pendingNamed:'미배차 · 원본 기사명 있음',pendingBlank:'미배차 · 원본 기사명 없음'})}<span class="kgm-subtle"><span data-kg-results aria-live="polite">${rows.length}건</span> · 선택 <b id="kgm-selected">${selected.size}</b>건</span></div><div class="kv-sort">${data.canWrite?button('선택 건 기사 매칭','assign'):''}
 <button type="button" class="btn btn-sm" data-kg-destination>도착지 순번</button>
 <button type="button" class="btn btn-sm" data-kg-code ${data.planning?.regions?'':'disabled'}>지역 코드순</button>
 <button type="button" class="btn btn-sm" data-kg-reset>기존 순서</button>
 <small data-kg-rank></small></div><div class="kg-orders">${pageContent()}</div><p class="kgm-subtle">각 행은 상품차량 1대의 운송 구간입니다. 회수·재배송은 구간을 나눠 보관합니다. ST는 엑셀 원문으로 보관하며 배송 완료로 자동 변환하지 않습니다.</p></div><details class="kgm-panel"><summary>최근 업로드 · 변경 이력</summary>${history()}</details>`);
 const input=view.querySelector('#kgm-search'),panel=input.closest('.kgm-panel'),statusField=panel.querySelector('[name=filter]');
 const container=panel.querySelector('.kg-orders');
 if(data.canWrite){
  wire(panel.querySelector('[data-kw-main]'),stagesOn,()=>{selected.clear();page=0;redraw()});
  if(canWait)backlog(view.querySelector('[data-waiting]'),()=>api.waiting?api.waiting():workspaceRpc('mm_kgm_waiting',{}, {timeoutMs:10000}),day,load);
  view.querySelector('[data-kw-focus]').onclick=e=>{
   delays=!delays;e.currentTarget.textContent=delays?'전체 보기':'지연 차량만 보기';e.currentTarget.setAttribute('aria-pressed',String(delays));
   input.value=query='';statusField.value=filter='';panel.querySelector('[data-kw-all]').click();
   if(delays)panel.scrollIntoView({block:'start'});
  };
 }
 boardLocate=null;
 function redraw(target){
  rows=boardRows();
  container.innerHTML=pageContent(target);
  panel.querySelector('[data-kg-results]').textContent=rows.length+'건'+(!rows.length?' · '+day+' 운송일과 진행 상태 확인':'');
  panel.querySelector('#kgm-selected').textContent=selected.size;
  const rank=panel.querySelector('[data-kg-rank]');
  if(rank){unranked=rows.filter(r=>!destinationSequence(r)).length;rank.textContent=(rows.length-unranked)+'건 · 미확인 '+unranked+'건은 맨 뒤';}
  bind(container);bindRows();boardLocate?.paint();
 }
 function applySearch(){
  if(query===input.value&&filter===statusField.value)return;
  query=input.value;filter=statusField.value;page=0;selected.clear();redraw();
 }
 input.oninput=e=>{if(!e.isComposing)applySearch();};
 input.oncompositionend=input.onchange=input.onsearch=statusField.onchange=applySearch;
 input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();applySearch();}};
 const scroller=()=>container.querySelector(grouped?'.kt-wrap':'.kgm-table-wrap');
 const sortView=key=>{
  const wrap=scroller();
  const x=wrap.scrollLeft;
  boardDesc=!!key&&boardOrder===key&&!boardDesc;boardOrder=key;page=0;redraw();
  scroller().scrollLeft=x;
 };
 view.querySelector('[data-kg-destination]').onclick=()=>sortView('destination');
 view.querySelector('[data-kg-code]').onclick=()=>sortView('code');
 view.querySelector('[data-kg-reset]').onclick=()=>sortView('');

 function bindRows(){
  sortIndicator(container,boardOrder,boardDesc);
  for(const b of container.querySelectorAll('[data-trip-match]'))b.onclick=()=>{
   if(busy||boardLocate?.busy())return;
   const ids=[...b.closest('article').querySelectorAll('[data-select]')].map(c=>c.dataset.select);
   if(ids.length)openPlanner(ids);
  };
  container.querySelectorAll('[data-area-mode],[data-area-limit]').forEach(el=>el.onchange=()=>{
    if(el.hasAttribute('data-area-mode'))areaMode=el.value;else cardLimit=Number(el.value);
    selected.clear();page=0;redraw();
   });
   container.querySelectorAll('[data-kt-view]').forEach(b=>b.onclick=()=>{
   if(busy||grouped===(b.dataset.ktView==='group'))return;
   grouped=!grouped;page=0;redraw();
  });
  if(!grouped)bindKgmScroll(scroller(),container.querySelector('.kg-pages'));
  container.querySelectorAll('[data-kg-sort]').forEach(b=>b.onclick=()=>sortView(b.dataset.kgSort));
  container.querySelectorAll('[data-select]').forEach(c=>c.onchange=()=>{c.checked?selected.add(c.dataset.select):selected.delete(c.dataset.select);view.querySelector('#kgm-selected').textContent=selected.size;});const all=view.querySelector('#kgm-all');if(all)all.onchange=()=>{visible.forEach(r=>all.checked?selected.add(r.id):selected.delete(r.id));view.querySelectorAll('[data-select]').forEach(c=>c.checked=all.checked);view.querySelector('#kgm-selected').textContent=selected.size;};
 if(all){
  const checks=[...container.querySelectorAll('[data-trip-check]')].map(box=>({box,members:[...box.closest('article').querySelectorAll('[data-select]')]}));
  for(const {box,members} of checks)box.onchange=()=>{
   for(const c of members){c.checked=box.checked;if(box.checked)selected.add(c.dataset.select);else selected.delete(c.dataset.select);}
   panel.querySelector('#kgm-selected').textContent=selected.size;
  };
  const updateAll=()=>{
   for(const {box,members} of checks){
    const count=members.filter(c=>selected.has(c.dataset.select)).length;
    box.checked=count===members.length;box.indeterminate=count>0&&count<members.length;
   }
   const n=visible.filter(r=>selected.has(r.id)).length;
   all.disabled=!visible.length;all.checked=n>0&&n===visible.length;all.indeterminate=n>0&&n<visible.length;
  };
  updateAll();container.onchange=updateAll;
 }
 view.querySelector('.kg-pages').onclick=e=>{
  const to=e.target.closest('[data-kg-page]');if(!to||busy)return;
  const x=scroller().scrollLeft;
  page=Number(to.dataset.kgPage);redraw();
  scroller().scrollLeft=x;
  const current=view.querySelector('.kg-pages [aria-current=page]');
  current.focus({preventScroll:true});current.scrollIntoView({block:'nearest'});
 };
 }

 bindRows();
 if(showLocate())boardLocate=mountLocate(panel,new Map(data.orders.map(r=>[r.id,r])),day,locateRpc,id=>{
  if(!matchesBoard(data.orders.find(r=>r.id===id))){
   input.value=query='';statusField.value=filter='';delays=false;panel.querySelector('[data-kw-all]')?.click();selected.clear();
  }
  redraw(id);
  const row=[...container.querySelectorAll('tbody tr')].find(tr=>tr.dataset.id===id);
  const wrap=scroller();
  if(row)wrap.scrollTop+=row.getBoundingClientRect().top-wrap.getBoundingClientRect().top-42;
 },()=>!busy);
 }
 function historyCounts(result){if(result.phase==='closing')return '마감 반영 '+result.changes+'건 · 확인 필요 '+result.heldCount+'건';
  const counts=[];
  for(const [key,label] of [['added','신규'],['updated','변경'],['same','동일']]){
   if(Number.isInteger(result?.[key]))counts.push(label+' '+result[key]+'건');
  }
  if(Array.isArray(result?.held))counts.push('기존 값 유지 '+result.held.length+'건');
  if(Array.isArray(result?.conflicts))counts.push('변경 확인 '+result.conflicts.length+'건');
  return counts.join(' · ')||'집계 미기록';
 }
 function history(){return `<ul class="kgm-subtle">${data.imports.map(r=>`<li>${esc(r.filename)} / ${esc(r.sheet)} · ${historyCounts(r.result)} · ${esc(new Date(r.createdAt).toLocaleString('ko-KR'))}</li>`).join('')||'<li>업로드 기록 없음</li>'}</ul><ul class="kgm-subtle">${data.events.map(r=>`<li>${esc(({import:'업로드',resource:'KGM 차량 수정',availability:'가용 변경',assign:'배차',status:'상태 변경',edit:'배차 내용 수정'})[r.action]||r.action)} · ${esc(r.actor)} · ${esc(new Date(r.created_at).toLocaleString('ko-KR'))}</li>`).join('')}</ul>`;}
 function commonRosterPanel(){
 const registered=new Set(data.resources.map(r=>normalizePlate(r.vehicleNo)).filter(Boolean));
 const drivers=new Map((commonRoster?.drivers||[]).map(d=>[d.id,d]));
 const rows=(commonRoster?.equipment||[]).filter(e=>{
   if(!normalizePlate(e.plateNo)||registered.has(normalizePlate(e.plateNo))||e.retiredKind||['idle','inactive'].includes(e.status))return false;
   const profile=e.operationProfile||{};
   const dedicated=['commercial','forwarding'].includes(profile.primary)||(!profile.primary&&/IT운송|상용트럭|컨테이너|포워딩/.test(e.sourceRoster?.department||''));
   return !dedicated||(profile.preferred||[]).some(d=>['import','kgm','gm'].includes(d));
 }).map(e=>({equipment:e,driver:drivers.get(e.driverId)}))
 .filter(r=>r.driver?.status!=='inactive')
 .filter(r=>!query||matchMany([r.driver?.name,r.driver?.phone,r.equipment.plateNo,operationLabel(r.equipment)].map(v=>text(v).toLowerCase()).join(' '), query.toLowerCase()))
 .sort((a,b)=>Number(b.equipment.operationProfile?.primary==='kgm')-Number(a.equipment.operationProfile?.primary==='kgm')||a.equipment.plateNo.localeCompare(b.equipment.plateNo,'ko'));
 return '<section class="kgm-panel"><h3>완성차 공통 명부 · KGM 추가 설정 대상 '+rows.length+'대</h3><p class="kgm-note">수입차·KGM·GM이 함께 쓰는 명부에서 KGM 설정이 필요한 차량을 표시합니다. KGM 주력 차량이 먼저 보입니다. 적재 한도·TP·당일 가용 상태는 추후 설정할 수 있으며 미입력 상태로 배차를 확정하지 않습니다.</p>'+(commonRosterError?'<p class="kgm-error">공통 명부 조회 실패: '+esc(commonRosterError)+'</p>':'')+table(['기사 / 연락처','전체 차량번호','장비 구분 / 주력 업무','설정'],rows.map((r,i)=>'<tr><td><b>'+esc(r.driver?.name||r.equipment.driverName||'연결 확인 필요')+'</b><small>'+esc(r.driver?.phone||r.equipment.sourceRoster?.phone||'')+'</small></td><td>'+esc(r.equipment.plateNo)+'</td><td>'+esc(equipmentStructure(r.equipment))+'<small>'+esc(operationLabel(r.equipment))+'</small></td><td>'+(!r.driver?'기사 연결 필요':data.canWrite?button('KGM 배차 설정','common-resource',r.equipment.id):'추가 설정 필요')+'</td></tr>'))+'</section>';
 }
 function commonResourceEditor(id){const e=commonRoster?.equipment.find(e=>e.id===id),d=commonRoster?.drivers.find(d=>d.id===e?.driverId);if(!e||!d)throw Error('공통 명부에서 기사·차량 연결을 확인하세요.');const tps=[...new Set(data.orders.filter(o=>norm(o.sourceDriver)===norm(d.name)||(d.aliases||[]).map(norm).includes(norm(o.sourceDriver))).map(o=>text(o.sourceTp)).filter(Boolean))];return resourceEditor({masterDriverId:d.id,driverName:d.name,phone:d.phone||'',vehicleNo:e.plateNo,capacity:Number(e.capacity)||0,tp:tps.length===1?tps[0]:''});}
 function resources(){
  shell(`<section class="kgm-panel"><h3>${day} 가용 기사·차량</h3>${data.canWrite&&data.planning?.capacity?button('차량 권역 · 가용 설정','zones','',true):''}<p class="kgm-note">등록한 활성 차량은 별도 지정이 없으면 가용입니다. 휴무·정비·미확인은 해당 날짜의 ‘가용 변경’에서 지정하세요. 이미 운행 중이거나 배차가 겹치는 차량은 편성 시 확인합니다.</p><div class="kgm-actions"><label>기사·차량 검색<input id="kgm-resource-query" value="${esc(query)}" placeholder="한글·영문 이름, TP, 차량번호"></label>${data.canWrite?button('KGM 기사·차량 등록','new-resource','',true):''}${data.canWrite&&missingLinks().length?button('공통 명부 연결 '+missingLinks().length+'건','repair-links'):''}${button('새로고침','refresh')}</div><div id="kgm-resource-list"></div></section><div id="kgm-common-list"></div>`);
  function filterResources(){
   const rows=data.resources.filter(r=>!query||matchMany([r.driverName,r.tp,r.vehicleNo,r.phone].map(v=>text(v).toLowerCase()).join(' '), query.toLowerCase())).sort((a,b)=>a.driverName.localeCompare(b.driverName,'ko'));
   const list=view.querySelector('#kgm-resource-list'),common=view.querySelector('#kgm-common-list');
   list.innerHTML=table(['기사 / 연락처','TP / 전체 차량번호','회전당 적재 한도','기본 권역 / 해당일','가용 상태','진행 중 운송','명단 상태','관리'],rows.map(r=>`<tr><td><b>${esc(r.driverName)}</b><small>${esc(r.phone)}</small></td><td>TP ${esc(r.tp)}<small>${esc(r.vehicleNo||'전체 차량번호 미등록')}</small></td><td>${r.capacity}대</td><td>${esc(r.baseZone||'미지정')}<small>${esc(r.dayZone||'기본 적용')}</small></td><td>${badge(r.availability,AVAIL)}<small>${esc(r.availabilityNote)}</small></td><td>${r.busy}대</td><td>${r.active?'사용':'중지'}</td><td>${data.canWrite?button('가용 변경','availability',r.id)+button('정보 수정','resource',r.id):'조회 전용'}</td></tr>`));
   common.innerHTML=commonRosterPanel();
   bind(list);bind(common);
  }
  view.querySelector('#kgm-resource-query').oninput=e=>{query=e.target.value;filterResources();};
  filterResources();
 }
 function notices(){
  const orders=renderNotices({data,day,shell,table,button});if(!data.canWrite)return;
  const setup=view.querySelector('[data-company-setup]');
  const notice=api.notice||(p=>workspaceAction('kgm.corporateNotice',p));
  Promise.all(['assigned','transit'].map(stage=>notice({mode:'setup',stage}))).then(([a,t])=>{
   if(setup.isConnected)setup.textContent=[a.sms?'회사 문자 · '+a.sender:'회사 문자 · 발신번호 등록 및 연동 대기',a.kakao?'배차 확정 알림톡 · 연결됨':'배차 확정 알림톡 · 채널/템플릿 등록 대기',t.kakao?'출발 알림톡 · 연결됨':'출발 알림톡 · 채널/템플릿 등록 대기'].join(' / ');
  }).catch(()=>{if(setup.isConnected)setup.textContent='회사 발신 설정을 조회하지 못했습니다. 메뉴를 다시 열어주세요.';});
  const list=view.querySelector('#kgm-notice-list');
  const draw=q=>{list.innerHTML=noticeTable(orders,q,table,button);bind(list);};
  view.querySelector('#kgm-notice-search').oninput=e=>draw(e.target.value);draw('');
 }
  async function pasteReview(raw){
  if(busy)return;
  busy=true;
  try{
   const matrix=parseKgmPaste(raw);
   const result=parseKgmRows(matrix,{sheet:'연동검토',day});
   const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw)))].map(b=>b.toString(16).padStart(2,'0')).join('');
   if(!connected())return;
   stopWorker();file={name:'구글시트 '+day+' 연동검토'};sheets=[];sheet=result.rows[0].sourceTab;sha=hash;
   parsed=result;lastImportResult=null;review=reviewShift(result.rows,data.orders);candidateList=resourceCandidates(review);
   importOffset=0;reviewFilter='all';view.dataset.kgmDirty=String(sheetState(review,true,phase).unsaved);
   importer();message('연동검토 '+result.rows.length+'행을 분석했습니다. 반영 전 운송일과 별도 확인 내역을 확인하세요.');
  }catch(e){message(errorText(e),true);}finally{busy=false;}
 }
  let closing=null;
 function closingSummary(r){
  const count=a=>r.rows.filter(a).length;
  return '반영 '+r.changes+'건 · 출발 '+count(x=>x.decision==='출발')+' · 미출발 '+count(x=>x.decision.startsWith('미출발'))+' · 출문 완료 '+count(x=>x.decision==='출문 완료')+' · 신규 '+count(x=>x.new)+' · 확인 필요 '+count(x=>x.why)+' · 기사 누락 '+count(x=>x.missing);
 }
 function closingView(){
  const target=view.querySelector('#kgm-import-result'),panel=view.querySelector('#kgm-save-panel');
  if(!target||!panel)return;
  const result=closing?.result;
  panel.innerHTML='<p><b>배차 마감 · '+esc(day)+'</b>　TP번호와 기사명 모두 입력 시 출발, 모두 공란이면 미출발입니다. 전산 출문 확인 건은 배송 완료로 처리합니다.</p>'+
   '<p>미편성·미출발 건은 기존 자정 이월 규칙을 따릅니다. 기사 배정 건은 배정을 유지합니다. 기사 앱 보고와 문자는 생성하지 않습니다.</p>'+
   (lastImportResult?.closing?'<p role="status">'+esc(closingSummary(lastImportResult))+' · 저장 완료</p>':'')+
   (result?'<div class="kgm-actions"><strong>'+esc(closingSummary(result))+'</strong>'+button('마감 확인 후 반영','apply-close','',true)+'</div>':'<p>날짜가 일치하는 엑셀 탭을 선택한 뒤 분석하세요.</p>')+
   '<a class="btn btn-sm" data-link href="#/kgm?date='+day+'">배차판 확인</a>';
  if(!result){target.replaceChildren();return}
  target.innerHTML='<label><input type="checkbox" data-hold-only> 확인 필요·기사 누락만 보기</label>'+table(['행','차종 · 차대번호','도착지','TP · 기사명','운송 이력','확인 사항'],result.rows.map((x,i)=>{
   const r=closing.req.rows[i];
   return '<tr data-held="'+Boolean(x.why||x.missing)+'"><td>'+esc(x.row)+'</td><td>'+esc(r.model+' · '+r.chassis)+'</td><td>'+esc(r.destination)+'</td><td>'+esc([r.sourceTp,r.sourceDriver].filter(Boolean).join(' · ')||'—')+'</td><td><b>'+esc(x.why?'보류':(x.new?'신규 · ':'')+x.decision)+'</b>'+(!x.changed&&!x.why?' · 유지':'')+'</td><td>'+esc(x.why||[x.missing?'기사 정보 누락':'',x.gate?.replace('T',' ')].filter(Boolean).join(' · '))+'</td></tr>';
  }));
  target.querySelector('[data-hold-only]').onchange=e=>target.querySelectorAll('[data-held=false]').forEach(row=>row.hidden=e.target.checked);
  const apply=panel.querySelector('[data-action=apply-close]');apply.disabled=!result.changes;bind(panel);
 }
 async function closePreview(matrix,activeSheet){
  const heads=matrix.slice(0,30).find(row=>row.some(c=>text(c)==='차대번호')&&row.some(c=>text(c)==='TP번호'));
  if(!heads||!heads.some(c=>['이름','기사명','기사 이름','운전자명','이름_원본'].includes(text(c))))throw Error('마감 파일에 TP번호와 기사명 열이 필요합니다.');
  const req={type:'closing',filename:file.name,sheet:activeSheet,sha,rows:parsed.rows.map(r=>({...r,skip:[...r.issues,...(r.warnings||[]).filter(x=>x.includes('기사명 확인'))].join(' · ')}))};
  const result=await releaseApi({...req,op:'preview'});
  if(!connected()||sheet!==activeSheet||phase!=='closing'||sha!==req.sha)return;
  closing={result,req};view.dataset.kgmDirty=String(result.changes>0);closingView();message('마감본과 운송 이력 대조 완료 · '+closingSummary(result));
 }
 function applyClose(){
  ensureTab();
  const x=closing;
  if(!x?.result.changes||phase!=='closing'||sheet!==x.req.sheet||sha!==x.req.sha)throw Error('마감 파일을 다시 분석하세요.');
  formDialog('배차 마감 · '+day,'<p class="wide">'+esc(closingSummary(x.result))+'</p><label class="wide"><span><input type="checkbox" required> '+esc(day)+' 운송 상태 변경과 신규 등록 대상을 확인했습니다.</span></label>',async()=>{
   if(x!==closing||phase!=='closing'||sheet!==x.req.sheet||sha!==x.req.sha||!connected())throw Error('다시 분석하세요.');
   const saved=await releaseApi({...x.req,op:'apply',token:x.result.token});
   lastImportResult={...saved,closing:true};closing=null;parsed=null;review=[];view.dataset.kgmDirty='false';
  });
 }


 function importer(){if(!data.canWrite){shell('<div class="kgm-panel">배차표 불러오기는 관리자·배차 담당자가 할 수 있습니다.</div>');return;}shell(`<section class="kgm-panel"><h3>${esc(dayCaption())} 엑셀 업로드</h3>${select('phase','배차표 종류',phase,{evening:'저녁 기본 배차',daytime:'주간 실제 배차',closing:'배차 마감 · 출발 대조'})}<div id="kgm-save-panel" data-ui-layout="layout-position-sticky-0f24c2"></div><div class="kgm-steps"><span><b>1</b> 붙여넣기·파일 선택</span><span><b>2</b> 기준일·행 확인</span><span><b>3</b> 운송 반영</span><span><b>4</b> 배차·마감 결과</span></div><p class="kgm-note"><b>${esc(day)} 운송분에만 저장합니다.</b> 저녁 기본 배차와 주간 실제 배차는 같은 운송일을 선택하세요. 날짜를 바꾸면 파일을 다시 선택해야 합니다.</p><details class="kgm-panel"><summary><strong>구글시트 연동검토 자료 붙여넣기</strong></summary><p>해당 탭에서 머리글을 포함해 A~AA열을 복사하세요. 기준일과 원본탭을 먼저 대조합니다.</p><label>배차표 붙여넣기<textarea class="input" id="kgm-paste" rows="4" autocomplete="off" spellcheck="false" placeholder="여기에 붙여넣고 미리보기를 누르세요."></textarea></label><button type="button" class="btn btn-primary" id="kgm-paste-preview">붙여넣은 자료 미리보기</button></details><label>${esc(day)} 운송분 엑셀 (최대 40MB)<input type="file" id="kgm-file" accept=".xlsx,.xls"></label><p class="kgm-subtle">${esc(file?.name||'파일을 선택하세요. 원본 파일은 변경되지 않습니다.')}</p>${sheets.length?`<div class="kgm-actions"><label>가져올 시트<select name="sheet"><option value="">날짜 탭 선택</option>${sheets.map(t=>`<option value="${esc(t)}" ${t===sheet?'selected':''}>${esc(t)}${matchesTab(t)?' · 선택일':''}</option>`).join('')}</select></label>${button('선택 시트 분석','parse','',true)}</div><p data-tab-status class="kgm-error" role="alert" hidden></p><label><span><input type="checkbox" id="kgm-date-confirm"> 선택 시트의 배차 기준일이 <b>${day}</b>임을 확인했습니다.</span></label><p class="kgm-subtle">출고일자는 배차 기준일과 별도로 보관됩니다. 연도가 없는 시트명만으로 날짜를 확정하지 않습니다.</p>`:''}<div id="kgm-import-result"></div></section>`);view.querySelector('[name=phase]').onchange=e=>{if(busy){e.target.value=phase;return}const reset=phase==='closing'||e.target.value==='closing';phase=e.target.value;if(reset){parsed=null;review=[];closing=null;lastImportResult=null;view.querySelector('#kgm-import-result').replaceChildren();}view.dataset.kgmDirty=String(sheetState(review,!!parsed,phase).unsaved);if(parsed)drawReview();else drawSavePanel();};const paste=view.querySelector('#kgm-paste');
 paste.oninput=()=>{closing=null;if(parsed&&!busy){parsed=null;review=[];candidateList=[];view.dataset.kgmDirty='false';view.querySelector('#kgm-import-result').replaceChildren();drawSavePanel();}};
 view.querySelector('#kgm-paste-preview').onclick=()=>phase==='closing'?message('마감은 날짜 탭이 있는 엑셀 파일로 분석하세요.',true):pasteReview(paste.value);
 view.querySelector('#kgm-file').onchange=e=>openFile(e.target.files[0]);view.querySelector('[name=sheet]')?.addEventListener('change',e=>{closing=null;sheet=e.target.value;view.querySelector('#kgm-date-confirm').checked=false;parsed=null;review=[];view.dataset.kgmDirty='false';view.querySelector('#kgm-import-result').innerHTML='';message('');lastImportResult=null;tabState();drawSavePanel();});tabState();drawSavePanel();if(parsed)drawReview();}
 async function workerCall(action,extra={}){if(!worker){worker=new Worker(new URL('../../core/kgm-worker.js',import.meta.url));worker.onmessage=({data:r})=>{const p=pending.get(r.id);if(!p)return;pending.delete(r.id);r.error?p.reject(Error(r.error)):p.resolve(r);};worker.onerror=()=>{for(const p of pending.values())p.reject(Error('엑셀 읽기 기능을 실행하지 못했습니다. 새로고침 후 다시 시도하세요.'));pending.clear();};}return new Promise((resolve,reject)=>{const id=++workerCounter;pending.set(id,{resolve,reject});worker.postMessage({id,action,...extra});});}
 async function openFile(f){if(!f||busy)return;closing=null;if(f.size>40*1024*1024){message('40MB 이하의 파일을 선택하세요.',true);return;}busy=true;message('파일의 시트 목록을 읽고 있습니다…');try{stopWorker();lastImportResult=null;file=null;sheets=[];sheet='';sha='';parsed=null;review=[];view.dataset.kgmDirty='false';drawSavePanel();view.querySelector('#kgm-import-result').replaceChildren();const bytes=await f.arrayBuffer();sha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');const result=await workerCall('open',{bytes});if(!connected())return;file=f;sheets=result.sheets;const dated=sheets.filter(matchesTab);sheet=dated.length===1?dated[0]:'';lastImportResult=null;if(/마감/.test(f.name))phase='closing';else if(/주간/.test(f.name))phase='daytime';else if(/야간|저녁/.test(f.name))phase='evening';view.dataset.kgmDirty='false';importer();if(!tabNotice())message('선택한 '+sheet+' 탭을 '+day+' 운송분으로 분석할 수 있습니다.');}catch(e){if(connected()){importer();message(errorText(e),true);}}finally{busy=false;}}
 async function analyze(){if(!view.querySelector('#kgm-date-confirm')?.checked)throw Error('배차 기준일 확인란을 선택하세요.');const activeSheet=sheet;
  ensureTab();
  busy=true;closing=null;parsed=null;review=[];lastImportResult=null;view.dataset.kgmDirty='false';
  view.querySelector('#kgm-import-result').replaceChildren();drawSavePanel();
  message('선택한 시트와 최신 배차 원장을 대조하고 있습니다…');
  try{
   const [result,current]=await Promise.all([workerCall('parse',{sheet}),api.read(day)]);
   if(!connected()||sheet!==activeSheet)return;
   if(!current?.canWrite||current.day!==day||!Array.isArray(current.orders))throw Error('최신 배차 자료와 작업 권한을 확인한 뒤 다시 분석하세요.');
   data={...current,orders:current.orders.map(r=>({...r.details,...r}))};
   parsed=parseKgmRows(result.matrix,{sheet:dayKey,day,hiddenRows:result.hiddenRows});
   for(const r of parsed.rows)r.sourceSheet=activeSheet;if(phase==='closing'){await closePreview(result.matrix,activeSheet);return;}
   review=reviewShift(parsed.rows,data.orders);candidateList=resourceCandidates(review);reviewFilter='all';importOffset=0;view.dataset.kgmDirty=String(sheetState(review,true,phase).unsaved);drawReview();message(`운송 구간 ${parsed.rows.length}행을 찾았습니다. 주소·구분·빈 행 ${parsed.ignored}행은 제외했습니다.`);}finally{busy=false;}}
 function excludedRows(){
  return review.filter(r=>r.review==='invalid'||(phase!=='daytime'&&r.review==='changed')).map(r=>({
   row:r.sourceRow,reason:r.review==='invalid'?r.issues.join(' · '):'저녁 기본 배차는 변경 제외 · 주간 실제 배차로 검토'
  }));
 }
 function exclusionNotice(){
  const rows=parsed?excludedRows():lastImportResult?.excluded;
  if(!rows?.length)return '';
  return '<details data-file-excluded><summary>저장 대상에서 제외 '+rows.length+'건 · 원본 행과 사유 보기</summary>'+
   rows.map(r=>'<p>'+esc(r.row)+'행 · '+esc(r.reason)+'</p>').join('')+'</details>';
 }
 function drawSavePanel(){if(phase==='closing')return closingView();const status=sheetState(review,!!parsed,phase),panel=view.querySelector('#kgm-save-panel');if(!panel)return;panel.innerHTML=(!parsed?shiftBasis():'')+'<div class="kgm-actions"><b>배차 기준일 '+esc(day)+' · 서버 저장 '+data.orders.length+'건</b>'+button('엑셀 기사 자동매칭','auto-match')+'<a class="btn btn-ghost btn-sm" data-link href="#/kgm?date='+day+'">저장된 배차 현황 보기</a></div><p role="status">'+esc(lastImportResult&&!parsed?'반영 결과를 확인하세요. 신규·변경 건과 기사 배정 건은 별개입니다.':status.label)+'</p><div class="kgm-actions">'+button('배차표 반영 및 기사 자동배차','commit-import','',true)+'</div>'+exclusionNotice()+(lastImportResult?'<p class="kgm-message">'+esc(importSummary(lastImportResult))+'</p>'+((lastImportResult.match?.blocked||[]).length?'<details><summary>기사 매칭 확인 필요</summary>'+lastImportResult.match.blocked.map(b=>'<p>'+esc(b.row)+'행 · '+esc(b.reason)+'</p>').join('')+'</details>':''):'');panel.querySelector('[data-action=commit-import]').disabled=!status.canSave;bind();}
 const columnOrder=listOrder();
  function drawReview(){if(phase==='closing')return closingView();const target=view.querySelector('#kgm-import-result'),counts={new:0,same:0,changed:0,invalid:0};review.forEach(r=>counts[r.review]++);const tests={all:()=>true,held:r=>r.review==='invalid',hidden:r=>r.hidden,status:r=>r.tpStatus,repeat:r=>r.legCount>1,warning:r=>r.warnings?.length,unassigned:r=>r.review!=='invalid'&&!r.sourceDriver};
 const filtered=review.filter(tests[reviewFilter]||tests.all),visible=columnOrder.rows(filtered,r=>[r.sourceRow,({new:'신규',same:'동일',changed:'변경 확인',invalid:'등록 제외'})[r.review],r.model+' '+r.chassis,r.customer,r.destination,r.sourceDriver,r.issues.join(' ')]).slice(importOffset,importOffset+100);
 const filters=parsed?.reviewTab?`<section class="kgm-panel"><h3>연동검토 · ${review.length}행</h3><div class="kgm-actions">${Object.entries({all:'전체',held:'반영 제외',hidden:'숨김',status:'TP 상태 확인',repeat:'차대번호 반복',warning:'참고 사항',unassigned:'원본 기사 미기재'}).map(([key,label])=>'<button type="button" class="btn btn-sm '+(key===reviewFilter?'btn-primary':'btn-ghost')+'" aria-pressed="'+(key===reviewFilter)+'" data-kgm-review="'+key+'">'+label+' '+review.filter(tests[key]).length+'</button>').join('')}</div><p>숨김행·미회수·미도착·차대번호 오류와 동일 구간 중복은 반영하지 않습니다. 도착지가 다른 구간은 구분합니다. U·V열 조회 결과는 참고용입니다.</p><p class="kgm-subtle">필터는 미리보기에만 적용됩니다. 항목별 건수는 중복될 수 있습니다. 저장 시 전체 반영 대상이 처리됩니다.</p></section>`:'';
 target.innerHTML=filters+`<div class="kgm-actions"><b>신규 ${counts.new}</b><span>동일 ${counts.same}</span><span>변경 확인 ${counts.changed}</span><span>오류·중복 ${counts.invalid}</span></div><p class="kgm-subtle">주간본의 변경 행은 기존 운송을 갱신합니다. 운송 시작·완료·수동 수정 충돌은 기존 값을 유지합니다. 오류 행은 원본을 확인하세요.</p>${table(['원본 행','검토 결과','차종 / 차대번호','매출처 / 고객','도착지','원본 기사 / TP','확인사항'],visible.map(r=>`<tr><td>${r.sourceRow}${r.sourceTab?'<small>원본 '+esc(r.sourceTab)+' · 검토 '+r.reviewRow+'행</small>':''}</td><td>${({new:'신규',same:'동일 (건너뜀)',changed:'변경 확인',invalid:'등록 제외'})[r.review]}</td><td>${esc(r.model)}<small>${esc(r.chassis)} · ${r.orderNo?'오더 '+esc(r.orderNo):'구간 '+esc(r.leg||1)}</small></td><td>${esc(r.customer)}<small>${esc(r.customerName)}</small></td><td>${esc(r.destination)}<small>${esc([r.releaseDate,r.releaseTime].filter(Boolean).join(' '))}</small></td><td>${esc(r.sourceDriver)}<small>TP ${esc(r.sourceTp)}</small></td><td>${esc(r.issues.join(' · ')||(r.review==='changed'?[r.previousDriver!==r.sourceDriver?'기사 '+(r.previousDriver||'미배차')+' → '+(r.sourceDriver||'미배차'):'',r.previousDestination!==r.destination?'도착지 '+r.previousDestination+' → '+r.destination:''].filter(Boolean).join(' · '):''))}<small>${esc((r.warnings||[]).join(' · '))}</small></td></tr>`))}<div class="kgm-actions">${button('미리보기 이전','import-prev')}<span>${Math.floor(importOffset/100)+1} / ${Math.max(1,Math.ceil(filtered.length/100))}</span>${button('미리보기 다음','import-next')}</div><details><summary>기사·TP번호 후보 ${candidateList.length}명</summary><p class="kgm-subtle">적재 한도와 전체 차량번호를 확인해 개별 등록하세요. 등록만으로 가용·배차 확정되지 않습니다.</p>${table(['기사','TP','연락처','명단 등록'],candidateList.map((r,i)=>`<tr><td>${esc(r.driverName)}</td><td>${esc(r.tp)}</td><td>${esc(r.phone)}</td><td>${r.conflict?'동일 TP의 기사·연락처 불일치':data.resources.some(p=>p.tp.replace(/\s/g,'')===r.tp.replace(/\s/g,''))?'등록됨':button('확인 후 등록','candidate',String(i))}</td></tr>`))}</details>`;bind();drawSavePanel();columnOrder.bind(target,()=>{importOffset=0;drawReview();});
  target.querySelector('[data-action=import-prev]').disabled=importOffset===0;target.querySelector('[data-action=import-next]').disabled=importOffset+100>=filtered.length;target.querySelectorAll('[data-kgm-review]').forEach(b=>b.onclick=()=>{reviewFilter=b.dataset.kgmReview;importOffset=0;drawReview();});}
 function formDialog(title,body,save,onMount){const dialog=document.createElement('dialog');dialog.className='kgm-dialog kgm-workspace';dialog.innerHTML=`<h2>${title}</h2><form><div class="kgm-grid">${body}</div><p data-error role="alert" class="kgm-error" hidden></p><div class="kgm-actions"><button type="button" class="btn btn-ghost" data-close>닫기</button><button type="submit" class="btn btn-primary">서버에 저장</button></div></form>`;view.append(dialog);let changed=false,saving=false,lastAttempt=null;const priorDirty=view.dataset.kgmDirty==='true';const close=()=>{if(saving)return;if(changed&&!confirm('입력한 내용을 저장하지 않고 닫을까요?'))return;view.dataset.kgmDirty=String(priorDirty);dialog.close();dialog.remove();};dialog.querySelector('[data-close]').onclick=close;dialog.oncancel=e=>{e.preventDefault();close();};dialog.querySelector('form').oninput=()=>{changed=true;view.dataset.kgmDirty='true';};dialog.querySelector('form').onsubmit=async e=>{e.preventDefault();if(saving)return;const values=Object.fromEntries(new FormData(e.target)),signature=JSON.stringify(values);if(lastAttempt?.signature!==signature)lastAttempt={signature,id:crypto.randomUUID()};saving=true;busy=true;dialog.querySelectorAll('button').forEach(b=>b.disabled=true);try{await save(values,lastAttempt.id);changed=false;view.dataset.kgmDirty=String(priorDirty&&!!parsed);dialog.close();dialog.remove();if(connected()){const refreshed=await load();message(refreshed?(lastImportResult?importSummary(lastImportResult):'서버 저장 후 다시 조회해 확인했습니다.'):'저장은 처리됐으나 재조회에 실패했습니다. 새로고침으로 결과를 확인하세요.',!refreshed);}}catch(err){const box=dialog.querySelector('[data-error]');box.hidden=false;box.textContent=errorText(err)+'\n입력은 유지했습니다. 통신 오류는 같은 내용으로 다시 저장하세요.';}finally{saving=false;busy=false;dialog.querySelectorAll('button').forEach(b=>b.disabled=false);}};dialog.showModal();onMount?.(dialog);}
 async function autoMatch(){
 busy=true;message('엑셀 기사명과 공통 기사·차량·가용 상태를 대조하고 있습니다…');
 try{
  const latest=await api.read(day),kgm={...latest,orders:latest.orders.map(r=>({...r.details,...r}))},fleet=await fleetRead(day),plan=planKgmAssignments(kgm,fleet);
  if(!connected())return;
  const dialog=document.createElement('dialog');dialog.className='kgm-dialog kgm-workspace';
  dialog.innerHTML='<h2>엑셀 기사 자동매칭 · '+esc(day)+'</h2><p>미배차 '+plan.pending+'건 중 자동배차 가능 <b>'+plan.plans.length+'건</b> · 확인 필요 '+plan.blocked.length+'건 · 기존 배정·운송·완료 '+plan.skipped+'건 유지</p><p class="kgm-note">이름·등록 별칭이 유일하게 일치하는 기사만 연결합니다. TP·연락처 불일치, 차량·가용·안전·적재 정보 부족, 다른 부서 배차는 보류합니다. 공통 차량에서 새로 연결하는 경우 아래 명단 등록과 당일 KGM 가용 확인을 함께 승인합니다. 운행시간·노선 적합성과 상용트럭 일정은 담당자가 확인해주세요.</p>'+table(['원본 기사 / TP','차종 / 차대번호','연결 기사 / 차량','회전 / 처리'],[...plan.plans.map(p=>'<tr><td>'+esc(p.sourceDriver)+'<small>TP '+esc(p.sourceTp)+'</small></td><td>'+esc(p.order.model)+' / '+esc(p.order.chassis)+'</td><td>'+esc(p.resource.driverName)+'<small>'+esc(p.resource.vehicleNo)+'</small></td><td>'+p.turn+'회전<small>'+esc(p.reason)+'</small></td></tr>'),...plan.blocked.map(p=>'<tr><td>'+esc(p.sourceDriver||'미입력')+'<small>TP '+esc(p.sourceTp)+'</small></td><td>'+esc(p.order.model)+' / '+esc(p.order.chassis)+'</td><td>'+esc(p.driver?.name||p.resource?.driverName||'미연결')+'</td><td><span class="kgm-badge hold">확인 필요</span><small>'+esc(p.reason)+'</small></td></tr>')])+'<p role="status" data-match-status></p><div class="kgm-actions"><button class="btn btn-ghost" data-match-close>닫기</button><button class="btn btn-primary" data-match-run '+(!plan.plans.length?'disabled':'')+'>확인한 '+plan.plans.length+'건 자동배차</button></div>';
  view.append(dialog);let running=false;dialog.querySelector('[data-match-close]').onclick=()=>{if(!running){dialog.close();dialog.remove();}};dialog.oncancel=e=>{if(running)e.preventDefault();};dialog.showModal();
  dialog.querySelector('[data-match-run]').onclick=async()=>{
   if(running)return;running=true;busy=true;dialog.querySelectorAll('button').forEach(b=>b.disabled=true);const status=dialog.querySelector('[data-match-status]');status.textContent='최신 배차·가용 상태를 다시 확인 중…';
   try{
    const fresh=await api.read(day),current=planKgmAssignments({...fresh,orders:fresh.orders.map(r=>({...r.details,...r}))},await fleetRead(day));
    const signature=p=>JSON.stringify(p.plans.map(x=>[x.order.id,x.order.revision,x.resource.id,x.resource.masterDriverId,x.resource.revision,x.resource.availabilityRevision,x.resource.vehicleNo,x.resource.capacity,x.resource.tp,x.turn]));
    if(signature(current)!==signature(plan))throw Error('조회 후 기사·차량·배차 상태가 변경되었습니다. 닫고 다시 자동매칭을 확인하세요.');
    const result=await executeKgmAssignments(current,{write:api.write,onProgress:(n,total)=>{status.textContent=n+' / '+total+'건 자동배차 완료';}});
    dialog.close();dialog.remove();await load();message('자동배차 '+result.assigned+'건 처리. '+(result.error||'확인 필요 건과 기존 배정은 유지했습니다.'),!!result.error);
   }catch(e){status.textContent=errorText(e);dialog.querySelector('[data-match-close]').disabled=false;}
   finally{running=false;busy=false;}
  };
  message('자동매칭 검토 결과를 확인하세요. 아직 배차를 변경하지 않았습니다.');
 }catch(e){message(errorText(e),true);}finally{busy=false;}
}

 function rosterPairs(){
  const drivers=new Map((commonRoster?.drivers||[]).map(d=>[d.id,d]));
  return (commonRoster?.equipment||[]).map(e=>({e,d:drivers.get(e.driverId)})).filter(({e,d})=>d&&d.status!=='inactive'&&normalizePlate(e.plateNo)&&!e.retiredKind&&e.status!=='idle');
 }
 function existingPair(r,pairs){
  if(!normalizePlate(r.vehicleNo))return null;
  const matches=pairs.filter(({e})=>normalizePlate(e.plateNo)===normalizePlate(r.vehicleNo));
  if(matches.length!==1)return null;
  const pair=matches[0];
  return norm(pair.d.name)===norm(r.driverName)&&(!r.masterDriverId||r.masterDriverId===pair.d.id||!commonRoster.drivers.some(d=>d.id===r.masterDriverId))?pair:null;
 }
 function missingLinks(){
  const pairs=rosterPairs();
  return data.resources.flatMap(r=>{const pair=existingPair(r,pairs);return pair&&r.masterDriverId!==pair.d.id?[{r,pair}]:[];});
 }
 async function linkExisting(){
  const todo=missingLinks();if(!todo.length)return;
  busy=true;let saved=0;
  try{
   for(const {r,pair} of todo){
    await api.write('resource',{id:r.id,revision:r.revision,masterDriverId:pair.d.id,driverName:r.driverName,vehicleNo:r.vehicleNo,phone:r.phone,tp:r.tp,capacity:r.capacity,active:r.active},crypto.randomUUID());
    saved++;
   }
   await load();message('공통 기사·차량 연결 '+saved+'건을 저장했습니다.');
  }catch(e){await load();message(saved+'건 저장 후 중단했습니다. '+errorText(e),true);}
  finally{busy=false;}
 }
 async function resourceEditor(r={}){
  if(!data.canWrite)return;
  if(!commonRoster)commonRoster=await fleetRead(day);
  const id=r.id||crypto.randomUUID(),pairs=rosterPairs(),initial=existingPair(r,pairs);
  formDialog(r.id?'KGM 기사·차량 수정':'KGM 기사·차량 등록',
   `<div class="wide"><label>공통 명부에서 기사·차량 찾기<input id="kgm-master-search" placeholder="기사명 또는 전체 차량번호"></label><label>기사·차량 선택<select required name="equipmentId" id="kgm-master"></select></label><p class="kgm-subtle">새 기사와 장비는 <a href="#/drivers">기사 관리</a>와 <a href="#/equipment">운송차량</a>에 먼저 등록하고 연결하세요.</p></div>`+
   input('tp','TP번호',r.tp,'text',true)+input('phone','연락처',r.phone)+input('capacity','회전당 적재 한도 (대)',r.capacity||'','number',true)+select('active','KGM 명단 상태',r.active===false?'false':'true',{'true':'사용','false':'중지'}),
   (v,req)=>{
    const pair=pairs.find(({e})=>e.id===v.equipmentId);if(!pair)throw Error('공통 명부의 기사·차량을 선택하세요.');
    return api.write('resource',{id,revision:r.revision||0,masterDriverId:pair.d.id,driverName:pair.d.name,vehicleNo:pair.e.plateNo,tp:v.tp,phone:v.phone,capacity:Number(v.capacity),active:v.active==='true'},req);
   },dialog=>{
    const picker=dialog.querySelector('#kgm-master'),search=dialog.querySelector('#kgm-master-search');
    const populate=(selected)=>{
     const found=pairs.filter(({e,d})=>matchMany([e.plateNo,d.name,...(d.aliases||[])].map(t=>norm(t)).join(' '), search.value));
     picker.innerHTML='<option value="">기사·차량 선택</option>'+found.map(({e,d})=>`<option value="${esc(e.id)}">${esc(d.name)} · ${esc(e.plateNo)}</option>`).join('');
     if(found.some(({e})=>e.id===selected))picker.value=selected;
    };
    search.value=initial?'':r.driverName||'';populate(initial?.e.id);
    search.oninput=()=>populate(picker.value);
    picker.onchange=()=>{const pair=pairs.find(({e})=>e.id===picker.value);if(pair)dialog.querySelector('[name=phone]').value=pair.d.phone||'';};
   });
 }
 function assign(){const rows=selection();if(!rows.length)throw Error('배차할 건을 선택하세요.');if(rows.some(r=>!['pending','assigned'].includes(r.status)))throw Error('미배차·배차 확정 건만 선택하세요.');const available=data.resources.filter(r=>r.active&&r.availability==='available');if(!available.length)throw Error('KGM 가용 기사·차량 메뉴에서 오늘의 가용 차량을 먼저 지정하세요.');formDialog(`선택 ${rows.length}대 배차`, `<label class="wide">가용 기사·차량 검색<input id="kgm-assign-search" placeholder="이름·TP·차량번호"></label><label class="wide">KGM 가용 차량<select name="resourceId" id="kgm-assign-resource" required></select></label>${input('turn','회전',1,'number',true)}<p class="kgm-note wide" id="kgm-capacity"></p>`,(v,req)=>api.write('assign',{...v,day,turn:Number(v.turn),orders:rows.map(r=>({id:r.id,revision:r.revision}))},req),dialog=>{const picker=dialog.querySelector('#kgm-assign-resource'),search=dialog.querySelector('#kgm-assign-search');const capacity=()=>{const r=available.find(r=>r.id===picker.value),turn=Number(dialog.querySelector('[name=turn]').value);const used=data.orders.filter(o=>o.resourceId===r?.id&&o.turn===turn&&['assigned','transit','completed'].includes(o.status)&&!selected.has(o.id)).length;dialog.querySelector('#kgm-capacity').textContent=r?`한도 ${r.capacity}대 · 해당 회전 기존 ${used}대 + 선택 ${rows.length}대 = ${used+rows.length}대`:'가용 차량을 선택하세요.';};const populate=()=>{const q=search.value.toLowerCase();picker.innerHTML='<option value="">선택하세요</option>'+available.filter(r=>matchMany([r.driverName,r.tp,r.vehicleNo].map(v=>text(v).toLowerCase()).join(' '), q)).sort((a,b)=>a.driverName.localeCompare(b.driverName,'ko')).map(r=>`<option value="${r.id}">${esc(r.driverName)} / TP ${esc(r.tp)} / ${esc(r.vehicleNo||'차량 미등록')} / 한도 ${r.capacity}대</option>`).join('');capacity();};search.oninput=populate;picker.onchange=capacity;dialog.querySelector('[name=turn]').oninput=capacity;populate();});}
 function detail(id){const r=data.orders.find(r=>r.id===id);if(!r)return;const body=`<p class="kgm-note wide">${r.routeKind?esc(legLabel(r)+' · '+pathText(r))+'<br>':''}${esc(r.model)} / ${esc(r.chassis)} · ${badge(r.status)}<br>원본 ST: ${esc(r.sourceStage||'미기재')} · 원본 기사: ${esc(r.sourceDriver||'미기재')} / TP ${esc(r.sourceTp)}<br>원본 ${esc(r.source.filename)} / ${esc(r.source.sourceSheet)} ${r.sourceRow}행</p>${input('customer','매출처',r.customer)}${input('region','권역',r.region)}<label class="wide">특이사항${data.canWrite?' (배차표 편집에서 입력)':''}<input readonly value="${esc(r.dispatchMemo||'')}"></label><label class="wide">도착지<textarea name="destination" rows="2" required>${esc(r.destination)}</textarea></label><label class="wide">메모<textarea name="note" rows="3">${esc(r.note)}</textarea></label>${input('reason','변경 사유','','text',true)}`;formDialog('KGM 배차 상세·수정',body,(v,req)=>api.write('edit',{...v,day,orders:[{id:r.id,revision:r.revision}]},req),dialog=>{if(isSplit(r))dialog.querySelectorAll('[name=region],[name=destination]').forEach(el=>el.readOnly=true);if(!data.canWrite){dialog.querySelectorAll('input,textarea,button[type=submit]').forEach(el=>el.disabled=true);dialog.querySelector('button[type=submit]').hidden=true;}});}
 function importSummary(r){if(r.closing)return closingSummary(r);
  return '신규 '+r.added+'건 · 변경 '+r.updated+'건 · 동일 '+r.same+'건 · 자동 배차 '+(r.match?.assigned||0)+'건'+
   (r.held?.length?' · 기존 값 유지 '+r.held.length+'건 (엑셀 '+r.held.join(', ')+'행)':'')+
   (r.match?.blocked?.length?' · 기사 확인 '+r.match.blocked.length+'건':'')+(r.match?.error?' · '+r.match.error:'')+
   (r.match?.changed?' · 다른 변경으로 재대조 필요 '+r.match.changed+'건':'');
 }
 async function act(action,id,edited=null){if(busy||boardLocate?.busy())return;try{if(action==='zones'||action==='capacity')return capacityScreen(action==='zones'?[]:[...selected],action==='zones');if(action==='sets')return openPlanner();if(action==='open-grid'&&data.canWrite){openGrid();return;}if(action==='pending-filter'){filter=id;query='';page=0;selected.clear();board();return;}if(action==='refresh'){await load();return;}if(action==='export'){const rows=boardRows();exportCsv('KGM_배차_'+day+'.csv',[['배차일','상태','매출처','고객','차종','차대번호','특이사항','운송구간','출발지','도착지','권역','기사','TP','전체 차량번호','회전','출고일','출고시간','비고'],...rows.map(r=>[day,STATUS[r.status],r.customer,r.customerName,r.model,r.chassis,r.dispatchMemo||'',legLabel(r),r.origin||'KGM 출고장',r.destination,r.region,r.assignment?.driverName,r.assignment?.tp,r.assignment?.vehicleNo,r.turn,r.releaseDate,r.releaseTime,r.note])]);return;}if(action==='detail'){detail(id);return;}if(!data.canWrite)throw Error('조회 전용 계정입니다.');if(action==='parse'){await analyze();return;}if(action==='repair-links'){await linkExisting();return;}if(action==='common-resource'){await commonResourceEditor(id);return;}if(action==='new-resource'||action==='resource'||action==='candidate'){await resourceEditor(action==='resource'?data.resources.find(r=>r.id===id):action==='candidate'?candidateList[Number(id)]:{});return;}if(action==='availability'){const r=data.resources.find(r=>r.id===id);formDialog(r.driverName+' / '+day+' 가용 상태',select('state','상태',r.availability,AVAIL)+input('note','사유·참고',r.availabilityNote),(v,req)=>api.write('availability',{...v,id,day,revision:r.availabilityRevision},req));return;}if(action==='notice'){const row=data.orders.find(r=>r.id===id);if(row&&['assigned','transit'].includes(row.status))await openNotice({view,row,day,api,formDialog});return;}if(action==='auto-match'){await autoMatch();return;}if(action==='assign'){if(!selected.size)throw Error('왼쪽에서 편성할 운송 건을 선택하세요.');if(data.planning||api.planning)return openPlanner([...selected]);assign();return;}if(['transit','completed','pending','hold','cancelled'].includes(action)){const rows=edited||selection();if(!rows.length)throw Error('상태를 변경할 건을 선택하세요.');formDialog(`${rows.length}대를 ${STATUS[action]}로 변경`,`<p class="kgm-note wide">${['pending','hold','cancelled'].includes(action)?'현재 기사·차량 배정을 해제하고 변경 이력을 보존합니다.':'선택한 운송 건의 진행 상태를 변경합니다.'}</p>`+input('reason','처리 사유','','text',['pending','hold','cancelled'].includes(action)),(v,req)=>api.write('status',{...v,day,status:action,orders:rows.map(r=>({id:r.id,revision:r.revision}))},req));return;}if(action==='import-prev'||action==='import-next'){importOffset+=action==='import-next'?100:-100;drawReview();return;}if(action==='apply-close')return applyClose();if(action==='commit-import'){if(phase==='closing')throw Error('마감 대조 후 저장하세요.');
 const status=sheetState(review,!!parsed,phase);if(!status.canSave)throw Error('반영할 배차표를 분석하세요.');
 const rows=status.accepted;
 ensureTab();
 if(data.day!==day||rows.some(r=>r.day!==day))throw Error('선택일과 다른 운송이 있습니다. 운송일을 확인하고 다시 분석하세요.');
 formDialog('KGM 배차표 반영',`<p class="kgm-note wide">${esc(file.name)} · ${esc(sheet)}<br><strong>저장할 운송일 ${esc(dayCaption())}</strong> · 저장 전 제외 ${excludedRows().length}건 · ${phase==='daytime'?'주간 실제 배차':'저녁 기본 배차'}<br>${esc(status.label)} 등록 기사명이 한 명과 일치하면 배차 확정으로 기록합니다. 차대번호는 상품차량 번호이며, 운송장비와 회전은 확인된 정보만 표시합니다. 동명이인·연락처 또는 TP 불일치는 확인 대상으로 남습니다.</p><label class="wide"><span><input required type="checkbox"> ${esc(day)} 운송분에만 반영합니다.</span></label>`,async(v,req)=>{
 ensureTab();
 if(!connected()||data.day!==day||!parsed||rows.some(r=>r.day!==day))throw Error('배차 기준일을 다시 확인하세요.');
 const result=await api.write('sheet',{day,phase,filename:file.name,sheet,sha256:sha,rows},req);
 if(!result.match)throw Error('서버에서 기사 매칭 결과를 확인하지 못했습니다. 다시 조회하세요.');
 lastImportResult={...result,excluded:excludedRows()};view.dataset.kgmDirty='false';parsed=null;review=[];
 });return;}}catch(e){message(errorText(e),true);}}
 await load();
}
window.addEventListener('beforeunload',e=>{if(document.querySelector('#view')?.dataset.kgmDirty==='true'){e.preventDefault();e.returnValue='';}});
async function kgmExport(rows,start,end,label){
 if(!window.XLSX?.utils)await new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src=new URL('./vendor/xlsx.full.min.js',document.baseURI).href;
  script.onload=resolve;script.onerror=reject;document.head.append(script);
 });
 const x=window.XLSX,book=x.utils.book_new();
 const fields=['day','no','leg','customer','chassis','model','origin','dest','release','driver','tp','plate','unit','amount','note','id'];
 const table=[['운송일','오더번호','구간','거래처','차대번호','차종','출발지','도착지','출고일','기사','TP번호','운송차량',label+'단가',label+'금액','비고','원장ID'],...rows.map(r=>fields.map(k=>['unit','amount'].includes(k)?r[k]:String(r[k]??'')))];
 const sheet=x.utils.aoa_to_sheet(table);
 sheet['!cols']=[14,14,9,20,22,14,24,32,14,14,15,18,14,14,36,40].map(wch=>({wch}));
 sheet['!autofilter']={ref:sheet['!ref']};
 x.utils.book_append_sheet(book,sheet,'KGM '+label+' 마감');
 x.writeFile(book,'KGM_'+label+'_확정_'+start+'_'+end+'.xlsx');
}
export async function mountKgmSale(view,exit,mode='sales'){
 const purchase=mode==='purchases',label=purchase?'매입':'매출';
 if(!workspaceProfile()?.kgmSale){view.textContent='KGM 마감 권한을 확인하세요.';return}
 const end=seoulWorkday(),start=end.slice(0,8)+'01';
 view.innerHTML='<section class="card card-pad"><div class="row-between"><h2>KGM '+label+' 마감</h2>'+(exit?'<button type="button" class="btn" data-exit>로그아웃</button>':'<a class="btn" href="#/kgm">KGM 배차판</a>')+'</div>'+
 '<nav class="row kg-books" aria-label="KGM 마감">'+['sales','purchases'].map((k,i)=>'<a class="btn '+(k===mode?'btn-primary':'')+'" href="#/kgm?mode='+k+'" aria-current="'+(k===mode?'page':'false')+'">KGM '+(i?'매입':'매출')+' 마감</a>').join('')+'</nav>'+
 '<p>배송 완료 건 기준 · 원 단위, 부가세 별도. 단가와 금액을 각각 입력하세요. 0원도 저장됩니다.</p>'+
 '<div class="row"><label>운송일 <input type="date" data-from value="'+start+'"></label><label>~ <input aria-label="종료일" type="date" data-to value="'+end+'"></label><button class="btn" data-op="read">조회</button><input type="search" placeholder="차대번호 · 기사 · 차량 · 도착지" aria-label="결과 검색" data-find><select data-group="driver" aria-label="기사"></select><select data-group="plate" aria-label="운송차량"></select><label><input type="checkbox" data-gap> 기사·차량 누락만</label><select aria-label="상태" data-state><option value="">모든 상태</option><option>미입력</option><option>입력 중</option><option>입력 완료</option><option>마감</option><option>원장 변경</option></select></div>'+
 '<p data-total></p><div class="row"><button class="btn" data-op="save">수정분 저장</button><button class="btn btn-primary" data-op="close">선택 마감 확정</button><button class="btn" data-op="reopen">선택 마감 취소</button><button class="btn" data-op="export">조회된 확정분 엑셀</button></div>'+
 '<p class="small muted">NTMS 입력 준비용입니다. 원장 변경 건은 다시 확인할 때까지 엑셀에서 제외됩니다. 매출과 매입은 별도로 저장되며 NTMS에 자동 전송되지 않습니다.</p>'+
 '<p role="status"></p><div class="scroll-x kgm-sales-list"><table class="data"><thead><tr><th><input aria-label="조회 건 전체 선택" type="checkbox" data-all></th><th>상태</th><th>운송일 · 오더</th><th>차대번호 · 차종</th><th>거래처 · 운송 구간</th><th>기사 · 운송차량 / TP</th><th>'+label+'단가(원)</th><th>'+label+'금액(원)</th><th>비고</th></tr></thead><tbody></tbody></table></div></section>';
 const el=k=>view.querySelector(k),body=el('tbody'),msg=el('[role=status]'),all=el('[data-all]'),from=el('[data-from]'),to=el('[data-to]'),q=el('[data-find]'),filter=el('[data-state]');
 if(exit)el('[data-exit]').onclick=exit;
 let rows=[],shown=[],range=null,busy=false;
 const dirty=new Set(),sel=new Set(),money=n=>n.toLocaleString('ko-KR')+'원';
 const state=r=>r.changed?'원장 변경':r.closed?'마감':r.amount==null&&r.unit==null?'미입력':r.amount==null||r.unit==null?'입력 중':'입력 완료';
 const ready=r=>r.closed&&!r.changed;
 const groups=[...view.querySelectorAll('[data-group]')],gap=el('[data-gap]'),missing=r=>!r.driver||!r.plate;
 for(const a of view.querySelectorAll('a'))a.onclick=e=>{if(busy||(dirty.size&&!confirm('저장하지 않은 금액과 비고를 버리고 이동할까요?'))){e.preventDefault();e.stopPropagation()}};
 function populate(){
  for(const g of groups){
   const k=g.dataset.group,old=g.value;
   g.replaceChildren(new Option(k==='driver'?'전체 기사':'전체 운송차량',''));
   for(const v of [...new Set(rows.map(r=>r[k]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko',{numeric:true})))g.add(new Option(v,v));
   g.value=old;if(g.selectedIndex<0)g.selectedIndex=0;
  }
 }
 function total(){
  const done=shown.filter(ready);
  el('[data-total]').textContent=label+' 조회 '+shown.length+'건 / 전체 '+rows.length+'건 · 확정 '+done.length+'건 '+money(done.reduce((n,r)=>n+r.amount,0))+' · 선택 '+sel.size+'건 · 기사·차량 누락 '+shown.filter(missing).length+'건 · 미저장 '+dirty.size+'건';
  all.checked=!!shown.length&&sel.size===shown.length;all.indeterminate=sel.size>0&&!all.checked;
 }
 function paint(){
  sel.clear();body.replaceChildren();
  const terms=q.value.trim().toLowerCase().split(/[\s,]+/);
  shown=rows.filter(r=>(!gap.checked||missing(r))&&groups.every(g=>!g.value||g.value===r[g.dataset.group])&&(!filter.value||filter.value===state(r))&&terms.some(t=>[r.chassis,r.no,r.model,r.driver,r.customer,r.dest,r.tp,r.plate].join(' ').toLowerCase().includes(t)));
  for(const r of shown){
   const tr=body.insertRow(),cb=document.createElement('input');cb.type='checkbox';cb.setAttribute('aria-label',String(r.chassis||r.no));tr.insertCell().append(cb);
   cb.onchange=()=>{if(cb.checked)sel.add(r);else sel.delete(r);total()};
   const badge=tr.insertCell();badge.textContent=state(r)+(r.changed&&r.closed?' · 잠김':'');
   for(const values of [[r.day,r.no],[r.chassis,r.model],[r.customer,[r.origin,r.dest].filter(Boolean).join(' → ')],[r.driver||'기사 미등록',[r.plate||'차량 미등록',r.tp].filter(Boolean).join(' / ')]]){
    const cell=tr.insertCell();cell.append(values[0]||'—',document.createElement('br'),values[1]||'');
   }
   for(const k of ['unit','amount','note']){
    const input=document.createElement('input');input.value=r[k]??'';input.dataset.key=k;input.readOnly=r.closed;input.maxLength=k==='note'?120:10;
    input.setAttribute('aria-label',({unit:'단가',amount:'금액',note:'비고'})[k]+' '+r.chassis);
    if(k!=='note')input.inputMode='numeric';
    input.oninput=()=>{
     if(k!=='note'&&!/^\d{0,10}$/.test(input.value)){input.value=r[k]??'';msg.textContent='금액은 0 이상 정수로 입력하세요.';return}
     r[k]=k==='note'?input.value:input.value===''?null:Number(input.value);
     dirty.add(r);badge.textContent='미저장';total();
    };
    tr.insertCell().append(input);
   }
  }
  if(!shown.length){const cell=body.insertRow().insertCell();cell.colSpan=9;cell.textContent='조건에 맞는 배송 완료 건이 없습니다.'}
  total();
 }
 for(const g of [...groups,gap])g.onchange=paint;
 q.oninput=filter.onchange=paint;
 all.onchange=()=>{const checked=all.checked;body.querySelectorAll('input[type=checkbox]').forEach(c=>{c.checked=checked});sel.clear();if(checked)shown.forEach(r=>sel.add(r));total()};
 async function run(op){
  if(busy)return;
  const rangeKey=from.value+'~'+to.value,days=(Date.parse(to.value)-Date.parse(from.value))/86400000;
  if(!Number.isFinite(days)||days<0||days>30){msg.textContent='한 번에 1~31일을 조회하세요.';return}
  if(op!=='read'&&range!==rangeKey){msg.textContent='선택한 기간을 먼저 조회하세요.';return}
  const edits=op==='save'?[...dirty]:[...sel];
  if(op==='read'&&dirty.size&&!confirm('저장하지 않은 수정분을 버리고 다시 조회할까요?'))return;
  if(!['read','save'].includes(op)&&dirty.size){msg.textContent='수정분을 먼저 저장하세요.';return}
  if(!['read','export'].includes(op)){
   if(!edits.length||edits.length>500){msg.textContent='한 번에 1~500건을 처리하세요.';return}
   if(op==='close'&&edits.some(r=>r.changed||r.closed||r.amount==null||r.unit==null)){msg.textContent='원장 변경·기마감·금액 또는 단가 누락 건을 확인하세요. 원장 변경은 금액을 검토하고 다시 저장하세요.';return}
   if(op==='reopen'&&edits.some(r=>!r.closed)){msg.textContent='마감된 건만 선택하세요.';return}
   if(op!=='save'&&!confirm((purchase&&edits.some(missing)?'기사·차량 누락 '+edits.filter(missing).length+'건 포함\n':'')+edits.length+'건 · '+money(edits.reduce((n,r)=>n+r.amount,0))+' '+label+' 마감을 '+(op==='close'?'확정':'취소')+'할까요?'))return;
  }
  const report=shown.filter(ready);
  if(op==='export'&&!report.length){msg.textContent='엑셀로 받을 확정 건이 없습니다.';return}
  busy=true;msg.textContent='처리 중…';
  const controls=Array.from(view.querySelectorAll('button:not([data-exit]),input,select'));controls.forEach(c=>c.disabled=true);
  try{
   const result=await workspaceRpc(purchase?'mm_kgm_purchase':'mm_kgm_sale',{p:{...(purchase?{book:'purchase'}:{}),op:op==='export'?'read':op,from:from.value,to:to.value,rows:op==='read'||op==='export'?[]:edits.map(({id,revision,version,unit,amount,note})=>({id,revision,version,unit,amount,note}))}});
   if(!body.isConnected)return;
   if(!Array.isArray(result?.rows)||(purchase&&result.book!=='purchase'))throw Error();
   rows=result.rows;range=rangeKey;dirty.clear();populate();paint();
   if(op==='export'){
    const current=shown.filter(ready);
    const key=rs=>JSON.stringify(rs.map(r=>[r.id,r.revision,r.version]));
    if(key(report)!==key(current)){msg.textContent='마감 내역이 바뀌었습니다. 다시 확인한 후 다운로드하세요.';return}
    await kgmExport(current,from.value,to.value,label);msg.textContent=current.length+'건 엑셀 생성 완료';
   }else msg.textContent=op==='read'?'조회 완료':edits.length+'건 처리 완료';
  }catch{msg.textContent=op==='export'?'엑셀 생성 실패 · 새로 조회한 뒤 다시 시도하세요.':'처리 결과를 확인할 수 없습니다. 입력값과 권한을 확인하고 다시 조회하세요.'}
  finally{busy=false;controls.forEach(c=>c.disabled=false)}
 }
 view.querySelectorAll('[data-op]').forEach(b=>b.onclick=()=>run(b.dataset.op));
 await run('read');
}
