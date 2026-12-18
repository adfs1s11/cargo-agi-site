import {listOrder} from './column-order.js';
import {bindTripDesk,channelNames} from './driver-trips-desk.js';
import {state} from '../core/data.js';
import {readServerPeriod} from '../core/supabase-cloud.js';
import {supabaseMode} from '../core/supabase-session.js';
import {periodView} from '../core/operating-status.js';
import {productHistoryBrand} from '../core/brand-policy.js';
import {dispatchChanges} from '../core/dispatch-changes.js';
import {assignedDriver,dispatchStatus} from '../core/dispatch-metrics.js';
import {esc,todayStr} from '../core/utils.js';

const audiences={customer:'고객',sales:'영업사원',office:'영업소'};
const stages={assigned:'차량 배정',departed:'배송 출발',change:'일정 변경·연기',cancel:'운송 취소'};
const policies={
  direct:['고객 직접 인도','customer','계약 고객의 연락처와 실제 인수 장소를 대조하세요.'],
  showroom:['딜러·전시장 인도','sales','해당 브랜드·딜러·전시장의 담당 영업사원을 확인하세요.'],
  depot:['영업소·보관소 입고','office','같은 딜러라도 도착지별 입고 담당자가 다를 수 있습니다.'],
  carrier:['외부 용차 위탁','office','업체 배정 후 실제 운행 기사가 확인되어야 차량 배정을 안내할 수 있습니다.'],
};
const options=(pairs)=>Object.entries(pairs).map(([v,k])=>'<option value="'+esc(v)+'">'+esc(k)+'</option>').join('');
const mobile=v=>/^01[016789]\d{7,8}$/.test(String(v||'').replace(/[- ()]/g,''));
export function reviewNotice(group,stage,audience,departed=false){
  const r=group.row,status=dispatchStatus(r),changes=dispatchChanges(r);
  let reason='';
  if(r.archivedAt||r.duplicateOf||['support','notshipped'].includes(status))return null;
  if(group.kind==='held')reason=group.reason||'배차 자료 확인';
  else if(stage==='cancel'&&status!=='cancelled')return null;
  else if(status==='cancelled'&&stage!=='cancel')return null;
  else if(stage==='change'&&!changes.dateChanged&&group.reason!=='배차 연기')return null;
  else if(stage==='assigned'||stage==='departed'){
    if(changes.dateChanged||r.manualAssignmentClearedAt||String(r.note||'').trim().startsWith('[배차 연기]'))reason='변경 후 배정 재확인';
    else if(group.kind!=='assigned'||!assignedDriver(r))reason=group.reason||'실기사 배정 확인';
    else if(stage==='departed'&&!departed)reason='실제 출발 확인 필요';
  }
  const phone=audience==='customer'?r.customerPhone:audience==='sales'?r.salespersonPhone:r.salesOfficePhone;
  if(productHistoryBrand(r)==='TESLA')reason='테슬라 자체 시스템 안내';
  if(!reason&&!mobile(phone))reason=audiences[audience]+' 휴대폰 확인 필요';
  const masked=mobile(phone)?'끝 '+String(phone).replace(/\D/g,'').slice(-4):'미확인';
  const lines={assigned:'배송 차량이 배정되었습니다.',departed:'배송 차량이 출발했습니다.',change:'운송 일정이 변경되어 안내드립니다. 확정 일정은 담당자가 다시 안내드리겠습니다.',cancel:'해당 운송이 취소되었습니다.'};
  const draft=['[엠앤엠통운] '+lines[stage],r.model,r.vin?'차대번호 끝 '+String(r.vin).slice(-6):'',r.destination?'도착지 '+r.destination:'',stage==='assigned'?'배차일 '+r.date:''].filter(Boolean).join('\n');
  return {reason,masked,draft,brand:productHistoryBrand(r),row:r};
}

