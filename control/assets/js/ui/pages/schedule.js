import {maskPhone} from '../../core/contact-privacy.js';
import {menuLabel} from '../menu-catalog.js';
import {dashboardDay,reloadSupabase,workspaceStoresReady} from '../../core/supabase-cloud.js';
import {showQueryProgress} from '../../core/query-progress.js';
import {listOrder} from '../column-order.js';
const scheduleKeys=r=>[r.driver.name,r.driver.vehicleNo||r.equipment?.plateNo,PRIORITY_REGIONS[r.region]||'기타',statusText(r),r.orders,r.capacity];
import {matchMany} from '../../core/multi-search.js';
import {supabaseMode,workspaceProfile,workspaceRpc} from '../../core/supabase-session.js';
import {PRIORITY_REGIONS,regionalSchedule} from '../../core/schedule-regions.js';
import {assignedDriver,carrierAssigned} from '../../core/dispatch-metrics.js';
import { fleetClass } from '../../core/fleet.js';
import { state, saveDriverSchedule, reloadAll } from '../../core/data.js';
import { validateSchedule, availabilityRows, scheduleLabel, SCHEDULE_MODES, WEEKDAYS, validDate, effectiveOrders, rotationLoad } from '../../core/schedule.js';
import { esc, nf, todayStr, addDays, openModal, toast } from '../../core/utils.js';
import { pageHead, field, kpi } from '../components.js';

