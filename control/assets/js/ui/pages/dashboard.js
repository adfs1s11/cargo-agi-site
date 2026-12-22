import {orderCustomer} from '../../core/billing-names.js';
import {retryDashboardRead} from '../../core/workspace-read-recovery.js';
import {separatedOrder,loadDispatchReview,pendingReview} from '../../core/dispatch-review.js';
import {brandTable,financePanel,loadFinanceTrend} from '../dashboard-performance.js';
import {periodView} from '../../core/operating-status.js';
import {loadClosingStatus} from '../../core/closing-status.js';
import {operatingSummary,operatingLegend} from '../operating-status-view.js';
import {REGIONS,destinationRegion} from '../../core/destination-regions.js';
import {regionLoadError} from '../../core/destination-regions-store.js';
import {summarizeDispatchChanges} from '../../core/dispatch-changes.js';
import {changeBadges,dashboardChangeLinks} from '../dispatch-change-view.js';
import {koreaTime,showRevisionTime,showStartupSheets} from '../../core/workspace-freshness.js';
import {showQueryProgress} from '../../core/query-progress.js';
import {createDispatchLedger,carrierAssigned} from '../../core/dispatch-metrics.js';
import {boardBrand as transportBrand} from '../../core/board-brand.js';
import { icon, nf, num, dateLabel, addDays, todayStr, round, esc, regionOf, shortDate, confirmBox, toast } from '../../core/utils.js';
import { state, hasDriver, isCounted, plannedOverlay, clearDemoData, saveSettings, setWorkdate } from '../../core/data.js';
import { pageHead, kpi, barChart, statTile } from '../components.js';
import {supabaseMode,workspaceProfile,workspaceSession,workspaceAction} from '../../core/supabase-session.js';
import {displayedWorkspaceBasis,supabaseReviewBasis,reloadSupabase,workspaceStoresReady,dashboardDay,ensureWorkspaceStores} from '../../core/supabase-cloud.js';
import {createDashboardLoader,resolveDashboardLedger} from '../../core/dashboard-ledger.js';
import renderServerDashboard from './server-dashboard.js';
import {renderDispatchDesk} from '../dispatch-desk.js';
const loadDashboard=createDashboardLoader(workspaceAction);

async function attachSheetControls(view,date,staffView){
  const button=view.querySelector('#dashboard-source-refresh');
  button.disabled=true;
  try{
    const {mountServerSheetStatus}=await import('../server-sheet-status.js');
    if(!button.isConnected)return;
    const sources=view.querySelector('#dashboard-sources');
    const panel=mountServerSheetStatus(sources);
    const mountSettings=async()=>{
      if(!sources.open||sources.dataset.mounted)return;
      sources.dataset.mounted='loading';
      try{
        const {mountSheetSync}=await import('../sheet-sync-panel.js');
        if(!sources.isConnected)return;
        const details=document.createElement('details');details.className='op-source-details';
        details.innerHTML='<summary>원본 구글시트 연결 · 가져오기 설정</summary>';
        sources.append(details);mountSheetSync(details,date);sources.dataset.mounted='yes';
      }catch{delete sources.dataset.mounted;}
    };
    sources.addEventListener('toggle',mountSettings);
    void mountSettings();
    if(staffView&&!panel)return;
    button.disabled=false;
    if(staffView){
      button.removeAttribute('title');button.textContent='자동 갱신 현황';
      button.onclick=()=>{if(sources.tagName==='DETAILS')sources.open=true;panel.scrollIntoView({block:'center'});panel.querySelector('[data-check]').click();};
    }else button.onclick=async()=>{
      button.disabled=true;
      try{
        const {openSheetImport}=await import('../sheet-import-modal.js');
        if(button.isConnected)openSheetImport({from:date,to:date,onImported:()=>renderDashboard(view)});
      }catch{if(button.isConnected)toast('시트 대조 도구를 열지 못했습니다. 다시 눌러주세요.','warn');}
      finally{button.disabled=false;}
    };
  }catch{
    if(button.isConnected){
      button.textContent='시트 연결 도구 로딩 실패';
      button.insertAdjacentText('afterend',' 시트 도구를 다시 열려면 이 화면을 새로고침하세요.');
    }
  }
}

function dailyRowsPreview(rows,date){
  const cols=['거래처','차종','도착지','기사'];
  const body=rows.slice(0,12).map(r=>'<tr>'+[orderCustomer(r.customer),r.model,r.destination,r.driver].map(v=>'<td>'+esc(v||'—')+'</td>').join('')+'</tr>').join('');
  return `<h3>${esc(date)} 배차 원장 · ${nf(rows.length)}행</h3>
    <p>서버에서 확인한 운송 목록입니다. 배정·미배차 대수와 14일 추이는 집계가 완료되면 표시합니다.</p>
    ${rows.length?`<div class="scroll-x"><table class="data"><thead><tr>${cols.map(c=>'<th>'+c+'</th>').join('')}</tr></thead><tbody>${body}</tbody></table></div>`:''}
    <a class="btn btn-sm" data-link href="#/board?date=${esc(date)}">같은 날짜 배차판 전체 보기</a>`;
}

