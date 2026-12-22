import {listOrder} from './column-order.js';
import {matchMany} from '../core/multi-search.js';
import {driverExportFields} from '../core/driver-master.js';
import {orderCustomer,readOrderNames} from '../core/billing-names.js';
import {separatedOrder,loadDispatchReview,pendingReview,reviewLabels,reviewNotice} from '../core/dispatch-review.js';
import {isZeekr} from '../core/brand-policy.js';
import {brandOf, esc, exportXlsx, nf, norm} from '../core/utils.js';
import {state} from '../core/data.js';
import {createDispatchLedger, dispatchUnits} from '../core/dispatch-metrics.js';
import {transportKey, transportRouteKey} from '../core/dispatch-identity.js';
import {destinationRegion} from '../core/destination-regions.js';
import {loadRegionMappings} from '../core/destination-regions-store.js';
import {operatingStage} from '../core/operating-status.js';
import {validDate} from '../core/schedule.js';
import {committedReportMasters, readServerPeriod} from '../core/supabase-cloud.js';
import {supabaseMode, workspaceProfile, workspaceRpc} from '../core/supabase-session.js';
import {requireSameRevision, retryWorkspaceRead} from '../core/workspace-read-recovery.js';
import {readWorkspace} from '../core/workspace-transfer.js';

const dimensions = {destination:'도착지',region:'권역',brand:'브랜드'};
const detailHeaders = ['운송일','권역','도착지','브랜드','거래처','출발지','차종','차대번호','기사명','운송차량','회전','배차 상태','원장 대수','집계 대수','자료 출처','배차 상태·업체 원문'];
const summaryHeaders = ['원장 행','배정 대수','기사 섭외 필요','별도 확인 대수','유효 운송 대수'];
const compare = new Intl.Collator('ko',{numeric:true}).compare;
export async function reportMasters(period,signal){
  const cached=committedReportMasters(period);
  if(cached)return cached;
  const api={manifest:()=>workspaceRpc('tms_workspace_manifest',{}, {signal}),page:args=>workspaceRpc('tms_workspace_page_fast',args,{signal})};
  const latest=await readWorkspace(api,{stores:['assignments','drivers'],pageSize:2000});
  if(latest.manifest.baseImportId!==period.baseImportId||!['id','role','accessRevision'].every(key=>latest.manifest.profile[key]===period.profile?.[key]))throw Error('원장 기준이 변경되었습니다. 다시 조회하세요.');
  requireSameRevision(period.revision,latest.manifest.revision);
  return latest.records;
}