const rowsOn = (date,dispatch) => availabilityRows(state.drivers,date,state.equipment,dispatch,state.assignments);
const pageSize=100;
function pagedTable(rows,edit,page){
 const pages=Math.max(1,Math.ceil(rows.length/pageSize)),current=Math.min(page,pages-1),start=current*pageSize;
 const nav='<nav class="row sc-pages" aria-label="기사 목록 페이지"><span>전체 '+nf(rows.length)+'행 · '+(rows.length?nf(start+1)+'–'+nf(Math.min(start+pageSize,rows.length)):'0')+'행</span>'+
 '<button class="btn btn-sm" data-sc-page="'+(current-1)+'" '+(current?'':'disabled')+'>이전</button><span>'+nf(current+1)+' / '+nf(pages)+'</span>'+
 '<button class="btn btn-sm" data-sc-page="'+(current+1)+'" '+(current+1<pages?'':'disabled')+'>다음</button></nav>';
 return nav+table(rows.slice(start,start+pageSize),edit);
}
function bindPages(host,go){
 host.querySelectorAll('[data-sc-page]').forEach(b=>b.onclick=()=>{
  go(Number(b.dataset.scPage));
  host.querySelector('.sc-pages button:not(:disabled)')?.focus({preventScroll:true});
 });
}
// Keep exactly one day per mounted screen. A later selection invalidates an earlier response.
function dayReader(host,prefix,render){
 const get=suffix=>host.querySelector('#'+prefix+'-'+suffix);
 let generation=0,model=null,dispatch=null,active,loadedDay;
 const draw=()=>{if(model)render(model)};
 async function load(refresh=false){
  active?.abort();
  const token=++generation,day=get('date').value,controller=new AbortController();
  active=controller;
  const current=()=>token===generation&&host.isConnected&&day===get('date').value;
  model=dispatch=null;
  for(const id of ['tabs','summary','list','totals','scope'])get(id)?.replaceChildren();
  const list=get('list');
  if(!validDate(day)){list.textContent='올바른 조회일을 입력하세요.';return;}
  list.innerHTML='<div class="card card-pad"><p role="status"></p><div class="query-skeleton" aria-hidden="true"></div></div>';
  const tracker=showQueryProgress(list.querySelector('p'),day+' 배차 확인 중…',{cancel(){
   if(!current())return;
   generation++;controller.abort();list.textContent='조회를 취소했습니다. 새로고침으로 다시 조회하세요.';
  }});
  try{
   if(refresh)await (supabaseMode()?reloadSupabase():reloadAll());
   if(!current())return;
   const rows=supabaseMode()&&!workspaceStoresReady(['dispatch'])
     ?await dashboardDay(day,n=>tracker.stage(day+' 배차 '+nf(n)+'건 수신'),controller.signal):state.dispatch;
   if(!current())return;
   dispatch=rows;loadedDay=day;
   rebuild();
  }catch(error){
   if(!current())return;
   list.textContent=error.message+' · 새로고침해 주세요.';
  }finally{tracker.stop();}
 }
 function rebuild(){
  if(!dispatch||!host.isConnected||loadedDay!==get('date').value)return;
  const day=get('date').value;
  model=regionalSchedule(rowsOn(day,dispatch),effectiveOrders(day,dispatch,state.assignments),state.equipment);
  draw();
  return model;
 }
 function stop(){generation++;active?.abort();model=dispatch=null;}
 host.cancelSchedule=stop;
 return {load,draw,rebuild};
}
const statusText = r => r.conflict ? '배차 재확인' : r.review && r.available ? '상차·회전 확인 필요' : r.canAssign ? '추가 배차 가능' : r.available ? '일일 한도 도달' : '운행 불가';
const statusBadge = r => `<span class="badge ${r.conflict ? 'red' : r.free ? 'green' : r.available ? 'blue' : 'gray'}">${statusText(r)}</span>`;
const table = (rows, edit = false) => `<div class="card scroll-x"><table class="data schedule-table"><thead><tr><th>기사 / 연락처</th><th>차량 / 유형</th><th>우선 배정 권역 / 스케줄</th><th>상태 / 사유</th><th>운송량 / 회전</th><th>상차 한도 / 여유</th>${edit ? '<th></th>' : ''}</tr></thead><tbody>${rows.map(r=>`<tr><td><b>${esc(r.driver.name)}</b><div class="small muted">${maskPhone(r.driver.phone,'-')}</div></td><td>${esc(r.driver.vehicleNo || r.equipment?.plateNo || '차량 미등록')}<div class="small muted">${esc(r.equipment?.type || r.driver.type || '')}</div><div class="small strong">${esc(fleetClass(r.driver,state.equipment,state.settings.fleet).label)}</div></td><td><span class="badge blue">${esc(PRIORITY_REGIONS[r.region]||'기타')}</span><div class="small muted">${esc(r.source||'')}</div><div class="small">선호: ${esc((r.driver.preferred||[]).join(' · ')||'미등록')}</div>${esc(r.fromEquipment?'기사 연결 후 설정':scheduleLabel(r.driver))}<div class="small muted">${esc(r.driver.availableFrom || '')}${r.driver.availableTo ? ' ~ '+esc(r.driver.availableTo) : ''}</div></td><td>${statusBadge(r)}<div class="small muted">${esc(r.reason)}</div></td><td>${nf(r.orders)}건 / <b>${nf(r.count)}대</b><div>${nf(r.usedTurns)} / ${nf(r.maxTurns)}회전</div><div class="small muted">${r.turns.map(t=>`${t.turn || "미확인"}회전 ${nf(t.count)}대`).join(" · ")}</div></td><td>${r.capacity ? nf(r.capacity)+"대 / 회전" : "상차 대수 미설정"}<div>남은 ${nf(r.remainingTurns)}회전 · ${r.canAssign?nf(r.remainingCount)+'대 추가 가능':'추가 가능량 확인 필요'}</div><div class="small muted">${esc(r.extraReason)}</div></td>${edit ? `<td><button class="btn btn-sm btn-ghost" ${r.fromEquipment?'disabled title="기사 명부를 먼저 연결하세요"':''} data-schedule-edit="${esc(r.driver.id)}">스케줄 설정</button></td>` : ''}</tr>`).join('') || `<tr><td colspan="${edit ? 7 : 6}" class="table-empty">조건에 맞는 기사가 없습니다.</td></tr>`}</tbody></table></div>`;
const filterRows = (rows, filter, query) => rows.filter(r => (!query || matchMany(`${r.driver.name} ${r.driver.phone} ${r.driver.vehicleNo} ${r.equipment?.plateNo || ''}`.toLowerCase(), query.toLowerCase())) && (filter === 'all' || filter === 'free' && r.free || filter === 'additional' && r.canAssign || filter === 'working' && r.available || filter === 'off' && !r.available || filter === 'conflict' && r.conflict));
const filters = '<option value="additional">추가 배차 가능</option><option value="free">가용 · 미배차</option><option value="working">운행 가능 전체 (배차 포함)</option><option value="off">운행 불가</option><option value="conflict">배차 재확인</option><option value="all">전체</option>';


