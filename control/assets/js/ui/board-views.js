import {mountTripGroups} from './board-trip-groups.js';
import {loadRegionMappings} from '../core/destination-regions-store.js';

import {state} from '../core/data.js';
import {esc,nf,norm,todayStr} from '../core/utils.js';
import {validDate} from '../core/schedule.js';
import {dashboardDay,displayedWorkspaceBasis} from '../core/supabase-cloud.js';
import {workspaceProfile,supabaseMode} from '../core/supabase-session.js';
import {canOpenPage} from '../core/workspace-access.js';
import {activeTransport,crewAudit} from '../core/crew-set.js';
import {mergePerformanceRows} from '../core/transport-performance.js';
import {refreshFleetClasses,fleetClass} from '../core/fleet.js';
import {availableVehicles,referenceFor} from './route-packing.js';

const modes={list:'배차 리스트',period:'운송 이력 조회',groups:'편성 묶음',available:'가용 기사·장비'};
function link(key,date){
  const params=new URLSearchParams({date});
  if(key!=='list')params.set('view',key);
  else if(supabaseMode())params.set('view','manage');
  return '#/board?'+params;
}
const style=`<style>
.board-tabs{display:flex;flex-wrap:wrap;gap:5px;padding:5px;background:#eaf0f6;border-radius:12px;margin:0 0 16px}
.board-tabs a{flex:1;text-align:center;text-decoration:none;padding:12px 6px;color:#304359;font-weight:700;border-radius:8px}
.board-tabs a[aria-current]{background:#174c78;color:white}
.board-ops{display:grid;gap:14px}.board-ops h2,.board-ops h3{margin:0}.bo-tools,.bo-stats{display:flex;gap:12px;flex-wrap:wrap;align-items:center}
.bo-tools label{display:grid;gap:4px;font-weight:650}.bo-stats{align-items:stretch;margin:12px 0}
.bo-stats>div{background:#f0f5fa;color:#263f56;min-width:100px;padding:10px 16px;border-radius:8px}
.bo-stats strong{display:block;font-size:1.45rem}.bo-stats>div:first-child{background:#e4f3eb;color:#165235}
.bo-table{overflow:auto}.bo-table table{width:100%;border-collapse:collapse}.bo-table td,.bo-table th{text-align:left;padding:9px 12px;border-bottom:1px solid #dce4ec}.bo-table th{white-space:nowrap}
.bo-group{border:1px solid #cdd9e4;border-radius:9px;margin:8px 0}.bo-group summary{cursor:pointer;padding:12px;font-weight:650}.bo-group summary span{margin-right:10px}.bo-route{display:block;color:#46586a;margin:5px 0 0 14px;font-weight:500}.bo-group p{margin:0;padding:0 12px 10px}
.bo-driver{border:1px solid #acbed1;border-radius:9px;margin:0 0 12px;background:#fff}
.bo-crew-heading{display:flex;align-items:baseline;gap:4px 10px;flex-wrap:wrap;border-radius:8px 8px 0 0;padding:6px 10px;background:#dceaf6;color:#193a59;overflow-wrap:anywhere}
.bo-driver:nth-child(even)>.bo-crew-heading{background:#e9e6f2;color:#403751}
.bo-crew-heading h3{font-size:1.1rem;font-weight:800}.bo-crew-heading h3 span{font-size:.93rem;margin-left:5px;font-weight:650}
.bo-crew-grade,.bo-crew-heading small,.bo-crew-heading .bo-type{font-size:.81rem}.bo-crew-heading small{margin-left:auto}
.bo-facet{margin:10px 0;display:flex;gap:10px;align-items:baseline;flex-wrap:wrap}.bo-facet>b{min-width:6em}.bo-facet>div{display:flex;gap:5px;flex-wrap:wrap}
.bo-facet .btn{min-height:36px}.bo-facet button[aria-pressed="true"]{background:#174c78;color:white}.bo-tags{font-size:.86em;color:#425c70}
.bo-trip-layout{container-type:inline-size;min-width:0}
.bo-trip-grid{--trip-fit:1;display:grid;grid-template-columns:repeat(min(var(--trip-limit,6),var(--trip-fit)),minmax(0,1fr));gap:6px;align-items:start;padding:6px}
@container(min-width:480px){.bo-trip-grid{--trip-fit:2}}
@container(min-width:730px){.bo-trip-grid{--trip-fit:3}}
@container(min-width:980px){.bo-trip-grid{--trip-fit:4}}
@container(min-width:1230px){.bo-trip-grid{--trip-fit:5}}
@container(min-width:1480px){.bo-trip-grid{--trip-fit:6}}
.bo-driver,.bo-trip-card,.bo-facet [data-dim="structure"]{--eq-ink:#526273;--eq-tint:#eef1f4}
:is([data-equipment="풀트레일러"],.bo-facet [data-key="풀트레일러"]){--eq-ink:#214f9c;--eq-tint:#eaf2ff}
:is([data-equipment="세미트레일러"],.bo-facet [data-key="세미트레일러"]){--eq-ink:#69449b;--eq-tint:#f2edfa}
:is([data-equipment="대형트럭"],.bo-facet [data-key="대형트럭"]){--eq-ink:#885015;--eq-tint:#fff2df}
:is([data-equipment="중형트럭"],.bo-facet [data-key="중형트럭"]){--eq-ink:#006759;--eq-tint:#e4f5ef}
:is([data-equipment="세이프티로더"],.bo-facet [data-key="세이프티로더"]){--eq-ink:#98364f;--eq-tint:#fbeef2}
.bo-facet [data-dim="structure"]:not([data-key=""])::before{content:"";display:inline-block;width:.7em;height:.7em;margin-right:4px;background:var(--eq-ink);border:1px solid white;border-radius:50%}
.bo-trip-card{min-width:0;overflow-wrap:anywhere;border:1px solid #cdd9e4;border-top:4px solid var(--eq-ink);border-radius:8px;background:white}
.bo-trip-card .bo-group{margin:0;border:0}.bo-trip-card summary{padding:8px 10px}.bo-trip-card summary:focus-visible{outline:2px solid #17538f;outline-offset:-2px}
.bo-trip-card .bo-group summary span{margin-right:5px}.bo-vehicle,.bo-trip-card .bo-route{display:block;margin:5px 0 0;color:#344a5a;font-size:.83rem}
.bo-type{display:inline-block;color:var(--eq-ink);background:var(--eq-tint);padding:1px 6px;border-radius:4px}
.bo-trip-card .bo-group p{padding:6px 10px;border-top:1px solid #e2e8ef;font-size:.85rem}
@media(max-width:600px){.board-tabs a{font-size:14px}.bo-table td,.bo-table th{padding:8px}.bo-stats{gap:6px}.bo-stats>div{min-width:80px;padding:8px}.bo-tools{gap:7px}}
</style>`;
const stat=(label,value)=>`<div>${esc(label)}<strong>${nf(value)}</strong></div>`;
const options=items=>items.map(([k,v])=>`<option value="${esc(k)}">${esc(v)}</option>`).join('');
const canPlan=()=>!supabaseMode()||canOpenPage(workspaceProfile()?.role,'formation');