function ledgerRows(records,assignments,drivers,source,reviews){
  const ledger = createDispatchLedger(records,{assignments,drivers});
  return records.map(raw=>{
    const entry=ledger.byId.get(raw.id), row=entry.row;
    const kind=entry.duplicate?'duplicate':entry.kind;
    const review=kind==='pending'?pendingReview(row,reviews):'';
    return {row,kind,source,review,region:destinationRegion(row),destination:String(row.destination||'').trim()||'미입력',
      brand:isZeekr(row)?'지커':String(row.brand||'').trim()||brandOf(row),label:entry.duplicate?'동일 중복':review?reviewLabels[review]:operatingStage(entry).label,
      units:kind==='assigned'||kind==='pending'?dispatchUnits(row):0};
  });
}
export function reportRows(dispatch, assignments, drivers, history=[], reviews={}) {
  const items=ledgerRows(dispatch.filter(r=>!separatedOrder(r,reviews)),assignments,drivers,'운영 배차',reviews);
  if(history.length){
    const operationalKeys=new Set(dispatch.map(transportKey).filter(Boolean));
    const operationalRoutes=new Set(dispatch.map(transportRouteKey).filter(Boolean));
    for(const item of ledgerRows(history,[],drivers,'참고 이력')){
      if(operationalKeys.has(transportKey(item.row)))continue;
      if(operationalRoutes.has(transportRouteKey(item.row))){
        item.kind='held';item.review='';item.units=0;item.label='운영 배차와 구간 중첩 · 대조 필요';
      }
      items.push(item);
    }
  }
  return items.sort((a,b)=>compare(a.row.date,b.row.date)||compare(a.destination,b.destination)||compare(a.row.vin||'',b.row.vin||'')||compare(a.row.id,b.row.id));
}
function totals(){return {rows:0,assigned:0,pending:0,followup:0,units:0};}
function count(t,item){
  t.rows++;t.units+=item.units;
  if(item.kind==='assigned')t.assigned+=item.units;
  if(item.kind==='pending')t[item.review?'followup':'pending']+=item.units;
}
export function summarizeReport(items,filter) {
  const terms=filter.search.split(/[,，;；|\t\r\n]/).map(norm).filter(Boolean);
  const rows=[],total=totals(),groups={destination:new Map(),region:new Map(),brand:new Map()};
  for(const item of items){
    if(filter.region&&item.region!==filter.region)continue;
    if(filter.brands.size&&!filter.brands.has(item.brand))continue;
    const place=norm(item.destination);
    if(terms.length&&!matchMany(place,filter.search))continue;
    if(filter.exact&&place!==filter.exact)continue;
    rows.push(item);count(total,item);
    for(const dim of Object.keys(dimensions)){
      const key=dim==='destination'?place:item[dim], map=groups[dim];
      if(!map.has(key))map.set(key,{key,name:item[dim],...totals()});
      count(map.get(key),item);
    }
  }
  for(const dim of Object.keys(groups))groups[dim]=[...groups[dim].values()].sort((a,b)=>b.units-a.units||compare(a.name,b.name));
  return {rows,total,groups};
}
const summaryValues=t=>[t.rows,t.assigned,t.pending,t.followup,t.units];
function detailValues(item){
  const r=item.row;
  const {person,marker}=driverExportFields(r);
  return [r.date,item.region,r.destination,item.brand,item.partyLabel||orderCustomer(r.customer),r.origin,r.model,r.vin,person,r.vehicleNo,r.turn,item.label,r.count,item.units,item.source,marker];
}
export function periodSheets(result,from,to,criteria){
  const sheets={'배차 전체 목록':[detailHeaders,...result.rows.map(detailValues)]};
  for(const [key,title] of Object.entries(dimensions)){
    sheets[title+'별 집계']=[[title,...summaryHeaders],...result.groups[key].map(g=>[g.name,...summaryValues(g)]),['합계',...summaryValues(result.total)]];
  }
  sheets['조회 기준']=[['항목','내용'],['운송일 시작',from],['운송일 종료',to],...Object.entries(criteria),
    ['집계 기준','배정 + 기사 섭외 필요 + 별도 확인. 취소·미출고·지원·동일 중복·자료 확인 행은 목록에 표시하고 집계 대수는 0으로 계산합니다.']];
  return sheets;
}
const cells=values=>values.map(v=>'<td>'+esc(v??'')+'</td>').join('');
const headers=values=>values.map(v=>'<th scope="col">'+esc(v)+'</th>').join('');
function pager(page,length,size,prefix){
  const pages=Math.ceil(length/size);
  if(pages<=1)return '';
  return '<div class="bo-tools"><button class="btn btn-sm" data-page="'+prefix+'-prev" '+(page===0?'disabled':'')+'>이전</button><span>'+nf(page+1)+' / '+nf(pages)+'쪽</span><button class="btn btn-sm" data-page="'+prefix+'-next" '+(page+1>=pages?'disabled':'')+'>다음</button></div>';
}