const regionStyles='<link rel="stylesheet" href="assets/css/schedule-view.css?v=20261208-closing-review">';
function regionTabs(model,selected){return '<div class="sc-region-tabs" role="tablist" aria-label="우선 배정 권역">'+[['','전체'],...Object.entries(PRIORITY_REGIONS)].map(([key,label])=>{const s=key?model.regions[key]:model.summary;return '<button type="button" role="tab" aria-controls="sc-region-panel" tabindex="'+(key===selected?'0':'-1')+'" aria-selected="'+(key===selected)+'" data-region="'+key+'"><strong>'+label+'</strong><small>장비 '+nf(s.equipment)+'대 · 운행 가능 '+nf(s.available)+'대</small><small>1회 적재 '+nf(s.tripCapacity)+'대</small></button>';}).join('')+'</div>';}
function bindTabs(container,select){const buttons=[...container.querySelectorAll('[data-region]')];buttons.forEach((b,i)=>{b.onclick=()=>select(b.dataset.region);b.onkeydown=e=>{let next;if(e.key==='ArrowRight')next=(i+1)%buttons.length;if(e.key==='ArrowLeft')next=(i+buttons.length-1)%buttons.length;if(e.key==='Home')next=0;if(e.key==='End')next=buttons.length-1;if(next!==undefined){e.preventDefault();const key=buttons[next].dataset.region;select(key);container.querySelector('[data-region="'+key+'"]').focus();}};});}
function regionTotals(model){const line=(label,s,total=false)=>'<tr class="'+(total?'sc-total-row':'')+'"><th scope="row">'+label+'</th><td>'+nf(s.equipment)+'대</td><td>'+nf(s.available)+'대</td><td>'+nf(s.tripCapacity)+'대</td><td>'+nf(s.dailyCapacity)+'대</td><td>'+nf(s.remaining)+'대</td><td>'+nf(s.unknownCapacity)+'대</td></tr>';return '<details class="card card-pad" open><summary><b>권역별 합계 · 전체 총합</b> <span class="small muted">조회일 전체 기준 · 검색/상태 필터와 별도</span></summary><div class="scroll-x"><table class="data"><thead><tr><th>우선 권역</th><th>등록 장비</th><th>운행 가능 장비</th><th>1회 운송 가능</th><th>일일 이론 한도</th><th>추가 배차 가능</th><th>적재 미설정</th></tr></thead><tbody>'+Object.entries(PRIORITY_REGIONS).map(([key,label])=>line(label,model.regions[key])).join('')+line('전체 총합',model.summary,true)+'</tbody></table></div><p class="small muted">동일 장비는 한 번만 합산합니다. 운행 불가·정비·안전 제한·연결 중복은 가능 대수에서 제외합니다. 일일 이론 한도는 1회 적재 × 일일 회전 한도이며, 추가 가능량은 회전·배차 확인이 끝난 장비만 합산합니다. 차량 미연결 기사 '+nf(model.summary.unlinked)+'명은 장비 대수에서 제외합니다.</p></details>';}
function capacityCards(s,label){return kpi({label:label+' · 운행 가능 장비',value:s.available,unit:'대',foot:'등록 장비 '+nf(s.equipment)+'대 / 기사 '+nf(s.drivers)+'명'})+kpi({label:'1회 운송 가능',value:s.tripCapacity,unit:'대',foot:'운행 가능 장비의 적재대수 합계'})+kpi({label:'일일 이론 운송 한도',value:s.dailyCapacity,unit:'대',foot:'적재대수 × 등록 회전 한도'})+kpi({label:'추가 배차 가능',value:s.remaining,unit:'대',tone:'good',foot:'적재 미설정 '+nf(s.unknownCapacity)+'대 · 연결/배차 확인 '+nf(s.review)+'건'});}