export const dashboardBrand=r=>{const b=transportBrand(r);return ['MBK','TESLA','VOLVO','POLSTAR','BYD','ZEEKR','KGM','GM','GM 뷰익'].includes(b)?b:'기타';};

export const DASHBOARD_REGIONS=REGIONS;
export const dashboardRegion=destinationRegion;
export function dashboardBrandRegions(rows,overlay=new Map(),assignedIds=null){
 const brands=['MBK','TESLA','VOLVO','POLSTAR','BYD','ZEEKR','KGM','GM','GM 뷰익','기타'].map(name=>({name,regions:Object.fromEntries(DASHBOARD_REGIONS.map(region=>[region,{total:0,allocated:0,pending:0}]))}));
 const totals=Object.fromEntries(DASHBOARD_REGIONS.map(region=>[region,{total:0,allocated:0,pending:0}]));
 for(const r of rows.filter(isCounted)){const units=num(r.count)||1,region=dashboardRegion(r),b=brands.find(b=>b.name===dashboardBrand(r)),allocated=assignedIds?assignedIds.has(r.id):hasDriver(r)||carrierAssigned(r)||overlay.has(r.id);for(const cell of [b.regions[region],totals[region]]){cell.total+=units;cell[allocated?'allocated':'pending']+=units;}}
 return {brands,totals};
}