export function renderPeriodReport(view,date){
  view.innerHTML=`<section class="board-ops card card-pad"><h2>운송 이력 조회</h2><p>기간별 운송현황을 브랜드·권역·도착지별로 조회하고 엑셀로 내려받습니다.</p>
    <form class="bo-tools" data-dates><label>시작일<input class="input" type="date" name="from" required></label>
    <label>종료일<input class="input" type="date" name="to" required></label><label><input type="checkbox" name="history" checked> 과거 참고 이력 포함</label><button class="btn btn-primary">기간 조회</button></form>
    <p role="status" data-progress></p><div data-results hidden>
    <div class="bo-facet" role="group" aria-label="브랜드 복수 선택"><b>브랜드 복수 선택</b><div data-brands></div></div>
    <div class="bo-tools"><label>권역<select class="select" data-filter="region"></select></label>
    <label>도착지 검색<input class="input" type="search" data-search placeholder="예: 용산전시장, 마포전시장"></label>
    <button class="btn" data-reset>조건 초기화</button><button class="btn btn-primary" data-download>조회 결과 엑셀 다운로드</button></div>
    <p class="small muted">비교할 브랜드를 차례로 누르세요. 다시 누르면 선택이 해제됩니다. 도착지는 이름 일부로 검색할 수 있고, 쉼표로 여러 곳을 함께 조회할 수 있습니다.</p>
    <div data-widen hidden><button class="btn btn-sm" type="button" data-place-names></button> <span class="small muted">약칭·주소도 표시합니다. 브랜드와 도착지명을 확인하세요.</span></div>
    <div data-focus></div><div class="bo-stats" data-stats></div>
    <div class="bo-tools"><h3>운송량 집계</h3><label>집계 기준<select class="select" data-dimension><option value="destination">도착지별</option><option value="region">권역별</option><option value="brand">브랜드별</option></select></label></div>
    <div data-summary></div><h3>배차 전체 목록</h3><div data-detail></div>
    <p class="small muted">같은 운송이 양쪽에 있으면 운영 배차를 우선합니다. 같은 날짜·차대번호·구간에서 세부 정보가 달라 대조가 필요한 참고 이력은 0대로 표시합니다. 유효 운송 대수는 배정·기사 섭외 필요·별도 확인의 합계입니다.</p>
    </div></section>`;
  const el=s=>view.querySelector(s),form=el('[data-dates]'),from=form.elements.from,to=form.elements.to;
  const historyInput=form.elements.history;
  if(supabaseMode()&&!workspaceProfile()?.stores?.includes('transportHistory')){
    historyInput.checked=false;historyInput.closest('label').hidden=true;
  }
  const results=el('[data-results]'),progress=el('[data-progress]'),search=el('[data-search]'),dimension=el('[data-dimension]');
  const region=el('[data-filter="region"]'),brandButtons=el('[data-brands]'),download=el('[data-download]');
  const selectedBrands=new Set();
  const widen=el('[data-widen]'),placeNames=el('[data-place-names]');
  from.value=date.slice(0,7)+'-01';to.value=date;
  let items=[],result=null,summaryPage=0,detailPage=0,exact='',period=null,request=0;
  function showBrandOptions(){
    const brands=new Set(selectedBrands);
    for(const item of items)brands.add(item.brand);
    brandButtons.innerHTML=['',...[...brands].sort(compare)].map(name=>
      '<button type="button" class="btn btn-sm" data-brand="'+esc(name)+'">'+esc(name||'전체 브랜드')+'</button>').join('');
  }
  function updateBrandSelection(){
    for(const button of brandButtons.children){
      const name=button.dataset.brand;
      button.setAttribute('aria-pressed',String(name?selectedBrands.has(name):!selectedBrands.size));
    }
  }
  const groupOrder=listOrder(),detailOrder=listOrder();
  function drawPages(){
    const dim=dimension.value, groups=result.groups[dim];
    const summary=groupOrder.rows(groups,g=>[g.name,...summaryValues(g)]).slice(summaryPage*25,(summaryPage+1)*25).map((g,i)=>'<tr><td><button class="btn btn-sm btn-ghost" data-group="'+groups.indexOf(g)+'">'+esc(g.name)+'</button></td>'+cells(summaryValues(g).map(nf))+'</tr>').join('');
    el('[data-summary]').innerHTML='<div class="bo-table"><table><thead><tr>'+headers([dimensions[dim],...summaryHeaders])+'</tr></thead><tbody>'+(summary||'<tr><td colspan="6">조건에 맞는 운송이 없습니다.</td></tr>')+'</tbody></table></div>'+pager(summaryPage,groups.length,25,'summary');
    groupOrder.bind(el('[data-summary]'),()=>{summaryPage=0;drawPages()});
    const page=detailOrder.rows(result.rows,detailValues).slice(detailPage*100,(detailPage+1)*100);
    el('[data-detail]').innerHTML='<div class="bo-table"><table><thead><tr>'+headers(detailHeaders)+'</tr></thead><tbody>'+page.map(i=>'<tr>'+cells(detailValues(i))+'</tr>').join('')+'</tbody></table></div>'+pager(detailPage,result.rows.length,100,'detail');
    detailOrder.bind(el('[data-detail]'),()=>{detailPage=0;drawPages()});
  }
  function filter(){
    if(!period)return;
    updateBrandSelection();
    result=summarizeReport(items,{region:region.value,brands:selectedBrands,search:search.value,exact});
    const terms=search.value.split(/[,，;；|\t\r\n]/).map(s=>s.trim()).filter(Boolean);
    const names=terms.map(s=>s.replace(/\s*전시장$/,'').trim()||s);
    widen.hidden=!terms.some((t,i)=>t!==names[i]);
    placeNames.textContent='지역명으로 넓혀 보기 · '+names.join(', ');
    placeNames.onclick=()=>{search.value=names.join(', ');exact='';filter();};
    summaryPage=0;detailPage=0;download.disabled=!result.rows.length;
    el('[data-focus]').innerHTML=exact?'<button class="btn btn-sm" data-clear>도착지 선택 해제 · '+esc(result.rows[0]?.destination||exact)+'</button>':'';
    el('[data-stats]').innerHTML=summaryValues(result.total).map((n,i)=>'<div>'+summaryHeaders[i]+'<strong>'+nf(n)+'</strong></div>').join('');
    drawPages();
  }
  const setOptions=(select,title,values)=>{const old=select.value;const choices=[...new Set(values)].sort(compare);select.innerHTML='<option value="">전체 '+title+'</option>'+choices.map(v=>'<option value="'+esc(v)+'">'+esc(v)+'</option>').join('');if(choices.includes(old))select.value=old;};
  async function load(){
    const start=from.value,end=to.value,id=++request,includeHistory=historyInput.checked;
    download.disabled=true;
    if(!validDate(start)||!validDate(end)||start>end){progress.textContent='시작일과 종료일을 확인하세요.';return;}
    progress.textContent='기간 내 배차와 도착지·권역 전환표를 확인하고 있습니다…';
    try{
      let masters={assignments:state.assignments,drivers:state.drivers};
      let rows,history=[],reviews={};
      if(supabaseMode()){
        await loadRegionMappings();
        if(id!==request||!view.isConnected)return;
        const snapshot=await retryWorkspaceRead(async()=>{
          const periodRows=await readServerPeriod(start,end,p=>{
            if(id===request)progress.textContent=(p.store==='dispatch'?'운영 배차 ':'참고 이력 ')+nf(p.loaded)+'행 조회 중…';
          },includeHistory?['dispatch','transportHistory']:['dispatch']);
          masters=await reportMasters(periodRows);
          return periodRows;
        },reason=>{if(id===request)progress.textContent=reason+' · 다시 조회 중…';});
        reviews=await loadDispatchReview(start,end);
        rows=snapshot.records.dispatch;
        history=snapshot.records.transportHistory||[];
      }else {
        const inPeriod=r=>r.date>=start&&r.date<=end;
        rows=state.dispatch.filter(inPeriod);
        if(includeHistory)history=(state.transportHistory||[]).filter(inPeriod);
      }
      if(id!==request||!view.isConnected)return;
      const displayParty=await readOrderNames(workspaceProfile(),workspaceRpc);
      if(id!==request||!view.isConnected)return;
      items=reportRows(rows,masters.assignments,masters.drivers,history,reviews);
      for(const item of items)item.partyLabel=displayParty(item.row.customer);
      period={start,end,includeHistory};exact='';
      setOptions(region,'권역',items.map(r=>r.region));showBrandOptions();
      const skipped=rows.length+history.length-items.length;
      results.hidden=false;progress.textContent=start+' ~ '+end+' · 운영 배차 '+nf(rows.length)+'행'+(includeHistory?' · 참고 이력 '+nf(history.length)+'행 · 운영과 중복 제외 '+nf(skipped)+'행':'')+' 조회 완료 '+reviewNotice(reviews);filter();
    }catch(error){if(id===request){download.disabled=!result?.rows.length;progress.textContent=(error.code==='40001'?'조회 중 원장이 계속 갱신되고 있습니다. 잠시 후 기간 조회를 다시 눌러주세요.':'조회하지 못했습니다. '+error.message)+(period?' · 직전 조회 결과 '+period.start+' ~ '+period.end+' 표시 중':'');}}
  }
  form.onsubmit=e=>{e.preventDefault();load();};
  form.oninput=()=>{request++;download.disabled=true;progress.textContent='기간 조회를 눌러 변경한 기간을 확인하세요.'+(period?' · 현재 표는 '+period.start+' ~ '+period.end+' 기준':'');};
  region.onchange=filter;
  search.oninput=()=>{exact='';filter();};
  dimension.onchange=()=>{summaryPage=0;drawPages();};
  results.onclick=e=>{
    const b=e.target.closest('button');if(!b||!result)return;
    if(b.hasAttribute('data-brand')){
      const name=b.dataset.brand;
      if(!name)selectedBrands.clear();
      else if(selectedBrands.has(name))selectedBrands.delete(name);
      else selectedBrands.add(name);
      filter();
    }
    if(b.hasAttribute('data-reset')){region.value='';selectedBrands.clear();search.value='';exact='';filter();}
    if(b.hasAttribute('data-clear')){exact='';filter();}
    if(b.hasAttribute('data-group')){
      const dim=dimension.value,g=result.groups[dim][Number(b.dataset.group)];
      if(dim==='destination')exact=g.key;
      else if(dim==='region')region.value=g.name;
      else {selectedBrands.clear();selectedBrands.add(g.name);}
      filter();
    }
    if(b.dataset.page){const [kind,dir]=b.dataset.page.split('-');const step=dir==='next'?1:-1;if(kind==='summary')summaryPage+=step;else detailPage+=step;drawPages();}
    if(b===download)exportXlsx(periodSheets(result,period.start,period.end,{'자료 범위':period.includeHistory?'운영 배차 + 과거 참고 이력':'운영 배차','권역':region.value||'전체','브랜드':[...selectedBrands].sort(compare).join(', ')||'전체','도착지 검색':search.value||'전체','선택 도착지':exact?(result.rows[0]?.destination||exact):'전체'}),'기간별_운송현황_'+period.start+'_'+period.end+'.xlsx');
  };
  return load();
}
