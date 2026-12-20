import {listOrder} from './column-order.js';
import {directoryCompare,directoryOrder} from '../core/directory-sort.js';
import {directoryKey,directoryDrivers,primaryDriverId} from '../core/driver-directory.js';
import {workspaceRpc} from '../core/supabase-session.js';
import {referencePeriod} from '../core/supabase-cloud.js';
import {showEmptySaleRates} from './rate-table.js';
import {canRegisterParty as validParty,indexParties,displayBillingCustomer,orderCustomer,saleGroupKey,groupSaleSummary} from '../core/billing-names.js';
import {esc,nf} from '../core/utils.js';
import {fleetClass,refreshFleetClasses} from '../core/fleet.js';
import {fleetPairs,types} from '../core/fixed-rotation.js';
import {dispatchMemo} from '../core/dispatch-metrics.js';
import {loadClosingStatus} from '../core/closing-status.js';

const text=v=>String(v??'').trim();
const norm=v=>text(v).replace(/\s/g,'');
const excluded=new Set(['cancelled','canceled','notshipped','support','postponed','취소','미출고','지원']);
export function eligible(r,from,to){
  const units=r.count==null||r.count===''?'1':String(r.count);
  return r.date>=from&&r.date<=to&&!r.archivedAt&&!r.duplicateOf&&!excluded.has(r.status)
    &&!['취소','미출고','지원','배차 연기'].includes(text(r.driver))&&text(r.vin)!=='지원'&&text(r.model)!=='지원'
    &&dispatchMemo(r.driver)!=='배차 연기'&&!text(r.note).startsWith('[배차 연기]')&&/^[1-9]\d*$/.test(units);
}

export function closingGroups(state,flags,from,to,side,nameOf=orderCustomer){
  const buckets=new Map(),names=new Map(),plans=new Map(),byId=new Map();
  if(side==='purchase'){
    for(const d of directoryDrivers(state.drivers)){
      const keys=new Set([d.name,...(d.aliases||[])].map(directoryKey).filter(Boolean));
      byId.set(d.id,keys);
      for(const n of keys)names.set(n,names.has(n)?null:d.id);
    }
    for(const p of state.assignments){
      if(p.status!=='confirmed'||p.date<from||p.date>to)continue;
      for(const id of p.orderIds||[]){const key=p.date+'|'+id;plans.set(key,plans.has(key)?null:p);}
    }
  }
  for(const r of state.dispatch){
    if(!eligible(r,from,to))continue;
    let key;
    if(side==='purchase'){
      const planKey=r.date+'|'+r.id,p=plans.get(planKey);
      if(p===null)continue;
      const id=primaryDriverId(p?p.driverId:r.driverId),name=directoryKey(p?p.driverName:r.driver);
      key=id?byId.has(id)&&(!name||byId.get(id).has(name))&&id:names.get(name);
      if(!key)continue;
    }else key=saleGroupKey(r.date,nameOf(r.customer));
    const b=buckets.get(key)||{day:r.date,customer:side==='sale'?nameOf(r.customer):text(r.customer),total:0,closed:0};
    b.total++;
    if(flags.get(r.id)?.[side]){
      b.closed++;
      if(side==='sale')(b.orders??=[]).push(r);
    }
    buckets.set(key,b);
  }
  return buckets;
}