export function openAvailability(date = state.workdate || todayStr()) {
 let region='',cancel;
 openModal({onClose:()=>cancel?.(),title:'가용 기사 · 차량',sub:'권역별 우선 장비와 운송 가능 대수를 확인합니다.',size:'wide',body:regionStyles+'<div class="schedule-toolbar"><label>조회일 <input class="input" id="av-date" type="date" value="'+esc(date)+'"></label><label>표시 <select class="select" id="av-filter">'+filters+'</select></label><label>검색 <input class="input" id="av-search" placeholder="이름·차량번호·연락처"></label><button class="btn btn-ghost" id="av-refresh">새로고침</button></div><div id="av-tabs"></div><div id="sc-region-panel" role="tabpanel"><div id="av-summary" class="sc-region-kpis"></div><div id="av-list"></div></div>',foot:'<a class="btn btn-ghost" href="#/schedule" data-close>스케줄 관리</a><button class="btn btn-primary" data-close>닫기</button>',onMount(el){
  const columnOrder=listOrder(),list=el.querySelector('#av-list');
  let page=0;
  const reader=dayReader(el,'av',model=>{
   const scope=model.rows.filter(r=>!region||r.region===region),visible=filterRows(scope,el.querySelector('#av-filter').value,el.querySelector('#av-search').value);
   el.querySelector('#av-tabs').innerHTML=regionTabs(model,region);
   bindTabs(el.querySelector('#av-tabs'),key=>{region=key;reset();});
   el.querySelector('#av-summary').innerHTML=capacityCards(model.summarize(visible),PRIORITY_REGIONS[region]||'전체');
   list.innerHTML=pagedTable(columnOrder.rows(visible,scheduleKeys),false,page);
   bindPages(list,n=>{page=n;reader.draw();});columnOrder.bind(list,reset);
  });
  cancel=el.cancelSchedule;
  function reset(){page=0;reader.draw();}
  el.querySelector('#av-date').onchange=()=>{page=0;reader.load();};
  el.querySelector('#av-filter').onchange=reset;el.querySelector('#av-search').oninput=reset;
  el.querySelector('#av-refresh').onclick=()=>reader.load(true);reader.load();
 }});
}
export default function renderSchedule(view,{params}={}){
 let date=validDate(params?.get('date'))?params.get('date'):state.workdate||todayStr(),filter='all',query='',overview=false,region='';
 view.innerHTML=regionStyles+pageHead(menuLabel('schedule'),'권역별 우선 배정 장비와 일일 운송 가능 대수를 확인합니다.','<button class="btn btn-primary" id="sc-popup">가용 기사 팝업</button>')+'<div class="schedule-toolbar card card-pad"><label>조회일 <input class="input" id="sc-date" type="date" value="'+date+'"></label><label>표시 <select class="select" id="sc-filter">'+filters+'</select></label><label>검색 <input class="input" id="sc-search" placeholder="이름·차량번호·연락처"></label><button class="btn btn-ghost" id="sc-refresh">새로고침</button><a class="btn btn-ghost" href="#/drivers" data-link>기사 등록</a></div><div id="sc-totals" data-ui-layout="layout-margin-top-16px-92c18f"></div><div id="sc-tabs"></div><section id="sc-region-panel" role="tabpanel" aria-label="선택 권역 현황"><div id="sc-summary" class="sc-region-kpis"></div><p class="small muted" id="sc-scope"></p><details class="insight"><summary>분류·운송 가능 대수 기준</summary><p>스케줄 설정에서 지정한 우선 배정 권역을 먼저 사용합니다. 미지정 시 기존 선호 권역이 한 권역에 속하면 해당 탭에 표시하고, 복수 권역·미등록은 기타에 표시합니다. 강원·제주 등은 기타입니다. 우선 권역·스케줄 변경은 관리자 계정에서 할 수 있습니다. 우선 권역은 독점 예약이 아니며 다른 부서 배차는 통합 가용 차량에서도 확인하세요.</p><p>날짜별 출근·휴무가 기본 스케줄보다 우선합니다. 차량 적재대수와 회전 한도를 등록해야 운송 가능 대수를 계산합니다. 잔여 대수는 이론상 여유이며 이동 시간·적재 적합성은 별도로 확인하세요.</p></details><div class="row layout-margin-16px-0-1efbc8"><button class="btn btn-primary" id="sc-manage">가용 기사 관리</button><button class="btn btn-ghost" id="sc-overview">전체 운송 현황</button></div><div id="sc-list"></div></section>';
 view.querySelector('#sc-filter').value=filter;
 const columnOrder=listOrder();
 let page=0;
 const draw=()=>{page=0;reader.draw();};
 const reader=dayReader(view,'sc',model=>{
  const scope=model.rows.filter(r=>!region||r.region===region),visible=filterRows(scope,filter,query);
  view.querySelector('#sc-totals').innerHTML=regionTotals(model);view.querySelector('#sc-tabs').innerHTML=regionTabs(model,region);bindTabs(view.querySelector('#sc-tabs'),key=>{region=key;draw();});
  view.querySelector('#sc-summary').innerHTML=capacityCards(model.summarize(visible),PRIORITY_REGIONS[region]||'전체');view.querySelector('#sc-scope').textContent=(PRIORITY_REGIONS[region]||'전체')+' · 검색/상태 적용 '+nf(model.summarize(visible).drivers)+'명 · 표시 '+nf(visible.length)+'행 · 권역은 도착지가 아닌 우선 배정 장비 기준입니다.';
  let scopeOrders;
  if(overview){
   const visibleOrders=new Set(visible.flatMap(r=>r.booked.map(o=>o.id)));
   scopeOrders=model.scopedOrders(region).filter(o=>(filter==='all'||visibleOrders.has(o.id))&&(!query||visibleOrders.has(o.id)||matchMany([o.driver,o.vehicleNo].join(' ').toLowerCase(), query.toLowerCase())));
  }
  view.querySelector('#sc-list').innerHTML=overview?overviewTable(date,visible,query,scopeOrders):pagedTable(columnOrder.rows(visible,scheduleKeys),!supabaseMode()||['admin','dispatch','safety'].includes(workspaceProfile()?.role),page);
  bindPages(view.querySelector('#sc-list'),n=>{page=n;reader.draw();});
  if(!overview)columnOrder.bind(view.querySelector('#sc-list'),draw);view.querySelectorAll('[data-schedule-edit]').forEach(b=>b.onclick=()=>editSchedule(b.dataset.scheduleEdit,date,reader.rebuild));view.querySelector('#sc-manage').className='btn '+(!overview?'btn-primary':'btn-ghost');view.querySelector('#sc-overview').className='btn '+(overview?'btn-primary':'btn-ghost');
 });
 view.querySelector('#sc-date').onchange=e=>{
  date=e.target.value;page=0;
  if(validDate(date)&&location.hash.startsWith('#/schedule')){
   const params=new URLSearchParams(location.hash.split('?')[1]);params.set('date',date);
   history.replaceState(history.state,'','#/schedule?'+params);
  }
  reader.load();
 };
 view.querySelector('#sc-filter').onchange=e=>{filter=e.target.value;draw();};
 view.querySelector('#sc-search').oninput=e=>{query=e.target.value;draw();};
 view.querySelector('#sc-manage').onclick=()=>{overview=false;draw();};
 view.querySelector('#sc-overview').onclick=()=>{overview=true;draw();};
 view.querySelector('#sc-popup').onclick=()=>{if(validDate(date))openAvailability(date);};
 view.querySelector('#sc-refresh').onclick=()=>reader.load(true);
 return reader.load();
}