export default async function renderDashboard(view,{refreshSummary=false}={}) {
  const role=workspaceProfile()?.role,staffView=supabaseMode()&&role==='dispatch';
  if(supabaseMode()){
    if(['admin','dispatch'].includes(role))return renderDispatchDesk(view,day=>attachSheetControls(view,day,staffView));
    return renderServerDashboard(view);
  }
  const date = state.workdate || todayStr();
  let canonical=null,canonicalMetrics=null,data=state;
  const dayOnly=supabaseMode()&&!workspaceStoresReady(['dispatch']);
  const started=performance.now();
  if(staffView||dayOnly){
    view.innerHTML=pageHead('배차 현황',`${dateLabel(date,true)} 기준`)+`<div class="card card-pad" id="dashboard-load" role="status">최신 배차 현황 확인 중…</div>`;
    const loading=view.querySelector('#dashboard-load'),request=Symbol('dashboard');view.dashboardRequest=request;
    loading.innerHTML='<p data-stage></p><p data-basis></p><details><summary>구글시트 갱신 기록</summary><p data-source data-ui-layout="layout-white-space-pre-line-b8057f"></p></details><div data-preview></div>';
    const tracker=showQueryProgress(loading.querySelector('[data-stage]'),date+' 운송 목록과 배차 집계 조회 중…');
    showStartupSheets(loading.querySelector('[data-source]'));
    try{
      const basis=supabaseReviewBasis(),{revision}=basis;
      showRevisionTime(loading.querySelector('[data-basis]'),basis,'조회 대상 원장');
      let summaryReady=false,received=0;
      const update=()=>tracker.stage(date+' · 배차 집계 '+(summaryReady?'수신 완료':'응답 대기')+' · 운송 목록 '+nf(received)+'행 수신');
      const identity={profile:workspaceProfile(),nonce:workspaceSession().nonce,date,revision};
      const stillCurrent=()=>workspaceSession()?.nonce===identity.nonce&&workspaceProfile()?.id===identity.profile.id&&workspaceProfile()?.role===identity.profile.role&&workspaceProfile()?.accessRevision===identity.profile.accessRevision&&supabaseReviewBasis().revision===revision;
      const showListOnly=message=>{
        loading.querySelector('[data-stage]').textContent=message;
        const retry=document.createElement('button');retry.className='btn btn-primary';retry.textContent='집계 다시 조회';
        retry.onclick=()=>renderDashboard(view,{refreshSummary:true});loading.append(retry);
      };
      const current=()=>loading.isConnected&&view.dashboardRequest===request&&stillCurrent();
      const summary=retryDashboardRead(()=>loadDashboard({...identity,force:refreshSummary}),current).then(value=>{summaryReady=true;update();return value;});
      const daily=retryDashboardRead(()=>dashboardDay(date,n=>{received=n;update();}),current).then(rows=>{
        if(loading.isConnected&&view.dashboardRequest===request&&stillCurrent())
          loading.querySelector('[data-preview]').innerHTML=dailyRowsPreview(rows,date);
        return rows;
      });
      const [aggregate,list]=await Promise.allSettled([summary,daily]);
      if(view.dashboardRequest!==request||!loading.isConnected)return;
      if(list.status==='rejected')throw Error('선택일 배차 원장 확인 실패 · '+list.reason.message);
      if(!stillCurrent())throw Error('조회 중 원장이 변경됐습니다. 다시 조회하세요.');
      if(aggregate.status==='rejected'){
        const error=aggregate.reason;
        if([401,403,409].includes(error.status)||['42501','40001'].includes(error.code)||/권한|로그인|원장 기준/.test(error.message))throw error;
        showListOnly('선택일 원장 확인 완료 · 배정 대수와 14일 추이를 집계하지 못했습니다.');return;
      }
      canonical=aggregate.value;data={...state,dispatch:list.value};
      const reconcile=result=>resolveDashboardLedger(data.dispatch,{assignments:state.assignments,drivers:state.drivers},result,{date,revision});
      try{canonicalMetrics=reconcile(canonical);}
      catch{
        tracker.stage('운송 목록과 집계가 달라 서버에서 다시 확인 중…');
        try{canonical=await loadDashboard({...identity,force:true});}
        catch(error){
          if(!loading.isConnected||view.dashboardRequest!==request)return;
          if(!stillCurrent()||[401,403,409].includes(error.status)||['42501','40001'].includes(error.code)||/권한|로그인|원장 기준/.test(error.message))throw error;
          showListOnly('선택일 원장 확인 완료 · 배차 집계 재조회가 지연됩니다.');return;
        }
        if(!loading.isConnected||view.dashboardRequest!==request)return;
        if(!stillCurrent())throw Error('조회 기준이 변경됐습니다. 최신 자료로 다시 조회하세요.');
        try{canonicalMetrics=reconcile(canonical);}
        catch{showListOnly('운송 목록 '+nf(list.value.length)+'행 확인 · 목록과 집계가 일치할 때까지 배정·미배차 합계 표시를 보류합니다.');return;}
      }
    }catch(e){
      if(view.dashboardRequest!==request||!loading.isConnected)return;
      loading.innerHTML=`<h3>배차 현황을 불러오지 못했습니다</h3><p>${esc(e.message||'서버 조회에 실패했습니다.')}</p><button class="btn btn-primary" id="dashboard-retry">최신 자료로 다시 조회</button>`;
      loading.querySelector('button').onclick=async()=>{await reloadSupabase();renderDashboard(view,{refreshSummary:true});};return;
    }finally{tracker.stop();}
  }
  const availableDates=dayOnly?canonical.trend.filter(r=>r.rawRecords>0).map(r=>r.date).reverse():[...new Set(state.dispatch.map(r=>r.date).filter(Boolean))].sort().reverse();
  const reviewBasis=await loadDispatchReview(date,date);
  const separated=data.dispatch.some(r=>r.date===date&&separatedOrder(r,reviewBasis));
  const dailyView=periodView(separated?{...data,dispatch:data.dispatch.filter(r=>!separatedOrder(r,reviewBasis))}:data,date,date),rows=dailyView.rows;
  const sourceTimes=[...rows.map(r=>r.sourceAssignmentRefreshedAt),...state.imports.filter(i=>i.source==='googleSheet'&&((i.dates||[]).includes(date)||(i.checkedFrom&&i.checkedFrom<=date&&i.checkedTo>=date))).map(i=>i.importedAt)].filter(Boolean).sort();
  const sourceChecked=[canonical?.ledger.sourceChecked,...sourceTimes].filter(v=>Number.isFinite(Date.parse(v))).sort((a,b)=>Date.parse(b)-Date.parse(a))[0];
  const options={assignments:state.assignments,drivers:state.drivers};
  const metrics=separated?dailyView.ledger.summary:(canonicalMetrics||dailyView.ledger.summary);
  const counted=metrics.counted;
  const overlay = plannedOverlay(date);
  const orders = counted.reduce((s, r) => s + (num(r.count) || 1), 0);
  const assignedRows=metrics.assigned;
  const assigned = assignedRows.reduce((s, r) => s + (num(r.count) || 1), 0);
  const carrierUnits=assignedRows.filter(carrierAssigned).reduce((n,r)=>n+num(r.count),0);
  const unassignedRows=metrics.pending.filter(r=>!pendingReview(r,reviewBasis));
  const followup=metrics.pending.filter(r=>pendingReview(r,reviewBasis)).reduce((n,r)=>n+Number(r.count),0);
  const changes=(!separated&&canonical?.changes)||summarizeDispatchChanges(rows,unassignedRows);
  const unassigned = unassignedRows.reduce((s, r) => s + (num(r.count) || 1), 0);
  const plannedCount = counted.filter(r=>r.confirmedPlanId).reduce((s, r) => s + (num(r.count) || 1), 0);
  const driverLoads = new Map();
  const customers = new Map();
  for (const r of counted) {
    const units = num(r.count) || 1;
    const customer = orderCustomer(r.customer) || '거래처 미입력';
    customers.set(customer, (customers.get(customer) || 0) + units);
    if (!hasDriver(r) && !overlay.has(r.id)) continue;
    const name = overlay.get(r.id)?.driverName || r.driver;
    const load = driverLoads.get(name) || { name, count: 0, trips: 0 };
    load.count += units;
    load.trips++;
    driverLoads.set(name, load);
  }
  const drivers = [...driverLoads.values()].sort((a, b) => b.count - a.count);
  const topCustomers = [...customers.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const excluded = ['cancelled', 'notshipped', 'support'].map((status) => ({
    label: { cancelled: '취소', notshipped: '미출고', support: '지원' }[status],
    count: metrics.excluded.filter(r=>r.status===status).length,
  }));
  const coverage = orders ? (assigned / orders) * 100 : 0;
  const assignedIds=new Set(assignedRows.map(r=>r.id));
  const brands=['MBK','TESLA','VOLVO','POLSTAR','BYD','ZEEKR','KGM','GM','GM 뷰익','기타'].map(name=>{
    const entries=counted.filter(r=>dashboardBrand(r)===name);
    const total=entries.reduce((n,r)=>n+(num(r.count)||1),0);
    const allocated=entries.filter(r=>assignedIds.has(r.id)).reduce((n,r)=>n+(num(r.count)||1),0);
    return {name,total,allocated,pending:total-allocated};
  });

  const brandRegions=dashboardBrandRegions(counted,overlay,assignedIds);
  const regionCell=c=>`<b>${nf(c.total)}대</b>${c.total?`<div class="tiny muted">배정 ${nf(c.allocated)} · <span class="${c.pending?'text-amber':''}">배정 미확정 ${nf(c.pending)}</span></div>`:''}`;

  const recentDays = Array.from({ length: 14 }, (_, i) => addDays(date, i - 13));
  const trend = canonical?canonical.trend.map(r=>({label:shortDate(r.date),value:r.date===date?orders:r.units,dim:r.date!==date})):recentDays.map((d) => {
    const rs = state.dispatch.filter((r) => r.date === d && isCounted(r));
    return { label: shortDate(d), value:createDispatchLedger(rs,{assignments:state.assignments,drivers:state.drivers}).summary.units, dim:d!==date };
  });
  const maxTrend = Math.max(0, ...trend.map((t) => t.value));

  const regions=DASHBOARD_REGIONS.map(name=>[name,brandRegions.totals[name].total]).filter(([,n])=>n>0);
  const maxRegion = Math.max(1, ...regions.map((r) => r[1]));

  const alerts = [];
  if(followup)alerts.push({tone:'amber',text:'별도 확인 '+nf(followup)+'대 · 원본·업체·연기 대조',hash:'#/board?date='+date+'&assign=followup'});
  if (!rows.length) alerts.push({ tone: 'red', text: `${dateLabel(date)} 배차 데이터가 없습니다. 다른 날짜를 선택하거나 배차판을 업로드하세요.`, hash: '#/board' });
  else if (unassigned) alerts.push({ tone: 'amber', text: `미배차 ${nf(unassigned)}대 · ${nf(unassignedRows.length)}건의 원본 최신 배정 확인 또는 담당 기사 배정이 필요합니다.`, hash: `#/board?date=${date}&assign=unassigned` });
  if(metrics.heldRecords)alerts.push({tone:'amber',text:`자료 확인 ${nf(metrics.heldRecords)}행은 유효 운송·미배차 대수와 별도로 보류했습니다.`,hash:`#/board?date=${date}&assign=review`});
  if(metrics.manualPendingUnits)alerts.push({tone:'amber',text:`미배차 중 ${nf(metrics.manualPendingUnits)}대는 사용자가 배차를 해제한 기록입니다. 원본 재조회로 자동 복원하지 않습니다.`,hash:`#/board?date=${date}&assign=unassigned`});
  if(metrics.modifiedPendingUnits)alerts.push({tone:'amber',text:`빈 배정 ${nf(metrics.modifiedPendingUnits)}대는 수정 이력으로 자동 갱신이 보호됩니다. 원본 대조 후 복원 여부를 검토하세요.`,hash:`#/board?date=${date}&assign=unassigned`});
  if (plannedCount) alerts.push({ tone: 'amber', text: `확정 가배차 ${nf(plannedCount)}대가 배정 현황에 포함되어 있습니다.`, hash: `#/board?date=${date}&assign=unassigned` });

  view.innerHTML = `
    <div class="dispatch-dashboard dash-ci">
    ${pageHead(`배차 현황`, '', `
      <a class="btn btn-ghost" href="#/destination-regions">도착지·권역 전환표</a><button class="btn btn-ghost" id="dashboard-source-refresh" ${staffView?'disabled title="원본 시트 연결·가져오기는 관리자가 진행합니다."':''}>구글시트 배정 갱신</button>
      <a class="btn btn-primary" href="#/board?view=manage&date=${date}" data-link>배차판 열기</a>`)}
    <div class="card card-pad section layout-margin-0-0-16px-8b10d8" aria-label="대시보드 조회 날짜">
      <div class="row layout-gap-10px-010670">
        <label for="dashboard-date" data-ui-layout="layout-font-weight-700-c6fa01">조회 날짜</label>
        <button type="button" class="btn btn-ghost" id="dashboard-prev" aria-label="이전 날짜">← 전날</button>
        <input class="input" type="date" id="dashboard-date" value="${esc(date)}" data-ui-layout="layout-width-170px-55d8ff" aria-label="대시보드 조회 날짜 선택">
        <button type="button" class="btn btn-ghost" id="dashboard-next" aria-label="다음 날짜">다음날 →</button>
        <button type="button" class="btn btn-ghost" id="dashboard-today">오늘</button>
        <select class="input" id="dashboard-data-date" aria-label="배차 데이터가 있는 날짜" data-ui-layout="layout-width-210px-b26ad6"><option value="">${dayOnly?'최근 14일 배차 날짜':'배차 데이터가 있는 날짜'}</option>${availableDates.map(d=>`<option value="${esc(d)}" ${d===date?'selected':''}>${esc(dateLabel(d))}</option>`).join('')}</select>
      </div>
    </div>
    ${!staffView&&state.settings.demo ? `<div class="row layout-margin-bottom-14px-93dae7"><span class="badge amber">샘플 데이터</span><span class="small muted">${state.imports.length ? '샘플이 실제 배차·평가에 함께 집계되고 있습니다.' : '실제 운영 전 샘플을 지우고 배차판을 업로드하세요.'}</span><button class="btn btn-xs btn-ghost" id="quick-clear-demo" data-ui-layout="layout-margin-left-auto-ca6fc0">샘플 삭제</button></div>` : ''}
    <div class="dash-numbers">
      ${kpi({ label: '유효 운송 대수', value: nf(orders), unit: '대', iconName: 'board', foot: `<b>${nf(counted.length)}</b>건 · 취소·미출고·지원 제외`, tone: 'dispatch-all' })}
      ${kpi({ label: '배정 완료', value: nf(assigned), unit: '대', iconName: 'users', tone: 'dispatch-assigned', foot: `배정률 <b>${round(coverage, 1)}%</b> · ${assignedRows.length}건${plannedCount ? ` · 가배차 확정 ${nf(plannedCount)}` : ''}` })}
      ${kpi({ label: '미배차', value: nf(unassigned), unit: '대', iconName: 'alert', tone: 'dispatch-pending', foot: unassigned ? `날짜 변경 ${nf(changes.pendingDateChangedUnits)} · 수정 ${nf(changes.pendingModifiedUnits)} · 배정 해제 ${nf(changes.pendingAssignmentClearedUnits)}대 (중복 포함)` : metrics.heldRecords?'자료 확인 대상 별도 보류':'유효 운송의 미배차 없음' })}
      ${kpi({label:'별도 확인',tone:'dispatch-review',value:nf(followup),unit:'대',foot:'원본·업체·연기 대조'})}
      ${kpi({ label: '투입 기사', tone: 'dispatch-all', value: nf(drivers.length), unit: '명', iconName: 'users', foot: `배정 ${nf(assignedRows.length)}건 · 확정 가배차 포함` })}
    </div>
    <div class="dash-reports">${brandTable(brands,date)}${financePanel(role)}</div>
    ${alerts.length ? `<div class="grid layout-gap-8px-fe99f9">${alerts.slice(0, 4).map((a) => `
      <a href="${a.hash}" data-link class="row" data-ui-layout="${(a.tone === 'red' ? (a.tone === 'red' ? (a.tone === 'red' ? 'layout-gap-8px-e94d86' : 'layout-gap-8px-a03f65') : (a.tone === 'red' ? 'layout-gap-8px-80be84' : 'layout-gap-8px-5e9f38')) : (a.tone === 'red' ? (a.tone === 'red' ? 'layout-gap-8px-22765c' : 'layout-gap-8px-2f3d65') : (a.tone === 'red' ? 'layout-gap-8px-ef4982' : 'layout-gap-8px-158a70')))}">
        ${icon(a.tone === 'red' ? 'warning' : 'bell')} <span data-ui-layout="layout-flex-1-83725d">${esc(a.text)}</span>${icon('chevronRight')}
      </a>`).join('')}</div>` : ''}
<section class="card section">
      <div class="card-tight row-between layout-border-top-1px-solid-var---l-38f7dd"><h3>브랜드별 · 권역별 배차 현황</h3><span class="small muted">도착지 기준 · 운송 대수</span></div>
      <div class="scroll-x"><table class="data" id="dashboard-brand-regions" aria-label="브랜드별 권역별 배차 현황" data-ui-layout="layout-min-width-1080px-d6ddd3"><thead><tr><th>브랜드</th>${DASHBOARD_REGIONS.map(r=>`<th class="num">${r}</th>`).join('')}<th class="num">합계</th></tr></thead><tbody>${brandRegions.brands.map(b=>`<tr><td class="t-title">${b.name}</td>${DASHBOARD_REGIONS.map(r=>`<td class="num">${regionCell(b.regions[r])}</td>`).join('')}<td class="num"><b>${nf(brands.find(x=>x.name===b.name).total)}대</b></td></tr>`).join('')}</tbody><tfoot><tr><th>합계</th>${DASHBOARD_REGIONS.map(r=>`<td class="num">${regionCell(brandRegions.totals[r])}</td>`).join('')}<th class="num">${nf(orders)}대</th></tr></tfoot></table></div>
${regionLoadError?`<p class="badge amber">${esc(regionLoadError)} · 권역 집계는 최신 전환표 확인이 필요합니다.</p>`:''}
</section>
    <div class="card card-pad layout-margin-bottom-16px-bf4a21"><b>날짜 변경 · 수정 · 취소</b>${dashboardChangeLinks(date,changes)}</div>
    <section class="card card-pad layout-margin-bottom-16px-bf4a21"><h2>업무 진행 한눈에 보기</h2><div id="dashboard-operating">${operatingSummary(dailyView.ledger,date)}</div>${operatingLegend()}<p id="dashboard-closing-note" class="small muted" role="status">마감 상태 확인 중 · 금액은 표시하지 않습니다.</p></section>

    <div class="split section">
      <div class="stack">
        <div class="card card-pad">
          <div class="row-between layout-margin-bottom-6px-f85c70">
            <div>
              <h3 data-ui-layout="layout-font-size-18px-c72b9f">배차 추이</h3>
              <p class="small muted layout-margin-top-2px-f45616">최근 14일 · 운송 대수 기준</p>
            </div>
            <div class="row">
              <span class="pill"><span class="dot layout-background-var---blue--94867e"></span>일별 배차</span>
              <span class="badge gray">기준일 ${nf(trend.at(-1)?.value||0)}대</span>
            </div>
          </div>
          <div class="scroll-x" aria-label="최근 14일 배차 추이">${barChart(trend.map((t) => ({ ...t, dim: false, color: t.label === shortDate(date) ? '#0f6fae' : '#639cc2' })), { height: 168 })}</div>
          <div class="row layout-justify-content-space-betwee-0e551e">
            <span>최고 ${nf(maxTrend)}대 · 일평균 ${nf(round(trend.reduce((s, t) => s + t.value, 0) / 14, 0))}대</span>
            <span>${shortDate(recentDays[0])} ~ ${shortDate(date)}</span>
          </div>
        </div>

        <div class="card">
          <div class="card-tight row-between">
            <h3 data-ui-layout="layout-font-size-18px-c72b9f">미배차 · 원본 확인 필요</h3>
            <div class="row">
              <span class="badge ${unassigned ? 'amber' : 'green'}">${nf(unassigned)}대</span>
              <a class="btn btn-sm btn-ghost" href="#/board?view=manage&date=${date}&assign=pendingAll" data-link>미배차 확인</a>
            </div>
          </div>
          <div class="card-tight">${dashboardChangeLinks(date,changes,{pending:true})}</div>
          ${unassignedRows.length ? `
          <div class="scroll-x">
            <table class="data">
              <thead><tr><th>거래처</th><th>도착지</th><th>차종 / 변경 사항</th><th class="num">대수</th><th>권역</th></tr></thead>
              <tbody>
                ${unassignedRows.slice(0, 6).map((r) => `<tr>
                  <td class="t-title">${esc(orderCustomer(r.customer) || '-')}</td>
                  <td><div data-ui-layout="layout-max-width-230px-b7b129">${esc(r.destination || '-')}</div></td>
                  <td class="small muted">${esc(r.model || '-')}${changeBadges(r)}</td>
                  <td class="num">${nf(num(r.count) || 1)}</td>
                  <td><span class="tag">${esc(destinationRegion(r))}</span></td>
                </tr>`).join('')}
              </tbody>
            </table>
          </div>
          ${unassignedRows.length > 6 ? `<div class="table-foot"><span class="small muted">외 ${unassignedRows.length - 6}건</span><a class="link" href="#/board?date=${esc(date)}&assign=unassigned" data-link>전체 보기 →</a></div>` : ''}
          ` : `<div class="empty layout-padding-34px-20px-8644b7"><div class="icon">${icon('check')}</div><h4>미배차 집계 0대</h4><p>${metrics.heldRecords?`자료 확인 ${nf(metrics.heldRecords)}행은 별도 확인하세요.`:orders?'유효 운송에 기사가 배정되어 있습니다.':'유효 운송 데이터가 없습니다.'}</p></div>`}
        </div>
      </div>

      <div class="stack">
        <div class="card card-pad">
          <div class="row-between layout-margin-bottom-14px-42a6ce"><h3>배정 현황</h3><span class="badge blue">배정률 ${round(coverage, 1)}%</span></div>
          <div class="progress dispatch-progress" role="progressbar" aria-label="배정률" aria-valuenow="${round(coverage, 1)}" aria-valuemin="0" aria-valuemax="100"><span data-meter="${Math.max(0,Math.min(100,Math.round(coverage))) || 0}"></span></div>
          <div class="grid grid-2 layout-margin-top-16px-c848e3">
            ${statTile('배정 완료', nf(assigned) + '대', '원본 배정 + 확정 가배차')}
            ${statTile('미배차', nf(unassigned) + '대', nf(unassignedRows.length) + '건 담당 기사 배정 필요')}
          </div>
          <div class="divider"></div>
          <div class="row layout-gap-8px-19678f">${excluded.map((x) => `<span class="pill">${x.label} ${nf(x.count)}건</span>`).join('')}</div>
          <p class="small muted layout-margin-top-10px-df9281">취소·미출고·지원 건은 운송 대수에서 제외합니다.</p>
        </div>

        <div class="card card-pad">
          <div class="row-between layout-margin-bottom-10px-b922c8">
            <h3 data-ui-layout="layout-font-size-18px-c72b9f">권역별 배차</h3>
            <span class="tiny muted">${dateLabel(date)}</span>
          </div>
          ${regions.length ? regions.map(([name, v]) => `
            <div data-ui-layout="layout-margin-bottom-9px-339a16">
              <div class="row-between tiny layout-margin-bottom-3px-e17b53"><span>${esc(name)}</span><b>${nf(v)}대</b></div>
              <div class="metric-bar"><span data-meter="${Math.max(0,Math.min(100,Math.round((v / maxRegion) * 100))) || 0}" data-ui-layout="layout-background-linear-gradient-9-dee8ee"></span></div>
            </div>`).join('') : '<div class="small muted">데이터 없음</div>'}
        </div>

        <div class="card card-pad">
          <div class="row-between layout-margin-bottom-12px-b56987"><h3>거래처별 배차</h3><a class="link" href="#/board" data-link>배차판 →</a></div>
          ${topCustomers.length ? topCustomers.map(([name, count]) => `<div class="dispatch-list-row"><span>${esc(name)}</span><strong>${nf(count)}대</strong></div>`).join('') : '<p class="muted">배차 데이터가 없습니다.</p>'}
        </div>
      </div>
    </div>
    <div class="section card dispatch-driver-summary">
      <div class="card-tight row-between"><h3>기사별 배정 현황</h3><a class="link" href="#/board?view=groups&date=${date}" data-link>기사별 회전 조회 →</a></div>
      ${drivers.length ? `<div class="scroll-x"><table class="data dispatch-driver-table"><thead><tr><th>기사</th><th class="num">배정 건수</th><th class="num">운송 대수</th></tr></thead><tbody>${drivers.slice(0, 10).map((d) => `<tr><td class="t-title">${esc(d.name)}</td><td class="num">${nf(d.trips)}건</td><td class="num"><strong>${nf(d.count)}대</strong></td></tr>`).join('')}</tbody></table></div>${drivers.length > 10 ? `<div class="table-foot"><span class="muted">상위 10명 표시 · 전체 ${nf(drivers.length)}명</span><a class="link" href="#/board" data-link>전체 배차 보기 →</a></div>` : ''}` : '<div class="empty"><h4>배정된 기사가 없습니다</h4><p>가배차에서 담당 기사를 배정하세요.</p></div>'}
    </div>
    <div class="card card-pad section" id="dashboard-count-basis" data-ui-layout="layout-margin-top-14px-c53ea1"><b>같은 날짜 · 같은 집계 기준</b><p class="small layout-margin-top-8px-43a97f">원장 ${nf(rows.length)}행 → 유효 운송 ${nf(counted.length)}건 / ${nf(orders)}대 = 배정 ${nf(assigned)}대 + 미배차 ${nf(unassigned)}대</p><p class="small muted layout-margin-top-6px-301647">취소·미출고·지원 제외 ${nf(metrics.excludedRecords)}행 · 동일 내용 중복 제외 ${nf(metrics.duplicateRecords)}행 · 상충·VIN/구간/대수 등 자료 확인 ${nf(metrics.heldRecords)}행. 확인이 필요한 자료는 미배차 대수와 별도로 보류합니다. 원본은 보존합니다.</p><p class="small muted layout-margin-top-6px-301647">운송일·VIN·거래처·차종·출발지·도착지·도착일자가 같은 동일 기록은 1건입니다. 구간이 다른 동일 VIN은 별도 운송입니다. 회전별 배차 건수는 운송 대수와 별도입니다.</p><a class="btn btn-sm btn-ghost" href="#/board?date=${esc(date)}" data-link>같은 날짜 배차판 대조</a> ${carrierUnits?`<a class="btn btn-sm" href="#/board?date=${esc(date)}&assign=carrier" data-link>업체 의뢰 · 실기사 입력 대기 ${nf(carrierUnits)}대</a>`:''}</div>
<details class="card card-pad section" id="dashboard-sources"><summary>집계 기준과 원본 기록</summary>
      <p class="small muted layout-margin-top-10px-df9281">선택한 날짜의 배차·브랜드·기사 현황을 표시합니다. 배차 추이는 선택한 날짜까지 최근 14일입니다.</p>
      <p class="small muted layout-margin-top-6px-301647">운송일 ${esc(date)} · 해당 일자 배차에 남은 최근 구글시트 대조·가져오기 기록 ${esc(koreaTime(sourceChecked,'없음'))} (한국시간)</p>
${dayOnly?`<p class="small muted" role="status">빠른 조회 · 선택일 ${data.dispatch.length.toLocaleString()}건 · 최근 14일 집계 · ${( (performance.now()-started)/1000).toFixed(1)}초. 다른 날짜는 날짜 선택으로 조회하세요.</p>`:''}
      <p class="small muted layout-padding-12px-18px-0-bc6eab">각 칸은 전체 운송 대수와 배정·미배차 대수입니다. 서울·경기·인천 → 수도권 / 부산·대구·울산·경상 → 경상 / 대전·세종·천안·충청 → 충청 / 전주·광주광역시·전라 → 호남. 강원·제주는 별도 표시합니다. 저장된 도착지·권역 전환표가 우선 적용됩니다. 광주·고성 등 시·도 구분이 없거나 여러 권역이 섞인 도착지는 확인 후 전환표에서 지정하세요.</p>
      <p class="small muted layout-padding-12px-18px-32c363">MBK: 메르세데스벤츠코리아 · TESLA: 삼성SDS · GS: 차종에 따라 VOLVO/POLSTAR/BYD. KGM·GM은 해당 거래처명이 명시된 건만 분류합니다. 브랜드·차종에 지커 또는 ZEEKR가 명시된 건과 PH선광의 7X는 지커로 분류합니다. 확인되지 않은 차종은 기타로 집계합니다. 취소·미출고·지원 제외.</p>
</details>
    </div>
  `;
  loadFinanceTrend(view,date);
  const stageHost=view.querySelector('#dashboard-operating'),stageNote=view.querySelector('#dashboard-closing-note');
  const updateClosing=()=>{stageNote.textContent='마감 상태 확인 중';loadClosingStatus(date,date).then(flags=>{if(!stageHost.isConnected)return;stageHost.innerHTML=operatingSummary(dailyView.ledger,date,flags,true);stageNote.textContent='서버에서 확인한 매출·매입 마감 상태입니다. 배차 건수와 운송 대수는 구분합니다.';}).catch(e=>{if(!stageHost.isConnected)return;stageHost.querySelector('.op-closed strong').textContent='확인 전';stageNote.textContent=e.code==='PGRST202'?'마감 상태 표시 준비 중 · 서버 조회 기능 적용 대기 ':'마감 상태 확인 필요 · '+e.message+' ';const retry=document.createElement('button');retry.className='btn btn-sm btn-ghost';retry.textContent='다시 확인';retry.onclick=updateClosing;stageNote.appendChild(retry);});};updateClosing();
  const shownBasis=displayedWorkspaceBasis();
  if(shownBasis&&(!canonical||canonical.revision===shownBasis.revision)){
    const basis=document.createElement('p');basis.className='small muted';
    view.querySelector('#dashboard-sources').append(basis);showRevisionTime(basis,shownBasis,'대시보드 원장');
  }
  void attachSheetControls(view,date,staffView);
  const selectDate=async value=>{
    if(!/^\d{4}-\d{2}-\d{2}$/.test(value||'')||!Number.isFinite(Date.parse(value+'T00:00:00'))){toast('조회 날짜를 선택하세요.','warn');return;}
    await setWorkdate(value);
    renderDashboard(view);
  };
  view.querySelector('#dashboard-date').onchange=e=>selectDate(e.target.value);
  view.querySelector('#dashboard-data-date').onchange=e=>{if(e.target.value)selectDate(e.target.value);};
  view.querySelector('#dashboard-prev').onclick=()=>selectDate(addDays(date,-1));
  view.querySelector('#dashboard-next').onclick=()=>selectDate(addDays(date,1));
  view.querySelector('#dashboard-today').onclick=()=>selectDate(todayStr());
  view.querySelector('#quick-clear-demo')?.addEventListener('click', async () => {
    if (!(await confirmBox('샘플 배차·기사·차량·상품·사고를 삭제할까요? 직접 올린 데이터는 유지됩니다.', { title: '샘플 삭제', ok: '삭제', danger: true }))) return;
    if(supabaseMode())await ensureWorkspaceStores();
    await clearDemoData();
    await saveSettings({ demo: false });
    toast('샘플 데이터를 삭제했습니다. 배차판을 업로드하세요.', 'success');
    renderDashboard(view);
  });
}
