import {canOpenPage} from '../core/workspace-access.js';
import {listOrder} from './column-order.js';
import {matchMany} from '../core/multi-search.js';
import {orderCustomer as fallbackName,readOrderNames} from '../core/billing-names.js';
import {brandSearchText} from '../core/transport-brands.js';
import {driverDisplayName} from '../core/driver-master.js';
import {openProductYard,readYard} from './product-yard.js';
import {yardIndex,yardMatch} from '../core/product-yard.js';
import {separatedOrder,loadDispatchReview,reviewNotice} from '../core/dispatch-review.js';
import {addDays,esc,nf} from '../core/utils.js';
import {retryWorkspaceRead} from '../core/workspace-read-recovery.js';
import {readServerPeriod} from '../core/supabase-cloud.js';
import {destinationRegion} from '../core/destination-regions.js';
import {loadRegionMappings} from '../core/destination-regions-store.js';
import {reportMasters,reportRows} from './board-period-report.js';

import {CHANGE_FILTERS,dispatchChanges} from '../core/dispatch-changes.js';
import {carrierAssigned} from '../core/dispatch-metrics.js';
import {loadClosingStatus} from '../core/closing-status.js';
const states={pendingAll:'배정 미확정 전체',unassigned:'기사 섭외 필요',followup:'별도 확인',assigned:'배정 완료',planned:'가배차 확정',carrier:'업체 의뢰',exception:'취소·미출고·지원',review:'자료 확인',duplicate:'중복',closed:'마감 포함'};
import {loadWorkbookLibrary} from '../core/utils.js';
import {workspaceProfile,workspaceRpc} from '../core/supabase-session.js';
export function renderDailyBoard(view,date,params=new URLSearchParams()){
 const assign=params.get('assign'),change=CHANGE_FILTERS.find(([key])=>key&&key===params.get('change'));
 const manage=new URLSearchParams(params);manage.set('date',date);
 manage.set('view','full');
 const yardAccess=['admin','dispatch'].includes(workspaceProfile()?.role),locations=new Map(),yardErrors=new Set();
 let flags=new Map();
 let orderCustomer=fallbackName;
 function matches(item){
   if(change&&!dispatchChanges(item.row)[change[0]])return false;
   switch(assign){
     case 'pendingAll':return item.kind==='pending';
     case 'unassigned':return item.kind==='pending'&&!item.review;
     case 'followup':return item.kind==='pending'&&!!item.review;
     case 'carrier':return item.kind==='assigned'&&carrierAssigned(item.row);
     case 'planned':return item.kind==='assigned'&&!!item.row.confirmedPlanId;
     case 'closed':return flags.has(item.row.id);
     default:{const kind={unassigned:'pending',assigned:'assigned',exception:'excluded',review:'held',duplicate:'duplicate'}[assign];return !kind||item.kind===kind;}
   }
 }
 const dateLink=day=>'#/board?'+new URLSearchParams({...Object.fromEntries(params),view:'manage',date:day});
 view.innerHTML=`<section class="board-ops card card-pad"><h2>배차 관리</h2><div class="bo-tools">
 <label>운송일<input type="date" value="${date}" data-date></label><label>검색<input type="search" data-search placeholder="기사·도착지·차대번호"></label>
 <a class="btn btn-primary" data-manage href="#/board?${esc(manage.toString())}">배차 일괄 편집</a>${workspaceProfile()?.role==='admin'?'<button type="button" class="btn" data-sheet>선택일 구글시트 대조</button> <button type="button" class="btn" data-history>과거 배차 대조·등록</button>':''}${yardAccess?'<button class="btn" data-yard>상품차량 위치만 등록</button>':''}${canOpenPage(workspaceProfile()?.role,'customer-share')?'<a class="btn" data-customer-guide href="#/customer-share?tab=showrooms&brand=ZEEKR&day='+date+'">고객사 안내</a>':''}</div>
 <p>${esc([states[assign],change?.[1]].filter(Boolean).join(' · '))} ${states[assign]||change?'<a href="#/board?date='+date+'">전체 상태 보기</a>':''}</p><nav class="bo-tools" aria-label="배차 업무 구분" data-queues></nav><div class="bo-tools" data-days aria-label="표시 날짜"></div><p role="status" data-progress></p><div data-region-status role="status" hidden></div><section data-list></section></section>`;
 const root=view.firstElementChild;
 const el=s=>root.querySelector(s);
 let ready=false,regionState='pending';
 let reviews={},items=[],selected=date,page=0;
 const size=100;
 el('[data-days]').innerHTML=[addDays(date,-1),date,addDays(date,1)].map(d=>'<a class="btn" href="'+esc(dateLink(d))+'" '+(d===date?'aria-current="date"':'')+'>'+esc(d.slice(5))+'</a>').join('');
 const columnOrder=listOrder();
  function draw(){
   if(!ready||!root.isConnected)return;
   manage.set('date',selected);el('[data-manage]').href='#/board?'+manage;
   el('[data-date]').value=selected;
   if(el('[data-customer-guide]'))el('[data-customer-guide]').href='#/customer-share?tab=showrooms&brand=ZEEKR&day='+encodeURIComponent(selected);
   el('[data-progress]').textContent=date+' 배차 조회 완료 '+reviewNotice(reviews[selected]?{[selected]:reviews[selected]}:{});
   if(yardErrors.has(selected))el('[data-progress]').append(' · 최신 상품차량 위치 조회 실패');
   const locationOf=row=>yardMatch(locations.get(row.date)||emptyIndex,row);
   const daily=items.filter(i=>i.row.date===selected);
   const units=predicate=>daily.filter(predicate).reduce((n,i)=>n+i.units,0);
   el('[data-queues]').innerHTML=[['','전체',units(()=>true)],['unassigned','기사 섭외 필요',units(i=>i.kind==='pending'&&!i.review)],['followup','별도 확인',units(i=>i.kind==='pending'&&i.review)],['carrier','의뢰 확정 · 실기사 대기',units(i=>i.kind==='assigned'&&carrierAssigned(i.row))]].map(([key,label,n])=>'<a class="btn dispatch-'+({unassigned:'pending',followup:'review',carrier:'assigned'}[key]||'all')+'" '+((assign||'')===key?'aria-current="page"':'')+' href="#/board?date='+selected+(key?'&assign='+key:'')+'">'+label+' '+nf(n)+'대</a>').join('');
   const terms=el('[data-search]').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
   const rows=items.filter(i=>i.row.date===selected&&matches(i)&&(!terms.length||matchMany([brandSearchText(i.row),locationOf(i.row)?.vin,locationOf(i.row)?.position,i.row.customer,orderCustomer(i.row.customer),i.brand,i.row.model,i.row.vin,i.row.driver,i.row.vehicleNo,i.row.origin,i.destination,regionState==='ready'?i.region:''].join(' '),el('[data-search]').value)));
   const pages=Math.max(1,Math.ceil(rows.length/size));
   el('[data-list]').innerHTML=`<h3>${selected} · ${nf(rows.length)}행</h3><div class="bo-table daily-table"><table><thead><tr>${['배차 상태','브랜드','거래처','출발지','도착지','권역','차종','차대번호','상품차량 위치','기사·업체','대수'].map(v=>'<th scope="col">'+v+'</th>').join('')}</tr></thead><tbody>${columnOrder.rows(rows,i=>[i.label,i.brand,orderCustomer(i.row.customer),i.row.origin,i.destination,i.region,i.row.model,locationOf(i.row)?.vin||i.row.vin,locationOf(i.row)?.position,driverDisplayName(i.row.driver),i.row.count]).slice(page*size,(page+1)*size).map(i=>'<tr><td><span class="dispatch-badge dispatch-'+(i.kind==='assigned'?'assigned':i.kind==='pending'&&!i.review?'pending':i.review||i.kind==='held'?'review':'inactive')+'">'+esc(i.label)+'</span></td>'+[i.brand,orderCustomer(i.row.customer),i.row.origin,i.destination,regionState==='ready'?i.region:regionState==='error'?'조회 필요':'확인 중',i.row.model,locationOf(i.row)?.vin||i.row.vin,locationOf(i.row)?.position||'위치 미등록',driverDisplayName(i.row.driver)].map(v=>'<td>'+esc(v||'—')+'</td>').join('')+'<td class="num">'+esc(i.row.count??'—')+'</td></tr>').join('')||'<tr><td colspan="11">조회 조건에 해당하는 운송이 없습니다.</td></tr>'}</tbody></table></div>
   <div class="bo-tools"><button class="btn" data-prev ${page===0?'disabled':''}>이전</button> ${page+1} / ${pages}쪽 <button class="btn" data-next ${page+1>=pages?'disabled':''}>다음</button></div>`;
   columnOrder.bind(el('[data-list]'),()=>{page=0;draw();});
  el('[data-prev]').onclick=()=>{--page;draw();};el('[data-next]').onclick=()=>{++page;draw();};
 }
 const emptyIndex=new Map();
 async function refreshRegions(){
   const notice=el('[data-region-status]');
   regionState='pending';
   notice.hidden=false;
   notice.textContent='도착 권역 확인 중…';
   try{
     await loadRegionMappings();
     if(!root.isConnected)return;
     for(const item of items)item.region=destinationRegion(item.row);
     regionState='ready';
     notice.textContent='';
     notice.hidden=true;
   }catch{
     if(!root.isConnected)return;
     regionState='error';
     notice.textContent='도착 권역을 불러오지 못했습니다. ';
     const retry=document.createElement('button');
     retry.type='button';retry.className='btn';retry.textContent='권역만 다시 조회';
     retry.onclick=refreshRegions;notice.append(retry);
   }
   draw();
 }
 async function refreshYards(days){await Promise.all(days.map(async d=>{try{locations.set(d,yardIndex(await readYard(d)));yardErrors.delete(d);}catch{yardErrors.add(d);}}));if(view.isConnected&&el('[data-days]'))draw();}
 if(yardAccess)el('[data-yard]').onclick=()=>openProductYard(selected,()=>refreshYards([date]));
 const sheet=view.querySelector('[data-sheet]');
 if(sheet)sheet.onclick=async()=>{
   sheet.disabled=true;
   try{
     const [,module]=await Promise.all([loadWorkbookLibrary(),import('./sheet-import-modal.js')]);
     if(view.isConnected)module.openSheetImport({from:selected,to:selected,onImported:()=>{if(view.isConnected)load();}});
   }catch(e){el('[data-progress]').textContent='구글시트 대조 화면을 열지 못했습니다. '+e.message;}
   finally{sheet.disabled=false;}
 };
 const history=view.querySelector('[data-history]');
 if(history)history.onclick=async()=>{
   history.disabled=true;
   try{
     const [,module]=await Promise.all([loadWorkbookLibrary(),import('./pages/historical-upload.js')]);
     if(view.isConnected)module.openHistoricalUpload({onSaved:day=>{location.hash='#/board?date='+encodeURIComponent(day);}});
   }catch(e){el('[data-progress]').textContent='업로드 도구를 열지 못했습니다. '+e.message;}
   finally{history.disabled=false;}
 };
 el('[data-search]').value=params.get('q')||'';
 el('[data-search]').oninput=()=>{page=0;draw();};
 el('[data-date]').onchange=e=>{if(e.target.validity.valid&&e.target.value)location.hash='#/board?'+new URLSearchParams({...Object.fromEntries(params),date:e.target.value});};
 async function load(){
   const status=el('[data-progress]');
   try{
     status.textContent=date+' 배차를 조회하고 있습니다…';
     const retryNotice=reason=>{status.textContent=reason+' · 다시 조회 중…';};
     const {period,masters}=await retryWorkspaceRead(async()=>{
       const period=await readServerPeriod(date,date,p=>{status.textContent=p.retry?'배차 연결 재시도 '+p.retry+' / 2':p.loaded?'배차 '+nf(p.loaded)+'행 수신 · 자료 확인 중…':date+' 배차 원장 연결 중…';},['dispatch'],250);
       status.textContent='배차 '+nf(period.records.dispatch.length)+'행 수신 · 기사와 편성 확인 중…';
       return {period,masters:await reportMasters(period)};
     },retryNotice);
     if(!root.isConnected)return;
     if(assign==='closed')flags=await retryWorkspaceRead(()=>loadClosingStatus(date,date),retryNotice);
     status.textContent='배정 상태 대조 중…';
     reviews=await retryWorkspaceRead(()=>loadDispatchReview(date,date),retryNotice);
     if(!root.isConnected)return;
     orderCustomer=await readOrderNames(workspaceProfile(),workspaceRpc);
     if(!root.isConnected)return;
     const excluded=period.records.dispatch.filter(r=>separatedOrder(r,reviews)).length;
     if(excluded){
       const link=document.createElement('a');link.className='btn';link.textContent='원본 대조 제외 '+excluded+'건 보기';
       link.href='#/board?view=manage&from='+date+'&to='+date+'&assign=sourceMissing&date='+date;
       el('[data-progress]').after(link);
     }
     items=reportRows(period.records.dispatch,masters.assignments,masters.drivers,[],reviews);
     ready=true;draw();void refreshRegions();if(yardAccess)void refreshYards([date]);
   }catch(e){
     if(!root.isConnected)return;
     status.textContent='배차를 조회하지 못했습니다. '+e.message+' ';
     const retry=document.createElement('button');retry.className='btn';retry.textContent='다시 조회';retry.onclick=load;status.append(retry);
   }
 }
 return load();
}