async function editSchedule(id,date,onSaved) {
  const driver=state.drivers.find(d=>d.id===id);if(!driver)return;
  const operational=supabaseMode()&&['dispatch','safety'].includes(workspaceProfile()?.role);
  const rpc=p=>workspaceRpc('mm_dispatch_field',{p:{store:'schedule',id,...p}});
  const route=location.hash;
  let current;
  if(operational){
   try{current=await rpc({op:'get'});}catch(e){toast(e.message,'error');return}
   if(location.hash!==route)return;
  }
  const schedule=(operational?current.values:driver.schedule) || {mode:'daily',weekdays:[1,2,3,4,5],exceptions:{}};
  const exceptions=Object.entries(schedule.exceptions || {}).sort(([a],[b])=>a.localeCompare(b));
  openModal({title:`${driver.name} · 스케줄 설정`,sub:'기본 운행과 지정 기간 출근·휴무를 함께 저장합니다.',size:'wide',
    body:`<div class="form-grid">${field('우선 배정 권역',`<select class="select" id="sc-priority-region" aria-label="우선 배정 권역"><option value="">선호 권역 기준 자동 분류</option>${Object.entries(PRIORITY_REGIONS).map(([key,label])=>`<option value="${key}" ${schedule.priorityRegion===key?'selected':''}>${label}</option>`).join('')}</select>`)}${field('기본 운행 유형',`<select class="select" id="sc-mode">${Object.entries(SCHEDULE_MODES).map(([k,v])=>`<option value="${k}" ${schedule.mode===k?'selected':''}>${v}</option>`).join('')}</select>`)}<div class="field"><label>정기 운행 요일 (요일별 운행 시 적용)</label><div class="schedule-days">${WEEKDAYS.map((label,n)=>`<label class="check"><input type="checkbox" value="${n}" data-weekday ${(schedule.weekdays || []).includes(n)?'checked':''}>${label}</label>`).join('')}</div></div></div><div class="divider"></div><h4>상차·회전 한도</h4><div class="form-grid">${field('회전당 상차 가능 대수',`<input class="input" type="number" min="1" max="50" id="sc-capacity" value="${schedule.capacity || ''}" placeholder="미입력 시 운송차량의 적재 대수 사용">`)}${field('일일 최대 회전수 (기본 3)',`<input class="input" type="number" min="1" max="20" id="sc-turns" value="${schedule.maxTurns || 3}">`)}${field('추가 회전 허용 사유 (3회전 초과 시 필수)',`<input class="input" id="sc-extra" maxlength="300" value="${esc(schedule.extraReason || '')}" placeholder="소형차량 근거리 운송, 특수 작업 등">`)}</div><p class="small muted">차량 크기로 자동 예외를 적용하지 않습니다. 기존 배차와 마감 자료는 변경하지 않습니다.</p><div class="divider"></div><h4>날짜별 지정 (최대 366일)</h4><div class="form-grid">${field('시작일',`<input class="input" type="date" id="sc-from" value="${date}">`)}${field('종료일',`<input class="input" type="date" id="sc-to" value="${date}">`)}${field('지정 내용',`<select class="select" id="sc-exception"><option value="keep">날짜별 지정 변경 없음</option><option value="available">출근 지정</option><option value="off">휴무 지정</option><option value="reset">지정 해제 (기본 운행 적용)</option></select>`)}${field('사유',`<input class="input" id="sc-reason" maxlength="300" placeholder="휴가, 차량 정비, 임시 출근 등">`)}</div><p class="small muted">차량 정비·기사 비활동 상태는 출근 지정으로 해제되지 않습니다.</p><h4>등록된 날짜별 지정 ${exceptions.length}일</h4><div class="scroll-x layout-max-height-220px-e9391a"><table class="data"><thead><tr><th>날짜</th><th>지정</th><th>사유</th></tr></thead><tbody>${exceptions.map(([d,e])=>`<tr><td>${esc(d)}</td><td>${e.status==='available'?'출근':'휴무'}</td><td>${esc(e.reason || '-')}</td></tr>`).join('') || '<tr><td colspan="3">날짜별 지정 없음</td></tr>'}</tbody></table></div>`,
    foot:'<button class="btn btn-ghost" data-close>취소</button><button class="btn btn-primary" id="sc-save">스케줄 저장</button>',
    onMount(el,close) {el.querySelector('#sc-save').onclick=async()=>{
      const button=el.querySelector('#sc-save');button.disabled=true;
      try {
        const mode=el.querySelector('#sc-mode').value,weekdays=[...el.querySelectorAll('[data-weekday]:checked')].map(x=>Number(x.value));
        const action=el.querySelector('#sc-exception').value,from=el.querySelector('#sc-from').value,to=el.querySelector('#sc-to').value,reason=el.querySelector('#sc-reason').value.trim();
        if(action!=='keep' && (!validDate(from)||!validDate(to)||from>to||(Date.parse(to)-Date.parse(from))/86400000>365))throw Error('유효한 지정 기간을 최대 366일로 입력하세요.');
        const update=current=>{
          const exceptions={...(current.exceptions || {})};
          if(action!=='keep')for(let day=from;day<=to;day=addDays(day,1)){if(action==='reset')delete exceptions[day];else exceptions[day]={status:action,reason};}
          return {...current,mode,weekdays,exceptions,priorityRegion:el.querySelector('#sc-priority-region').value,capacity:Number(el.querySelector('#sc-capacity').value),maxTurns:Number(el.querySelector('#sc-turns').value),extraReason:el.querySelector('#sc-extra').value};
        };
        if(operational){
          const patch=validateSchedule(update(schedule));
          const res=await rpc({op:'save',rev:current.rev,patch});
          if(!res?.saved)throw Error('일정 저장 결과를 확인하세요.');
          driver.schedule=patch;
          await reloadSupabase().catch(()=>toast('저장 완료 · 최신 일정은 새로고침하세요.','warn'));
        }else await saveDriverSchedule(id,update);
        close();const conflicts=onSaved()?.rows.some(r=>r.driver.id===id&&r.conflict);
        toast(conflicts?'스케줄 저장 · 기존 배차를 재확인하세요.':'스케줄을 저장했습니다.',conflicts?'warn':'success');
      }catch(e){toast(e.message,'warn',6000);}finally{button.disabled=false;}
    };}
  });
}