export function bindClosingOverview(host,{state,side,period,selectDriver,selected,sourceChoices=()=>{},chooseParty,promote}){
  let epoch=0,counts=null,fixed=[],problem='',onlyOpen=false,resolveParty=null,page=0;
  host.innerHTML=side==='purchase'?
    '<div class="row-between"><h3>고정 기사</h3><label><input type="checkbox" data-hide> 마감 완료 숨기기</label></div><p class="small muted">기사명 가나다순 · 선택 기간 기준</p><div data-summary></div>':
    '<div data-empty-rates></div><h3>운송일·거래처별 매출 마감 현황</h3><div class="form-grid"><label>운송일 <select class="select" data-day></select></label><label>거래처 <select class="select" data-customer></select></label></div><div data-summary></div>';
  const box=host.querySelector('[data-summary]'),customer=host.querySelector('[data-customer]'),day=host.querySelector('[data-day]');
  if(side==='purchase')host.querySelector('[data-hide]').onchange=e=>{onlyOpen=e.target.checked;draw();};
  else customer.onchange=day.onchange=()=>{page=0;draw();};
  let saleRows=null;
  function nameOf(raw){
    const name=resolveParty?.(raw);
    return !name||['미등록','연결 중복 확인','원본 표기 확인'].includes(name)?orderCustomer(raw):name;
  }
  function regroup(){
    if(!saleRows||!customer)return;
    counts=groupSaleSummary(saleRows,nameOf);
    sourceChoices([...new Set(saleRows.map(g=>orderCustomer(g.customer)))]);
    const previous=customer.value;
    customer.innerHTML='<option value="">전체 거래처</option>'+[...new Set([...counts.values()].map(r=>displayBillingCustomer(r.customer)))].sort((a,b)=>a.localeCompare(b,'ko')).map(n=>'<option value="'+esc(JSON.stringify(n))+'">'+esc(n||'거래처 미입력')+'</option>').join('');
    if([...customer.options].some(o=>o.value===previous))customer.value=previous;
  }
  const mapping=document.createElement('details');
  if(side==='sale')box.before(mapping);
  function showMapping(){
    if(side!=='sale'||!counts||!resolveParty){mapping.hidden=true;return;}
    const pending=new Map();
    for(const r of counts.values()){const reason=resolveParty(r.customer);if(['미등록','연결 중복 확인','원본 표기 확인'].includes(reason)){const key=r.customer;pending.set(key,(pending.get(key)||0)+r.total);}}
    const pairs=directoryOrder([...pending],row=>row[0]);
    mapping.hidden=false;mapping.innerHTML='<summary>거래처 연결 확인 · '+nf(pairs.length)+'개 표기 / '+nf(pairs.reduce((n,r)=>n+r[1],0))+'건</summary><p><a href="#/sale-parties?tab=link" class="btn">거래처 연결 열기</a> 미청구·회송 등은 별도 확인하세요.</p>'+pairs.map(([name,count])=>'<p>'+esc(name||'거래처 미입력')+' · '+nf(count)+'건 · '+esc(resolveParty(name))+'</p>').join('');
  }
  box.onclick=async e=>{
    const btn=e.target.closest('button');if(!btn)return;
    if(btn.hasAttribute('data-target-party')){chooseParty?.(btn.dataset.targetParty);return;}
    if(btn.hasAttribute('data-promote')){btn.disabled=true;try{await promote(btn.dataset.promote);}finally{btn.disabled=false;}return;}
    if(btn.hasAttribute('data-driver'))selectDriver(btn.dataset.driver);
    if(btn.hasAttribute('data-step')){page+=Number(btn.dataset.step);draw();}
    if(btn.hasAttribute('data-sales')){
      const b=counts?.get(btn.dataset.sales);if(!b)return;
      const target=box.querySelector('[data-closed-lines]'),key=epoch;
      if(!b.orders){try{
        target.textContent='선택 일자의 마감 차량 조회 중…';
        const [period,flags]=await Promise.all([referencePeriod(b.day,b.day,undefined,['dispatch']),loadClosingStatus(b.day,b.day)]);
        if(!target.isConnected||epoch!==key)return;
        b.orders=closingGroups({dispatch:period.records.dispatch},flags,b.day,b.day,'sale',nameOf).get(btn.dataset.sales)?.orders||[];
        if(b.orders.length!==b.closed){target.textContent='마감 건수가 변경됐습니다. 기간을 다시 조회하세요.';delete b.orders;return;}
      }catch{if(target.isConnected)target.textContent='차량 상세 조회 지연 · 건수 버튼을 눌러 다시 확인하세요.';return;}}
      target.innerHTML='<h4>'+esc(b.day)+' · '+esc(b.customer||'거래처 미입력')+' 마감 '+nf(b.closed)+'건</h4><div class="closing-scroll"><table class="data"><thead><tr><th>차대번호</th><th>차종</th><th>기사</th><th>출발지</th><th>도착지</th></tr></thead><tbody>'+b.orders.map(r=>'<tr>'+[r.vin,r.model,r.driver,r.origin,r.destination].map(v=>'<td>'+esc(v||'—')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
    }
  };
  const columnOrder=listOrder();
  function draw(){
    showMapping();
    if(side==='sale'){
      if(!counts){box.textContent=problem||'기간 마감 현황 조회 중…';return;}
      const rows=[...counts.values()].filter(r=>(!day.value||day.value===r.day)&&(!customer.value||customer.value===JSON.stringify(displayBillingCustomer(r.customer))))
        .sort((a,b)=>b.day.localeCompare(a.day)||directoryCompare(a.customer,b.customer));
      const totals=rows.reduce((a,r)=>[a[0]+r.total,a[1]+r.closed],[0,0]);
      if(!resolveParty){box.textContent='등록 매출처와 기간 운송을 대조하고 있습니다…';return;}
      const matched=rows.reduce((sum,row)=>sum+(['미등록','연결 중복 확인','원본 표기 확인'].includes(resolveParty(row.customer))?0:row.total),0);
      const cells=r=>'<tr><td>'+esc(r.day)+'</td><td>'+esc(displayBillingCustomer(r.customer)||'거래처 미입력')+'</td><td>'+(resolveParty(r.customer)==='미등록'&&validParty(r.customer)&&promote?'<button class="btn btn-sm" data-promote="'+esc(r.customer)+'">거래처 연결</button>':chooseParty&&resolveParty(r.customer)===r.customer?'<button class="btn btn-sm" data-target-party="'+esc(r.customer)+'">정산 입력</button>':esc(resolveParty(r.customer)===r.customer?'연결 완료':resolveParty(r.customer)))+'</td><td>'+nf(r.total)+'</td><td>'+(r.closed?'<button class="btn btn-sm" data-sales="'+esc(saleGroupKey(r.day,r.customer))+'">'+nf(r.closed)+'건 보기</button>':'0')+'</td><td>'+nf(r.total-r.closed)+'</td></tr>';
      const pages=Math.ceil(rows.length/50);page=Math.max(0,Math.min(page,pages-1));
      box.innerHTML='<p>전체 '+nf(totals[0])+'건 · 매출처 연결 '+nf(matched)+'건 · 연결 확인 필요 '+nf(totals[0]-matched)+'건 · 마감 '+nf(totals[1])+'건 · 미마감 '+nf(totals[0]-totals[1])+'건</p><div class="closing-scroll"><table class="data"><thead><tr><th>운송일</th><th>거래처</th><th>매출처 연결</th><th>전체</th><th>마감</th><th>미마감</th></tr></thead><tbody>'+columnOrder.rows(rows,r=>[r.day,displayBillingCustomer(r.customer),resolveParty(r.customer)===r.customer?"연결 완료":resolveParty(r.customer),r.total,r.closed,r.total-r.closed]).slice(page*50,(page+1)*50).map(cells).join('')+'</tbody></table></div>'+(rows.length?'':'<p>선택한 기간에 해당 운송이 없습니다.</p>')+(pages>1?'<p><button class="btn" data-step="-1" '+(!page?'disabled':'')+'>이전</button> '+(page+1)+' / '+pages+' <button class="btn" data-step="1" '+(page+1===pages?'disabled':'')+'>다음</button></p>':'')+'<div data-closed-lines></div>';columnOrder.bind(box,()=>{page=0;draw();});
  return;
    }
    const html=directoryOrder(fixed,x=>x.d.name,x=>x.plate).map(({d,type,classification,plate})=>{
      const b=counts?.get(d.id)||{total:0,closed:0},done=b.total>0&&b.closed===b.total;
      if(onlyOpen&&counts&&done)return '';
      const label=!counts?'상태 확인 중':!b.total?'운송 없음':done?'마감 완료':b.closed?'부분 마감':'미마감';
      return '<button type="button" class="closing-driver" data-driver="'+esc(d.id)+'" aria-pressed="'+(selected()===d.id)+'"><span><b>'+esc(d.name)+'</b> · '+esc(type)+'<small>'+esc(classification)+' · '+esc(plate||'번호 미등록')+'</small></span><span class="badge '+(counts&&done?'green':counts&&b.total?'amber':'')+'">'+(problem&&!counts?'상태 미확인':label)+(counts&&b.total?' '+nf(b.closed)+'/'+nf(b.total):'')+'</span></button>';
    }).join('');
    box.innerHTML=(problem?'<p role="status">'+esc(problem)+'</p>':'')+(html||'<p>표시할 고정 기사가 없습니다.</p>');
  }
  async function refresh(){
    const seq=++epoch;counts=null;saleRows=null;problem='';page=0;draw();
    try{
      const {p_from,p_to}=period();
      if(side==='purchase'&&!fixed.length){
        await refreshFleetClasses();if(seq!==epoch||!host.isConnected)return;
        const pairs=fleetPairs(state.drivers,state.equipment);
        fixed=directoryDrivers(state.drivers).flatMap(d=>{
          const cl=fleetClass(d,state.equipment,state.settings.fleet),p=pairs.get(d.id);
          return ['A','B','CF'].includes(cl.code)?[{d,type:p?.type||'차종 확인',classification:cl.label,plate:cl.plate,capacity:Number(p?.eq.capacity)||0}]:[];
        }).sort((a,b)=>types.indexOf(a.type)-types.indexOf(b.type)||b.capacity-a.capacity||a.classification.localeCompare(b.classification,'ko')||a.d.name.localeCompare(b.d.name,'ko'));
        draw();
      }
      if(side==='sale'){
        const started=performance.now();
        host.querySelector('[data-empty-rates]').replaceChildren();
        box.textContent='1/2 · 일자별 서버 집계 중 (예상 1~12초)';
        const {groups,missing}=await workspaceRpc('mm_sale_overview_ui',{p_from,p_to});
        if(seq!==epoch||!host.isConnected)return;
        if(!chooseParty)void showEmptySaleRates(host.querySelector('[data-empty-rates]'),p_from,p_to,missing);
        box.textContent='2/2 · 거래처별 표시 준비 중';
        saleRows=groups;regroup();
        host.setAttribute('aria-label','서버 집계 완료 · '+Math.ceil((performance.now()-started)/1000)+'초');
      }else{
        const groups=await workspaceRpc('tms_purchase_overview',{p_from,p_to});
        if(seq!==epoch||!host.isConnected)return;
        counts=new Map(groups.map(row=>[row.driver_id,row]));
      }
      if(customer){
        const prevDay=day.value;
        day.innerHTML='<option value="">전체 일자</option>'+[...new Set([...counts.values()].map(r=>r.day))].sort().reverse().map(d=>'<option>'+esc(d)+'</option>').join('');
        if([...day.options].some(o=>o.value===prevDay))day.value=prevDay;

      }
    }catch(e){if(seq!==epoch)return;problem=e.message;}
    draw();
  }
  return {refresh,draw,setParties(parties){resolveParty=indexParties(parties);regroup();draw();}};
}
