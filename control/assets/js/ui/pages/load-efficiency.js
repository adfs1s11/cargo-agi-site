import {state} from '../../core/data.js';
import {todayStr,esc,norm} from '../../core/utils.js';
import {referencePeriod,displayedWorkspaceBasis,confirmSupabaseSaved} from '../../core/supabase-cloud.js';
import {transportEfficiencyMonth,workspaceRpc,workspaceSession,supabaseMode,workspaceProfile} from '../../core/supabase-session.js';
import {monthRange} from '../../core/monthly-history-model.js';
import {reportingMonths,efficiencyMonth,mergeMonthlyParts} from '../../core/load-efficiency.js';
import {renderEfficiencyReport} from '../load-efficiency-report.js';
import {nearbyGroups} from '../../core/route-packing.js';
import {reviewDemand} from '../../core/two-car-demand.js';
import {pageHead} from '../components.js';
import {revisionLabel} from '../../core/workspace-freshness.js';
import {retryWorkspaceRead} from '../../core/workspace-read-recovery.js';

// Retain monthly summaries only for the same authenticated session and ledger revision.
let cachedReport=null;
const monthCache=new Map();
let monthScope='';
export default function renderLoadEfficiency(view){
  const now=todayStr();
  const previous=reportingMonths(now.slice(0,7))[1];
  const sections=[
    ['demand','2대 장비 투입 검토'],
    ['actual','장비별 적재 실적'],
    ['models','상품차종별 비교'],
    ['quality','집계 기준·보류 내역']
  ];
  view.innerHTML=pageHead('적재 대수별 운영 효율','최근 3개월의 수입차 배차로 2대 장비를 투입할 구간과 기존 장비의 실제 적재율을 확인합니다.')+`
    <section class="card card-pad">
      <form class="toolbar"><label>조회 종료 월 <input required type="month" name="month" value="${esc(previous)}"></label><button class="btn btn-primary">3개월 조회</button></form>
      <p>선택한 월과 앞선 두 달을 비교합니다. 기본값은 지난달입니다.</p>
      <p role="status"></p><div data-failures></div><p data-efficiency-refresh hidden>조회 후 원장이 갱신됐습니다. 최신 비교가 필요하면 다시 조회하세요.</p>
      <div class="tabs" role="group" aria-label="분석 화면 선택">${sections.map(([id,label],i)=>`<button type="button" data-section="${id}" aria-controls="efficiency-results" aria-pressed="${i===0}" class="${i===0?'active':''}">${label}</button>`).join('')}</div>
      <details data-controls="demand models"><summary>인접 도착지와 단독 상차 차종 설정</summary>
        <p>같은 시·구로 식별되지 않는 인접 지점은 배차판의 도착지명을 | 기호로 연결하세요. 한 줄이 한 묶음입니다. 초대형 SUV는 해당 장비에 1대만 실을 수 있다고 확인한 대표 차종명을 한 줄씩 입력하세요. 아래 조건은 이 화면에서만 적용됩니다.</p>
        <label>인접 도착지 묶음 <textarea name="nearby" placeholder="지점 A | 지점 B"></textarea></label>
        <label>단독 상차 차종 <textarea name="solo" placeholder="상품차종별 비교에 표시된 이름"></textarea></label>
        <button type="button" class="btn" data-apply>조건 적용</button><p data-condition aria-live="polite"></p>
      </details>
      <div data-controls="actual models" hidden><label><input type="checkbox" name="roster" checked> 과거 편성에 정원이 없으면 차량번호가 일치하는 현재 명부의 정원 포함</label></div>
      <div data-controls="models" hidden><label>상품차종 검색 <input type="search" name="model" placeholder="예: Model Y"></label></div>
    </section><div data-report id="efficiency-results"></div>`;
  const form=view.querySelector('form'),status=view.querySelector('[role=status]'),report=view.querySelector('[data-report]');
  const roster=view.querySelector('[name=roster]'),model=view.querySelector('[name=model]');
  let months=[],reviews=[],section='demand';
  for(const button of view.querySelectorAll('[data-section]'))button.onclick=()=>{
    section=button.dataset.section;
    for(const item of view.querySelectorAll('[data-section]')){
      const selected=item===button;
      item.classList.toggle('active',selected);
      item.setAttribute('aria-pressed',String(selected));
    }
    for(const group of view.querySelectorAll('[data-controls]'))group.hidden=!group.dataset.controls.split(' ').includes(section);
    draw();
  };
  function calculate(){
    const groups=nearbyGroups(view.querySelector('[name=nearby]').value);
    const solo=new Set(view.querySelector('[name=solo]').value.split(/\r?\n/).map(norm).filter(Boolean));
    const omittedUnknown=solo.delete(norm('차종 미확인'));
    reviews=months.map(m=>reviewDemand(m.demand.lots,{nearby:groups,solo}));
    const known=new Set(reviews.flatMap(r=>[...r.models.keys()].map(norm)));
    const missing=[...solo].filter(v=>!known.has(v));
    view.querySelector('[data-condition]').textContent='인접 지점 묶음 '+groups.length+'개 · 단독 조건 차종 '+solo.size+'개'+(missing.length?' · 조회 물량과 일치하지 않는 차종 '+missing.join(', '):'')+(omittedUnknown?' · 차종 미확인 물량은 차종 확인 후 지정하세요.':'');
  }
  view.querySelector('[data-apply]').onclick=()=>{calculate();draw();};
  function draw(){
    if(!months.length){report.innerHTML='';return;}
    const empty=months.every(m=>!m.raw)?'<p class="card card-pad">조회 기간에 볼 수 있는 배차·참고 이력이 없습니다. 종료 월을 변경해 다시 조회하세요.</p>':'';
    report.innerHTML=empty+renderEfficiencyReport(months,!roster.checked,model.value,reviews,section);
  }
  roster.onchange=draw;model.oninput=draw;
  const failureHost=view.querySelector('[data-failures]');
  let activeKey=null,busy=false;
  const results=new Map(),failures=new Map();
  function displayFailures(){
    failureHost.replaceChildren();
    for(const [month,reason] of failures){
      const line=document.createElement('p'),button=document.createElement('button');
      line.textContent=Number(month.slice(5))+'월 '+reason+' · ';
      button.type='button';button.className='btn';button.textContent='다시 집계';button.disabled=busy;
      button.onclick=()=>load(month);line.append(button);failureHost.append(line);
    }
  }
  async function load(retryMonth){
    if(busy)return;busy=true;displayFailures();
    let reading=true;
    const start=Date.now(),identity=workspaceSession()?.nonce;
    form.month.disabled=true;form.querySelector('button').disabled=true;
    try{
      const selected=reportingMonths(form.month.value);
      const basis=supabaseMode()?displayedWorkspaceBasis():null;
      const masters={equipment:state.equipment,assignments:state.assignments,drivers:state.drivers};
      const stores=workspaceProfile()?.stores||['dispatch','transportHistory'];
      const includeHistory=stores.includes('transportHistory');
      view.querySelector('[data-efficiency-refresh]').hidden=true;
      let cacheKey=null;
      if(basis){
        await confirmSupabaseSaved();
        const head=await workspaceRpc('tms_workspace_head');
        if(!head.profile||head.profile.id!==workspaceProfile()?.id||head.profile.accessRevision!==workspaceProfile()?.accessRevision||head.profile.role!==workspaceProfile()?.role||head.revision!==basis.revision||head.baseImportId!==basis.baseImportId)throw Error('명부와 서버 기준이 달라졌습니다. 최신 자료를 다시 불러온 뒤 조회하세요.');
        cacheKey=JSON.stringify([workspaceSession()?.nonce,head.profile.id,head.profile.role,head.profile.accessRevision,head.baseImportId,head.revision,selected,includeHistory]);
        const scope=JSON.stringify([identity,head.profile.id,head.profile.role,head.profile.accessRevision,head.baseImportId,head.revision,includeHistory]);
        if(scope!==monthScope){monthCache.clear();monthScope=scope;}
        if(cachedReport?.key===cacheKey){
          failures.clear();activeKey=cacheKey;results.clear();months=cachedReport.months;for(const m of months)results.set(m.month,m);calculate();draw();status.textContent=selected[0]+' ~ '+selected[2]+' · '+revisionLabel(basis.revision)+' · 같은 기준의 집계를 다시 표시했습니다.';return;
        }
      }
      if(!retryMonth||activeKey!==cacheKey){results.clear();failures.clear();months=[];reviews=[];draw();}
      const retryOnly=retryMonth&&activeKey===cacheKey;
      activeKey=cacheKey;
      const versions=[];let useServer=!!basis;
      for(const [i,month] of selected.entries()){
        if(!view.isConnected)return;
        if(retryOnly&&month!==retryMonth)continue;
        try{
        if(cacheKey&&monthCache.has(month)&&!retryOnly){results.set(month,monthCache.get(month));failures.delete(month);continue;}
        const {from,to}=monthRange(month);
        let attempt=0;
        status.textContent=month+' 배차와 참고 이력 대조 중 ('+(i+1)+'/3)';
        if(useServer){
          status.textContent=month+' 서버 집계 중 ('+(i+1)+'/3)';
          try{
            const parts=[];let ledgerCount=0;
            const last=Number(to.slice(-2));
            let step=last;
            for(let start=1;start<=last;start+=step){
              const end=Math.min(last,start+step-1);
              let report;
              try{report=await transportEfficiencyMonth(month,basis.revision,basis.baseImportId,step===last?undefined:{start,end});}
              catch(e){
                if(step!==last||!(e.status===546||e.status===504||['WORKER_LIMIT','57014','read_timeout'].includes(e.code)))throw e;
                step=7;start=1-step;status.textContent=month+' 서버 한도 확인 · 7일씩 나누어 집계 중';continue;
              }
            if(!view.isConnected||identity!==workspaceSession()?.nonce)return;
            if(report.month!==month||report.revision!==basis.revision||report.base!==basis.baseImportId||report.summary?.month!==month||report.includeHistory!==includeHistory||!Array.isArray(report.summary?.demand?.lots))throw Error('서버 집계 기준이 변경됐습니다. 다시 조회하세요.');
            for(const lot of report.summary.demand.lots)lot.models=new Map(lot.models);
            if(report.from!==month+'-'+String(start).padStart(2,'0')||report.to!==month+'-'+String(end).padStart(2,'0'))throw Error('서버 집계 일자가 달라졌습니다.');
              parts.push(report.summary);ledgerCount+=report.ledgerCount;
            }
            versions.push(month+' 원장 '+ledgerCount.toLocaleString('ko-KR')+'건');
            results.set(month,parts.length===1?parts[0]:mergeMonthlyParts(parts));
            if(identity===workspaceSession()?.nonce){monthCache.set(month,results.get(month));if(monthCache.size>6)monthCache.delete(monthCache.keys().next().value);}failures.delete(month);continue;
          }catch(error){
            if(error.code!=='report_gateway_unavailable'&&error.status!==404)throw error;
            useServer=false;
            status.textContent='서버 집계 연결 확인 중 · 기존 기간 조회로 계속합니다.';
          }
        }
        let records;
        if(supabaseMode()){
          const period=await retryWorkspaceRead(async number=>{
            attempt=number;
            return referencePeriod(from,to,p=>{
              if(!reading||attempt!==number||!view.isConnected)return;
              status.textContent=p.message||month+' 조회 중 ('+(i+1)+'/3) · '+(p.store==='dispatch'?'운영 배차':'참고 이력')+' '+p.loaded.toLocaleString('ko-KR')+'행';
            },includeHistory?['dispatch','transportHistory']:['dispatch']);
          },(reason,retry)=>{attempt++;status.textContent=month+' · '+reason+(reason.includes('혼잡')?' (재시도 '+retry+'/3)':' · 해당 월 다시 조회 중');});
          if(!basis||period.baseImportId!==basis.baseImportId||period.revision!==basis.revision||period.profile?.id!==workspaceProfile()?.id||period.profile?.accessRevision!==workspaceProfile()?.accessRevision)throw Error('조회 중 기준 원장이 교체됐습니다. 메뉴를 다시 열어 조회하세요.');
          versions.push(month+' 원장 '+period.records.dispatch.length.toLocaleString('ko-KR')+'건');
          records=period.records;
        }else{
          const within=r=>r.date>=from&&r.date<=to;
          records={dispatch:(state.dispatch||[]).filter(within),transportHistory:(state.transportHistory||[]).filter(within)};
        }
        if(!view.isConnected)return;
        results.set(month,efficiencyMonth({...masters,...records},month));failures.delete(month);
        }catch(e){
          if([401,403,409].includes(e.status)||identity!==workspaceSession()?.nonce||/기준|변경/.test(e.message))throw e;
          failures.set(month,e.status===546||/compute resources|WORKER_LIMIT/i.test(String(e.code)+' '+e.message)?'집계가 서버 한도에 걸렸습니다':e.code==='57014'||/timeout|시간 초과/i.test(e.message)?'집계 시간이 초과됐습니다':'집계를 완료하지 못했습니다');
        }finally{
          if(view.isConnected&&identity===workspaceSession()?.nonce){months=selected.filter(m=>results.has(m)).map(m=>results.get(m));calculate();draw();displayFailures();}
        }
      }
      if(cacheKey&&!failures.size)cachedReport={key:cacheKey,months};
      calculate();draw();status.textContent=failures.size?'일부 자료만 표시 중 · '+months.length+' / 3개월 조회 완료':selected[0]+' ~ '+selected[2]+' 조회 완료 · '+Math.round((Date.now()-start)/1000)+'초'+(basis?' · '+revisionLabel(basis.revision)+' · '+versions.join(' / '):'')+(includeHistory?'':' · 권한 범위의 운영 배차 기준');
    }catch(e){
      if([401,403].includes(e.status)||identity!==workspaceSession()?.nonce){
        results.clear();failures.clear();months=[];reviews=[];cachedReport=null;draw();status.textContent='로그인 상태와 조회 권한을 확인하세요.';return;
      }
      if(e.status===409||/기준|변경/.test(e.message)){results.clear();failures.clear();months=[];reviews=[];cachedReport=null;draw();}
      status.textContent=(e.message||'조회 실패 · 다시 조회하세요.')+(months.length?' 아래 표는 직전 성공한 조회 결과입니다.':'');}
    finally{busy=false;displayFailures();reading=false;form.month.disabled=false;form.querySelector('button').disabled=false;}
  }
  form.onsubmit=e=>{e.preventDefault();load();};
  status.textContent='종료 월을 확인하고 3개월 조회를 누르세요.';
}