function overviewTable(date,rows,query,orders){
 const owners=new Map();for(const r of rows)for(const o of r.booked)owners.set(o.id,[...(owners.get(o.id)||[]),r.driver.id]);
 const items=[],matched=new Set();
 const byOwner=new Map();
 for(const o of orders){
  const ids=owners.get(o.id);
  if(ids?.length!==1)continue;
  if(!byOwner.has(ids[0]))byOwner.set(ids[0],[]);
  byOwner.get(ids[0]).push(o);
 }
 for(const r of rows){const booked=byOwner.get(r.driver.id)||[];if(!booked.length)continue;booked.forEach(o=>matched.add(o.id));items.push({...r,name:r.driver.name,vehicle:r.driver.vehicleNo||r.equipment?.plateNo||'-',booked,...rotationLoad(booked,r.capacity),orders:booked.length});}
 const others=new Map();for(const o of orders.filter(o=>!matched.has(o.id))){const name=assignedDriver(o)?o.driver:carrierAssigned(o)?o.driver+' · 실기사 입력 대기':'미배차';const key=name+'|'+(o.vehicleNo||'');if(!others.has(key))others.set(key,{name,vehicle:o.vehicleNo||'미등록',booked:[]});others.get(key).booked.push(o);}
 for(const r of others.values())items.push({...r,...rotationLoad(r.booked),orders:r.booked.length,maxTurns:null,capacity:0});
 const total=orders.reduce((n,o)=>n+(Number(o.count)||0),0),assigned=orders.filter(o=>assignedDriver(o)||carrierAssigned(o)).reduce((n,o)=>n+(Number(o.count)||0),0);
 return '<h3>선택 권역 운송 현황 · '+esc(date)+'</h3><p>전체 <b>'+nf(total)+'대</b> · 배정 '+nf(assigned)+'대 · 미배차 '+nf(total-assigned)+'대</p><p class="small muted">미등록·미배차·연결 불명확 운송은 기타 탭에서 확인합니다. 실제 운송 완료 여부는 별도 확인이 필요합니다.</p><div class="card scroll-x"><table class="data"><thead><tr><th>기사 / 차량</th><th>운송 건수</th><th>운송 대수</th><th>회전 현황</th><th>적재율</th><th>운송 구간</th></tr></thead><tbody>'+items.sort((a,b)=>b.count-a.count).map(r=>'<tr><td><b>'+esc(r.name)+'</b><div>'+esc(r.vehicle)+'</div></td><td>'+nf(r.orders)+'건</td><td><b>'+nf(r.count)+'대</b></td><td>'+nf(r.usedTurns)+'회전'+(r.maxTurns?' / 한도 '+nf(r.maxTurns):'')+'<div class="small muted">'+r.turns.map(t=>(t.turn||'미확인')+'회전 '+nf(t.count)+'대').join(' · ')+'</div></td><td>'+(r.capacity&&r.usedTurns?Math.round(r.count/(r.capacity*r.usedTurns)*100)+'%':'한도 확인 필요')+'</td><td>'+[...new Set(r.booked.map(o=>o.origin+' → '+o.destination))].map(esc).join('<br>')+'</td></tr>').join('')+(items.length?'':'<tr><td colspan="6">조회할 운송이 없습니다.</td></tr>')+'</tbody></table></div>';
}