export function dayGroups(date,rows,drivers,assignments){
  const plans=assignments.filter(p=>p.date===date);
  const merged=mergePerformanceRows({dispatch:rows.filter(r=>r.date===date&&activeTransport(r)),drivers,assignments:plans});
  const audit=crewAudit(merged.rows,merged.resolve),groups=new Map();
  let review=merged.held.length;
  for(const item of audit.items){
    if(item.kind!=='ready'){if(['partial','conflict'].includes(item.kind))review++;continue;}
    const r=item.row;
    if(!groups.has(item.trip)){
      const owner=merged.resolve(r);
      groups.set(item.trip,{owner:owner.key,driver:owner.name,plate:r.vehicleNo,turn:Number(r.turn),orders:[]});
    }
    groups.get(item.trip).orders.push(r);
  }
  const confirmed=new Map(plans.filter(p=>p.status==='confirmed'&&p.formation).map(p=>[p.id,p]));
  const trips=[...groups.values()].map(g=>{
    const p=confirmed.get(g.orders[0].performancePlanId);
    const complete=p&&p.orderIds?.length===g.orders.length&&g.orders.every(r=>r.performancePlanId===p.id);
    const valid=g.orders.every(r=>Number.isInteger(+r.count)&&+r.count>0);
    return {...g,stage:complete?'편성 확정':'원장 배정',count:valid?g.orders.reduce((n,r)=>n+Number(r.count),0):null};
  });
  return {trips,review,drafts:plans.filter(p=>p.status==='draft')};
}
function showCrews(host,date,vehicles,reference){
  const all=vehicles.map(v=>{
    const cls=fleetClass(v.driver,state.equipment,state.settings.fleet),fixed=v.ref||['A','CF'].includes(cls.code);
    return {...v,fixed:!!fixed,label:[cls.label,v.ref?'수도권 순번표':''].filter(Boolean).join(' · '),reason:v.block||(!v.capacity?'적재 한도 확인':'')};
  }).sort((a,b)=>Number(!!a.reason)-Number(!!b.reason)||Number(b.fixed)-Number(a.fixed)||a.driver.name.localeCompare(b.driver.name,'ko'));
  const ready=all.filter(v=>!v.reason);
  host.innerHTML=`<div class="bo-stats">${stat('가용 고정장비',ready.filter(v=>v.fixed).length)}${stat('전체 가용 세트',ready.length)}${stat('전체 가용 세트 1회씩 적재 시(대)',ready.reduce((n,v)=>n+v.capacity,0))}</div>
  <div class="bo-tools"><label>장비 구분<select class="select" data-scope>${options([['fixed','고정장비'],['all','전체 장비']])}</select></label>
  <label>가용 상태<select class="select" data-status>${options([['ready','가용'],['blocked','보류·운행 불가'],['all','전체 상태']])}</select></label>
  <label>기사·차량 검색<input type="search" class="input" data-find></label>
  <a class="btn btn-primary" href="#/formation?tab=packing&date=${date}">동선으로 편성</a></div><p>고정장비 기준은 용차A, 용차C 고정, 해당 월 수도권 순번표 등재 장비입니다. ${esc(reference.message)}</p>
  <p class="muted">수입차·KGM·포워딩 배정 기준입니다. 실제 출발 전 상용트럭 일정과 앞 회전의 복귀 시간을 확인하세요.</p>
  <p role="status"></p><div class="bo-table"><table><thead><tr>${['기사 / 차량','장비 구분','적재 한도','비어 있는 회전','가용 상태'].map(t=>'<th>'+t+'</th>').join('')}</tr></thead><tbody></tbody></table></div>`;
  function draw(){
    const q=norm(host.querySelector('[data-find]').value),scope=host.querySelector('[data-scope]').value,filter=host.querySelector('[data-status]').value;
    const matches=all.filter(v=>(scope==='all'||v.fixed)&&(filter==='all'||(filter==='ready')===!v.reason)&&(!q||[v.driver.name,v.equipment.plateNo].some(s=>norm(s).includes(q))));
    host.querySelector('[role=status]').textContent='조회 '+nf(matches.length)+'세트';
    host.querySelector('tbody').innerHTML=matches.map(v=>`<tr><td><strong>${esc(v.driver.name)}</strong><br>${esc(v.equipment.plateNo)}</td><td>${esc(v.label)}</td><td>${v.capacity?nf(v.capacity)+'대':'미등록'}</td><td>${v.reason?'—':v.openTurns.join(' · ')+'회전'}</td><td><span class="badge ${v.reason?'amber':'green'}">${v.reason?'보류':'가용'}</span> ${esc(v.reason)}</td></tr>`).join('')||'<tr><td colspan="5">조건에 맞는 기사·장비가 없습니다. 장비 구분이나 가용 상태를 변경해 확인하세요.</td></tr>';
  }
  host.querySelector('[data-find]').oninput=draw;host.querySelectorAll('select').forEach(s=>s.onchange=draw);draw();
}
function boardContext(params){
  const request=params.get('view');
  const mode=request==='groups'||request==='period'||(request==='available'&&canPlan())?request:'list';
  const date=validDate(params.get('date'))?params.get('date'):state.workdate||todayStr();
  return {mode,date};
}
export function mountBoardTabs(view,params){
  const {mode,date}=boardContext(params),nav=document.createElement('nav');
  nav.id='board-view-switch';nav.className='board-tabs no-print';nav.setAttribute('aria-label','배차판 보기');
  nav.innerHTML=style+Object.entries(modes).filter(([k])=>k!=='available'||canPlan()).map(([k,name])=>`<a data-mode="${k}" href="${esc(link(k,date))}" ${k===mode?'aria-current="page"':''}>${k==='list'&&supabaseMode()?'배차 편집 · 업로드':name}</a>`).join('');
  if(mode==='list'){
    const syncDate=()=>{const day=view.querySelector('#f-to')?.value||view.querySelector('[data-date]')?.value||date;for(const a of nav.querySelectorAll('a'))a.href=link(a.dataset.mode,validDate(day)?day:date);};
    nav.addEventListener('click',syncDate,true);nav.addEventListener('focusin',syncDate);nav.addEventListener('pointerover',syncDate);
  }
  view.before(nav);
}
async function readBoardSource(label,fetchSource,panel){
  try{return await fetchSource();}
  catch(first){
    if(!panel.isConnected||!/statement timeout|timed?\s*out|시간\s*초과/i.test(String(first.message)))throw first;
    panel.textContent=label+' 조회가 지연되어 한 번 더 확인하고 있습니다…';
    try{return await fetchSource();}catch(second){throw Error(label+' · '+second.message);}
  }
}
export default async function renderBoardViews(view,ctx={}){
  const {mode,date}=boardContext(ctx.params||new URLSearchParams());
  if(mode==='period'){
    const {renderPeriodReport}=await import('./board-period-report.js');
    if(view.isConnected)return renderPeriodReport(view,date);
    return;
  }
  if(mode==='list'&&supabaseMode()&&(!ctx.params?.get('view')||ctx.params.get('view')==='manage')){
    const params=new URLSearchParams(ctx.params);
    if([...params.keys()].every(key=>key==='date'))params.set('view','manage');
    const {renderDailyBoard}=await import('./board-daily.js');if(view.isConnected)return renderDailyBoard(view,date,params);return;
  }
  if(mode==='list'){const {default:renderList}=await import('./pages/board.js');if(view.isConnected)return renderList(view,ctx);return;}
  const body=document.createElement('section');body.className='board-ops card card-pad';view.replaceChildren(body);
  body.innerHTML=`<h2>${modes[mode]}</h2><div class="bo-tools"><label>운송일<input class="input" type="date" value="${date}"></label><button class="btn" data-refresh>최신 조회</button></div><div data-panel role="region" aria-label="${modes[mode]}"></div>`;
  const panel=body.querySelector('[data-panel]'),refresh=body.querySelector('[data-refresh]');
  body.querySelector('input').onchange=e=>{if(validDate(e.target.value))location.hash=link(mode,e.target.value);};
  async function load(){
    refresh.disabled=true;panel.innerHTML='<p role="status">선택일의 배차 원장을 확인하고 있습니다…</p>';
    try{
      const basis=displayedWorkspaceBasis(),live=supabaseMode();
      const rows=live?await readBoardSource('선택일 배차 원장',()=>dashboardDay(date,count=>{panel.textContent='배차 원장 '+nf(count)+'건 확인 중…';}),panel):state.dispatch.filter(r=>r.date===date);
      if(!view.isConnected)return;
      if(mode==='groups'){
        panel.textContent='기사·장비 구분과 도착 권역을 확인하고 있습니다…';
        const sources=[['용차 구분',refreshFleetClasses],['도착 권역',()=>loadRegionMappings()]];
        const results=await Promise.allSettled(sources.map(([label,read])=>readBoardSource(label,read,panel)));
        if(!view.isConnected)return;
        const issues=sources.filter((_,i)=>results[i].status==='rejected').map(([label])=>label);
        mountTripGroups(panel,{date,rows,drivers:state.drivers,equipment:state.equipment,fleet:state.settings.fleet,
          ...dayGroups(date,rows,state.drivers,state.assignments),canPlan:canPlan(),issues});
      }
      else{
        if(!live)throw Error('직원 계정으로 접속해 가용 원장을 조회하세요.');
        panel.textContent='당일 가용 장비와 고정 순번표를 대조하고 있습니다…';
        const [vehicles,reference]=await Promise.all([
          readBoardSource('통합 가용 차량',()=>availableVehicles(date,new Map(),new Set(),{rows,includeBlocked:true}),panel),
          readBoardSource('수도권 순번표',()=>referenceFor(date),panel),
          readBoardSource('고정장비 구분',refreshFleetClasses,panel)
        ]);
        if(!view.isConnected)return;
        showCrews(panel,date,vehicles.map(v=>{const ref=reference.members.get(v.driver.id);return {...v,ref,block:v.block||ref?.block};}),reference);
      }
      const latest=displayedWorkspaceBasis();
      if(live&&(!basis||basis.revision!==latest?.revision||basis.baseImportId!==latest?.baseImportId))throw Error('조회 중 원장이 변경되었습니다. 최신 조회로 다시 확인하세요.');
    }catch(e){panel.textContent='조회하지 못했습니다. '+e.message;}
    finally{refresh.disabled=false;}
  }
  refresh.onclick=load;await load();
}