export function renderDeliverySms(view){
  view.innerHTML='<div class="card card-pad"><section data-trip-desk></section><h3>배송 문자 안내</h3><p>수입차 배차 원장에서 안내 대상과 보류 사유를 확인하고 문안을 미리 봅니다. KGM은 전용 배차판의 실제 운송 상태와 등록 수신처를 사용합니다.</p><div class="row layout-gap-12px-b02502"><a class="btn btn-ghost" href="#/kgm-notify">KGM 배차·출발 안내 열기</a><a class="btn btn-primary" href="#/customer-share?tab=showrooms">전시장 담당자·문자 발송</a></div><div class="form-grid layout-margin-16px-0-8e48ce"><label>운송일<input class="input" type="date" data-day></label><label>브랜드<select class="select" data-brand></select></label><label>운송 환경<select class="select" data-env>'+options(Object.fromEntries(Object.entries(policies).map(([k,v])=>[k,v[0]])))+'</select></label><label>수신 대상<select class="select" data-role>'+options(audiences)+'</select></label><label>안내 시점<select class="select" data-stage>'+options(stages)+'</select></label><label>조회 구분<select class="select" data-filter>'+options({all:'전체',ready:'문안 검토 가능',held:'확인 필요'})+'</select></label></div><p data-guide class="small muted"></p><p data-count role="status"></p><div class="table-wrap" data-results></div><div class="row layout-gap-12px-d5a33b"><button class="btn btn-ghost" data-prev>이전</button><span data-page></span><button class="btn btn-ghost" data-next>다음</button></div></div>';
  const el=k=>view.querySelector('[data-'+k+']');
  let groups=[],page=0,dayStatus='',request;
  const retry=document.createElement('button');
  retry.className='btn';retry.textContent='다시 조회';retry.hidden=true;
  el('count').after(retry);retry.onclick=loadDay;
  el('day').value=state.workdate||todayStr();
  const desk=bindTripDesk(el('trip-desk'),{state,day:()=>el('day').value,redraw:()=>draw()});
  async function loadDay(){desk.reset();
    const day=el('day').value;
    request?.abort();
    const current=request=new AbortController();
    dayStatus=day?'선택한 운송일의 배차를 조회하고 있습니다…':'운송일을 선택하세요.';
    groups=[];page=0;retry.hidden=true;draw();
    if(!day)return;
    try{
     const data=supabaseMode()?{drivers:state.drivers,assignments:state.assignments,dispatch:(await readServerPeriod(day,day,undefined,['dispatch'],undefined,current.signal)).records.dispatch}:state;
     if(current.signal.aborted||!view.isConnected)return;
     groups=[...periodView(data,day,day).ledger.groups.values()];
    }catch(error){
     if(current.signal.aborted||!view.isConnected)return;
     dayStatus='배차를 확인하지 못했습니다. '+error.message;retry.hidden=false;draw();return;
    }
    dayStatus='';
    const previous=el('brand').value,brands=[...new Set(groups.map(g=>productHistoryBrand(g.row)))].sort((a,b)=>a.localeCompare(b,'ko'));
    el('brand').innerHTML='<option value="">전체 브랜드</option>'+options(Object.fromEntries(brands.map(b=>[b,b])));
    if(brands.includes(previous))el('brand').value=previous;
    page=0;draw();
  }
  const columnOrder=listOrder();
  function draw(){
    if(dayStatus){el('count').textContent=dayStatus;el('results').replaceChildren();el('page').textContent='';el('prev').disabled=el('next').disabled=true;return;}
    const role=el('role').value,stage=el('stage').value,brand=el('brand').value;
    const all=groups.filter(g=>!brand||productHistoryBrand(g.row)===brand).map(g=>reviewNotice(g,stage,role,desk.departed(g.row))).filter(Boolean).map(x=>{const channel=desk.channel(x.row);return x.brand==='TESLA'||channel==='sms'?x:{...x,reason:channelNames[channel]+' · 문자 안내 대상 제외'};});
    const ready=all.filter(x=>!x.reason).length,filter=el('filter').value;
    const rows=all.filter(x=>filter==='all'||(filter==='held')===Boolean(x.reason));
    const pages=Math.max(1,Math.ceil(rows.length/40)); page=Math.min(page,pages-1);
    el('guide').textContent=policies[el('env').value][2]+' 운송 환경은 수신 대상 선택을 돕습니다. 하차 담당자나 기사 번호를 다른 수신자의 번호로 대신 사용하지 않습니다.';
    el('count').textContent='문안 검토 가능 '+ready+'건 · 확인 필요 '+(all.length-ready)+'건';
    el('results').innerHTML='<table class="data-table"><thead><tr><th>브랜드·차종</th><th>거래처·도착지</th><th>수신처</th><th>확인 결과·문안</th></tr></thead><tbody>'+columnOrder.rows(rows,x=>[x.brand+' '+x.row.model,x.row.customer+' '+x.row.destination,x.masked,x.reason||'문안 미리보기']).slice(page*40,page*40+40).map(x=>'<tr><td>'+esc(x.brand)+' · '+esc(x.row.model||'')+'</td><td>'+esc(x.row.customer||'')+' · '+esc(x.row.destination||'')+'</td><td>'+esc(audiences[role])+' · '+esc(x.masked)+'</td><td>'+(x.reason?esc(x.reason):'<details><summary>문안 미리보기</summary><p data-ui-layout="layout-white-space-pre-line-b8057f">'+esc(x.draft)+'</p></details>')+'</td></tr>').join('')+(!rows.length?'<tr><td colspan="4">이 조건에 해당하는 운송이 없습니다.</td></tr>':'')+'</tbody></table>';
    columnOrder.bind(el('results'),()=>{page=0;draw();});
  el('prev').disabled=page===0;el('next').disabled=page+1>=pages;el('page').textContent=(page+1)+' / '+pages;
  }
  el('env').onchange=()=>{el('role').value=policies[el('env').value][1];page=0;draw();};
  for(const k of ['role','stage','filter','brand'])el(k).onchange=()=>{page=0;draw();};
  el('day').onchange=loadDay;el('prev').onclick=()=>{page--;draw();};el('next').onclick=()=>{page++;draw();};
  loadDay();
}
