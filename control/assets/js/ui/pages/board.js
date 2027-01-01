import {inferredUnit, countIssue, unitsOf} from "../../core/quantity.js";
import {boardShipping} from '../board-shipping.js';
import {boardProgress,progressKeys,progressOptions} from '../board-progress.js';
import {selectKeys} from '../selection.js';
import {boardBrand,boardBrands,boardQueryBrand} from '../../core/board-brand.js';
import {urgentButton,openUrgent} from '../urgent-sms.js';
import {mailTags,mailTag} from '../../core/mail-tags.js';
function gmPhase(g){
  if(!g)return '';
  if(g.phase==='loaded')return '상차 완료 · 출발 대기 · '+g.name+' / '+g.plate+' · '+g.count+'대';
  if(g.phase==='departed')return '배차 확정 · 운송 중';
  if(g.phase==='arrived')return '도착 완료';
  return g.request?'실상차 · 점검 완료':'사전 배정 · 상차 대기';
}
function gmReceipt(g){
  const label={waiting:'발송 대기',sending:'발송 중',check:'발송 확인 필요',sent:'발송 접수',cancelled:'취소'};
  return g?.run?[gmPhase(g),new Date(g.time).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}),g.loadMail&&'상차 메일 '+label[g.loadMail],g.arrivalMail&&'도착 메일 '+label[g.arrivalMail]].filter(Boolean).join(' · '):'';
}
import {matchMany} from '../../core/multi-search.js';
import {reviewVersion,setupSheetWatch} from '../board-sheet-watch.js';
import {directoryDrivers} from '../../core/driver-directory.js';
import {readOrderNames} from '../../core/billing-names.js';
import {driverDisplayName} from '../../core/driver-master.js';
import {loadDispatchReview,pendingReview,reviewLabels} from '../../core/dispatch-review.js';
import {stopSummary} from '../../core/transport-performance.js';
import {releaseScope} from '../../core/release-scope.js';
import {separatedOrder} from '../../core/dispatch-review.js';
import {periodView,operatingStage,createFleetLinks} from '../../core/operating-status.js';
import {loadClosingStatus} from '../../core/closing-status.js';
import {operatingBadges,operatingLegend} from '../operating-status-view.js';
import {REGIONS,destinationRegion} from '../../core/destination-regions.js';
import {regionLoadError} from '../../core/destination-regions-store.js';
import {dispatchChanges,CHANGE_FILTERS,needsAttention} from '../../core/dispatch-changes.js';
import {brandSearchText,canonicalProductBrand} from '../../core/transport-brands.js';
import {changeBadges} from '../dispatch-change-view.js';
import {createDispatchLedger,dispatchUnits,dispatchOrigin,carrierAssigned,partnerLabel} from '../../core/dispatch-metrics.js';
import {supabaseMode,workspaceProfile,workspaceSession,workspaceRpc} from '../../core/supabase-session.js';
import {readSheetStatus,watchDispatchClock,relativeBoardRange,sheetWindowVersion} from '../../core/workspace-freshness.js';
import {summarizePerformance} from '../../core/transport-performance.js';
import { reviewDuplicates, restoreDuplicateArchive } from '../../core/dispatch-duplicates.js';
import {
  $, $$, esc, icon, nf, num, str, BRANDS, shortDate, dateLabel, todayStr, addDays, exportXlsx,
  openModal, openDrawer, confirmBox, toast, readFile, loadWorkbookLibrary, debounce, statusBadge, statusMeta, regionOf, brandOf, timeAgo, normalizePlate,
} from '../../core/utils.js';
import {
  state as workspace, seoulWorkday, commitDispatch, deleteImport, deleteDispatchByDates, setWorkdate, isCounted, saveIncident,
  unknownDriversFromRows, registerDriversFromRows, driverByName, latestDates, bulkAssignOrders,
} from '../../core/data.js';
import { parseWorkbook, toExportRow, EXPORT_HEADERS, buildTemplateRows, FIELD_DEFS } from '../../core/importer.js';
import { safetyForPlate, safetySummary } from '../../core/safety.js';
import { banner, searchInput } from '../components.js';
import {pastedVins,matchPastedVins} from '../../core/board-vin-paste.js';

import { availabilityOn,validDate } from '../../core/schedule.js';

import { openHistoricalUpload } from './historical-upload.js';
import { openSheetImport } from '../sheet-import-modal.js';
import { openSheetHistory } from '../sheet-history.js';
import { cancelAssignments,restoreBoardEdit } from '../../core/unassign.js';

const PREF_KEY = 'mmtc.board.prefs.v3';
const BASIC_COLS = ['date','status','shipping','customer','route','vehicle','driver','count','region'];
const DEFAULT_COLS = ['date', 'status', 'shipping', 'customer', 'route', 'vehicle', 'yard', 'driver', 'formation', 'count', 'region'];
const COLS = {
  date: { label: '일자', w: 78, sticky: true },
  shipping: { label: '출고·배송', w: 123 },
  customer: { label: '거래처', w: 150, sticky: false },
  route: { label: '경로', w: 250 },
  vehicle: { label: '차종 / 차대번호', w: 184, sticky:true },
  yard: {label:'상품차량 위치',w:145},
  driver: { label: '기사 / 차량', w: 154 },
  formation:{label:'회전별 편성',w:155},
  count: { label: '대수', w: 54, num: true },
  turn: { label: '회전', w: 50, num: true },
  status: { label: '진행·마감', w: 148, sticky: true },
  region: { label: '권역', w: 64 },
  billed: { label: '청구', w: 84, num: true },
  note: { label: '비고', w: 130 },
};
const PAGE_SIZE = 500;
function monthRange(month) {
  const [year, number] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return [month + '-01', month + '-' + lastDay];
}

const initialColumns=()=>window.innerWidth<1500?BASIC_COLS.slice():DEFAULT_COLS.slice();
const loadPrefs = () => {
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    return {
      density: ['compact','roomy'].includes(p.density)?p.density:'normal',
      split: p.split === true,
      mobileTable:p.mobileTable===true,shippingPreference:p.shippingPreference===true,
      cols: Array.isArray(p.cols)&&p.cols.length?p.cols.filter(k=>Object.hasOwn(COLS,k)):initialColumns(),
    };
  } catch {
    return { density: 'normal', split: false, cols: initialColumns() };
  }
};
const savePrefs = (ui) => {
  try { localStorage.setItem(PREF_KEY, JSON.stringify({ density: ui.density, split: ui.split, yardPreference:true, shippingPreference:true, mobileTable:ui.mobileTable, cols: [...ui.cols] })); } catch { /* ignore */ }
};
const hl = (value, q) => {
  const s = str(value);
  if (!q) return esc(s);
  const rx = new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig');
  return s.split(rx).map((part, i) => (i % 2 ? `<mark>${esc(part)}</mark>` : esc(part))).join('');
};

import {confirmSupabaseSaved,readServerPeriod,workspaceStoresReady,ensureWorkspaceStores,hasPendingSupabase} from '../../core/supabase-cloud.js';
import {routeStores} from '../../core/workspace-lazy.js';
import {reportMasters} from '../board-period-report.js';
import {retryWorkspaceRead} from '../../core/workspace-read-recovery.js';
import {formationGroups} from '../../core/formation-policy.js';
import {openMvms} from '../mvms-report.js';
import {duplicateSonaOrders} from '../../core/mvms-report.js';
import {mountBoardYard} from '../board-yard.js';
import {openProductYard} from '../product-yard.js';
import {canOpenPage,canEditBoard} from '../../core/workspace-access.js';
// Keep search terms in this tab's memory, not in the URL or persistent storage.
// History contains only a random pointer. Never restore selections or pending writes.
let lastGoodReview=null;
let boardReturn=null,returnExpiry;
function keepBoardReturn(entry){
 clearTimeout(returnExpiry);
 boardReturn=entry;
 returnExpiry=setTimeout(()=>{boardReturn=null;},300000);
}
export default async function renderBoard(view, ctx = {}) {
  const namesReady=readOrderNames(workspaceProfile(),workspaceRpc);
  let state=workspace;
  const nativeWriter=!supabaseMode()||canEditBoard(workspaceProfile()?.role)&&['admin','dispatch','safety'].includes(workspaceProfile()?.role);
  const readOnly=!nativeWriter;
  const prefs = loadPrefs();
  const params = ctx.params || new URLSearchParams();
  const selectedDate=params.get('date');
  const today=seoulWorkday();
  const relative=relativeBoardRange(params,today,addDays);
  let base = relative?.to||(validDate(selectedDate)?selectedDate:params.has('q')?state.workdate||today:today);
  const qParam = params.get('q') || '';
  let rangeStart=relative?.from||(validDate(params.get('from'))&&params.get('from')<=base?params.get('from'):qParam?addDays(base,-90):base);
  const requestedFrom=params.get('from');
  const ownerKey=()=>JSON.stringify([workspaceSession()?.nonce,workspaceProfile()?.id,workspaceProfile()?.role,workspaceProfile()?.accessRevision]);
  const identity=ownerKey();
  const savedBoard=boardReturn;
  const returning=savedBoard&&history.state?.boardKey===savedBoard.key&&savedBoard.identity===identity&&
    savedBoard.from===rangeStart&&savedBoard.to===base&&Date.now()-savedBoard.at<300000&&!ctx.refreshRange?savedBoard:null;
  boardReturn=null;
  let verifiedDay;
  const badPeriod=!relative&&((requestedFrom&&(!validDate(requestedFrom)||requestedFrom>base))||(selectedDate&&!validDate(selectedDate)));
  const canEdit=nativeWriter;
  const admin=!supabaseMode()||workspaceProfile()?.role==='admin';
  const safeSort=value=>Object.hasOwn(COLS,value)&&(value!=='yard'||canEdit)?value:'date';
  const watchRange=!!relative||rangeStart===base||(rangeStart<=addDays(today,31)&&base>=today);
  let lastSheetChange='',tomorrowMissing=false,latestStatus,failedStatus=false,paintWatch=()=>{},lastFlags=null;
  const statusWindow=status=>({from:rangeStart,to:base,changedAt:sheetWindowVersion(status.days||[],rangeStart,base),flags:reviewVersion(status.days||[],rangeStart,base)});
  const showMissing=()=>{
    const stamp=view.querySelector('#board-read-time');
    if(stamp&&!stamp.querySelector('button')&&stamp.dataset.time)stamp.textContent=stamp.dataset.time+(tomorrowMissing?' · 내일 구글시트 탭 없음 · 자동 확인 중':'');
  };
  const sheetMarkers=new Map();
  function indexMarkers(status){
    for(const d of status.days||[]){
      if(d.status!=='verified')continue;
      sheetMarkers.set(d.day,new Map((d.issues||[]).filter(i=>i.reviewKind==='assignmentMarker'&&i.orderId).map(i=>[i.orderId,i.marker])));
    }
  }
  async function defaultWindow(){
    if(nativeWriter){
      let status;
      try{status=await readSheetStatus();latestStatus=status;indexMarkers(status);failedStatus=false;paintWatch(status,false);}
      catch(e){failedStatus=true;paintWatch(latestStatus,true);throw e;}
      tomorrowMissing=['tomorrow','next-day'].includes(relative?.mode)&&status.days?.some(d=>d.day===base&&d.status==='no_tab');
      return statusWindow(status);
    }
    return ['dispatch','settlement'].includes(workspaceProfile()?.role)?workspaceRpc('mm_board_default_window',{}):null;
  }
  let scoped=supabaseMode();
  const yardAccess=supabaseMode()&&nativeWriter;
  const canCheckMail=yardAccess&&canOpenPage(workspaceProfile()?.role,'mail-flags');
  let mailOnly=canCheckMail&&params.get('mail')==='1';
  async function rangeData(from,to,progress){
    return retryWorkspaceRead(async()=>{
      let data;
      // Reuse only a bounded, isolated day after the server validates access and revision.
      const cached=returning?.day;
      if(cached&&cached.from===from&&cached.to===to&&!hasPendingSupabase()){
        const head=await workspaceRpc('tms_workspace_head',{});
        if(head.revision===cached.revision&&head.baseImportId===cached.baseImportId&&
           ['id','role','accessRevision'].every(k=>head.profile[k]===cached.profile[k])&&ownerKey()===identity)
          data={...cached,records:{dispatch:JSON.parse(cached.json)}};
      }
      data??=await readServerPeriod(from,to,progress,['dispatch'],250);
      if(from===to&&data.records.dispatch.length<=2000&&data.baseImportId!=null&&data.profile?.accessRevision){
        const json=data.json??JSON.stringify(data.records.dispatch);
        if(json.length<=2000000)verifiedDay={from,to,profile:data.profile,revision:data.revision,baseImportId:data.baseImportId,json};
      }
      const masters=await reportMasters(data);
      return {...workspace,dispatch:data.records.dispatch,drivers:masters.drivers,assignments:masters.assignments};
    },()=>progress({retry:true}));
  }
  if(scoped||badPeriod){
    const start=performance.now();
    view.innerHTML=`<section class="card card-pad board-loading"><h2>배차 관리</h2>
      <form class="row"><label>시작일 <input class="input" type="date" name="start" required value="${esc(badPeriod?requestedFrom||base:rangeStart)}"></label>
      <label>종료일 <input class="input" type="date" name="end" required value="${esc(badPeriod?selectedDate||base:base)}"></label>
      <label>검색 <input class="input" name="search" value="${esc(qParam)}" placeholder="거래처·기사·차대번호"></label>
      <button class="btn btn-primary">배차 조회</button></form><div role="alert" class="text-red"></div>
      <p role="status"></p><div class="board-skeleton" aria-hidden="true">일자　 진행·마감　 거래처　 경로　 기사 / 차량　 회전별 편성　 권역</div></section>`;
    const loading=view.firstElementChild,form=loading.querySelector('form'),fields=form.elements;
    const check=()=>{
      const invalid=fields.start.value>fields.end.value;
      for(const input of [fields.start,fields.end])input.setAttribute('aria-invalid',String(invalid));
      loading.querySelector('[role=alert]').textContent=invalid?'시작일이 종료일보다 늦습니다. 기간을 다시 확인하세요.':!fields.start.value||!fields.end.value?'시작일과 종료일을 입력하세요.':'';
      return !(form.querySelector('button').disabled=invalid||!fields.start.value||!fields.end.value);
    };
    const run=()=>{
      if(!loading.isConnected||!check())return;
      const next=new URLSearchParams(params);
      next.delete('follow');next.set('view','manage');next.set('from',fields.start.value);next.set('date',fields.end.value);next.set('q',fields.search.value);
      history.replaceState(history.state,'','#/board?'+next);
      renderBoard(view,{...ctx,params:next});
    };
    let editing=!!badPeriod;
    form.oninput=()=>{editing=true;check();};
    form.onsubmit=e=>{e.preventDefault();run();};
    if(!check()||badPeriod){loading.querySelector('.board-skeleton').hidden=true;return;}
    const progress=loading.querySelector('p');
    let message='선택 기간 배차 조회 중';
    const tick=()=>{progress.textContent=message+' · '+Math.floor((performance.now()-start)/1000)+'초 경과';};
    tick();const clock=setInterval(()=>{if(!loading.isConnected)clearInterval(clock);else tick();},1000);
    const label=document.querySelector('#workdate-label');
    if(label)label.textContent=dateLabel(rangeStart);
    const resources=[...routeStores('crew-check'),'equipment','imports'];
    if(!workspaceStoresReady(resources)){
      const controller=new AbortController();
      const cancel=document.createElement('button');cancel.className='btn';cancel.textContent='조회 취소';
      cancel.onclick=()=>{controller.abort();location.hash='#/work-menu';};loading.append(cancel);
      try{
        await ensureWorkspaceStores(resources,p=>{message='기사·장비·배차 자료 확인 중'+(p.loaded?' · '+nf(p.loaded)+'건':'');tick();},controller.signal);
      }catch(e){
        clearInterval(clock);if(loading.isConnected){progress.textContent='자료 준비 실패 · '+e.message;form.querySelector('button').textContent='다시 조회';}return;
      }finally{cancel.remove();}
      if(!loading.isConnected||controller.signal.aborted)return;
    }
    if(watchRange){
      // Take the sheet watermark before the period snapshot. A slow or failed
      // status read must never block loading the dispatch list.
      const initial=defaultWindow().catch(()=>null);
      const result=await Promise.race([initial,new Promise(resolve=>setTimeout(resolve,800))]);
      if(!loading.isConnected)return;
      lastFlags=result?.flags??ctx.knownFlags??null;
      lastSheetChange=result?(result.changedAt||''):(ctx.knownSheetVersion||'');
    }
    try{state=await rangeData(rangeStart,base,p=>{message=p.retry?(p.message||'배차 연결 재시도 중'):'배차 조회 중 · '+nf(p.loaded)+'행 수신';tick();});}
    catch(e){if(loading.isConnected){progress.textContent='배차 조회 실패 · '+e.message;form.querySelector('button').textContent='다시 조회';}return;}
    finally{clearInterval(clock);}
    if(!loading.isConnected)return;
    if(editing){progress.textContent='조회 조건을 변경했습니다. 배차 조회를 눌러 적용하세요.';return;}
  }
  const owner=view.firstElementChild;
  const orderCustomer=await namesReady;
  if(!view.isConnected||view.firstElementChild!==owner)return;
  const ui = {
    from: rangeStart,
    to: base,
    q: qParam,
    status: '',
    change:CHANGE_FILTERS.some(([k])=>k===params.get('change'))?params.get('change'):'',
    assign:[...(yardAccess?progressKeys:[]),'effective','attention','deskReview','pendingAll','unassigned','followup','sourceMissing','carrier','assigned','planned','exception','notshipped','review','duplicate','closed'].includes(params.get('assign'))?params.get('assign'):'',
    mobileTable:prefs.mobileTable, closing:['sale','purchase','both','open','closed'].includes(params.get('closing'))?params.get('closing'):'', evidence:['yes','no'].includes(params.get('evidence'))?params.get('evidence'):'', origin:params.get('origin')||'', region: params.get('region')||'',brand:boardQueryBrand(params.get('brand'))||params.get('brand')||'',client:params.get('client')||'',
    sort: safeSort(params.get('sort')),
    dir: params.get('dir')==='desc'?'desc':'asc',
    page: 0,
    selectedId: null,
    selected: new Set(),
    split: prefs.split,
    density: prefs.density,
    cols: new Set(prefs.cols),
    full: false,
  };
  if(returning){Object.assign(ui,returning.filters);returning.day=null;}
  if(!yardAccess)ui.cols.delete('shipping');
  else if(!prefs.shippingPreference)ui.cols.add('shipping');
  ui.cols.add('status');let period=null,closingFlags=new Map(),closingState='확인 중',closingReady=false,closingRequest=0,fleetLinks=createFleetLinks(state.drivers,state.equipment);
  let overlay = new Map(),tripPerformance=null,visibleTripPerformance=null,ledger=null;
  const effectiveRow=r=>{if(ledger?.byId.has(r.id))return ledger.byId.get(r.id).row;const p=overlay.get(r.id);return p&&p.date===r.date?{...r,driver:p.driverName,driverId:p.driverId,vehicleNo:p.vehicleNo,turn:p.turn??r.turn}:r;};
  let allRows = [];
  let vinBatch=null,selectPasted=false;

  const lastImport = state.imports[0];
  view.innerHTML = `
    ${supabaseMode()&&canEditBoard(workspaceProfile()?.role)&&workspaceProfile()?.role!=='admin'?'<div class="row"><a href="#/board?view=edit-orders&date='+base+'" class="btn btn-primary">배차 등록·수정</a><small>직접 등록 및 개별 수정</small></div>':''}
    <div id="board-quick"><div class="mm-density" role="group" aria-label="행 높이" id="btn-density">${[['compact','촘촘히'],['normal','보통'],['roomy','넓게']].map(([key,text])=>'<button type="button" data-density="'+key+'" aria-pressed="'+(ui.density===key)+'">'+text+'</button>').join('')}</div><button type="button" id="board-tools-toggle" class="btn btn-sm" aria-expanded="false">업무 도구 · 상세 필터</button><button class="btn btn-sm" id="board-review-list"></button><button type="button" class="btn btn-sm" id="board-list-jump">목록 ↓</button><span id="board-review-info" role="status"></span></div>
    <section class="dispatch-actions no-print" aria-label="배차 업무">
      <div class="dispatch-commands">
        <div role="group" aria-label="조회와 점검">
          ${yardAccess?'<button class="btn btn-primary" id="board-mvms">미출고 조회</button>':''}
          ${canEdit?'<button class="btn" id="btn-duplicates">VIN 중복 점검</button>':''}
        </div>
        ${yardAccess?`<div role="group" aria-label="안내와 연락">
          ${canOpenPage(workspaceProfile()?.role,'customer-share')?'<a class="btn" id="board-customer" href="#/customer-share?tab=showrooms&day='+base+'">고객사 안내</a>':''}
          ${urgentButton()}
        </div>`:''}
        <div role="group" aria-label="자료 등록">
          <button class="btn" id="btn-google-import" ${admin?'':'hidden disabled'}>${icon('cloud')} 구글시트 불러오기</button>
          ${canEdit&&supabaseMode()?'<button type="button" class="btn" id="btn-sheet-history">시트 변경 이력</button>':''}
          ${canEdit?'<button class="btn btn-primary" id="board-files" aria-expanded="false" aria-controls="board-file-tools">'+icon('upload')+' 엑셀 등록 ▾</button>':'<button class="btn" id="btn-template">배차표 양식</button>'}
        </div>
      </div>
      ${canEdit?`<div id="board-file-tools" hidden>
        <div><button class="btn btn-primary" id="btn-upload">배차표 엑셀 등록</button><button class="btn btn-ghost" id="btn-template">${icon('download')} 양식 받기</button></div>
        ${yardAccess?'<button class="btn" id="board-yard-upload">상품차량 위치만 등록</button>':''}
        <button class="btn" id="btn-historical-upload">${admin?'과거 배차 대조·등록':'과거 배차 대조'}</button>
      </div>`:''}
    </section>
    ${yardAccess?'<button class="btn btn-danger" id="board-sona-conflict" hidden></button>':''}
    <div id="board-mail" hidden></div><div id="page-banner"></div><details class="op-board-details"><summary>상세 집계 · 상태 기준 · 변경 내역</summary><div class="board-metrics" id="dispatch-extra"></div>${operatingLegend()}<small id="board-safety-basis" role="status"></small>${regionLoadError?`<p class="badge amber">${esc(regionLoadError)} · 권역은 최신 전환표 확인이 필요합니다.</p>`:''}<a class="btn btn-ghost" href="#/destination-regions">도착지·권역 전환표</a><p class="small muted layout-margin-10px-0-c45e28">원장 행 수·유효 운송 대수·회전별 배차 건수는 구분합니다. 유효 대수 = 배정 + 기사 섭외 필요 + 별도 확인이며, 취소·미출고·지원, 동일 내용 중복, 자료 확인 대상은 제외합니다. 대시보드와 같은 날짜로 대조하세요. 표의 원본 행은 보존합니다.</p><details id="board-trip-details" class="card card-pad layout-margin-bottom-12px-b56987"><summary><b>회전별 배차 묶음 보기 · VIN별 상세 연결</b></summary><div id="board-trip-groups"></div></details>
    <div class="card card-pad layout-margin-bottom-12px-b56987"><div id="board-change-tabs" class="row layout-gap-8px-19678f" aria-label="배차 변경 구분"></div><p class="tiny muted layout-margin-top-8px-43a97f">선택한 운송일 범위의 원장 건수 · 날짜 변경은 수정에도 포함됩니다. 아래 배정 상태 필터와 함께 사용할 수 있습니다. 운송 취소와 재배차를 위한 배정 해제는 구분합니다.</p></div>
    </details><div class="op-closing-note" id="board-closing-status" role="status"></div><div id="board-scope" class="small strong" role="status"></div><div class="board-metrics dispatch-overview" id="summary"></div>
    <div id="board-sheet-watch" hidden></div>
    ${yardAccess?'<div id="board-tracking" aria-label="배차 후 확인"></div>':''}
    <div class="board-toolbar card">
      <div class="board-toolbar-line">
        ${searchInput('f-q', '거래처·도착지·VIN·기사·차량 검색 (복수는 쉼표)', ui.q)}
        <div class="date-range">${icon('calendar')}<input class="input input-sm" type="date" id="f-from" aria-label="조회 시작일" value="${ui.from}"><span class="muted">~</span><input class="input input-sm" type="date" id="f-to" aria-label="조회 종료일" value="${ui.to}"></div><button type="button" class="btn btn-sm" id="board-read">배차 조회</button><small class="muted" id="board-read-time"></small><span id="board-dates-note" role="alert"></span>
        <div class="seg" id="range-seg">
          <button data-range="today" class="${relative?.mode==='today' ? 'active' : ''}">오늘</button>
          <button type="button" data-range="tomorrow" title="내일 하루만 조회" class="${relative?.mode==='tomorrow' ? 'active' : ''}">내일</button>
          <button type="button" data-range="next-day" title="오늘부터 내일까지 조회" aria-label="+1일 · 오늘부터 내일까지 조회" class="${relative?.mode==='next-day' ? 'active' : ''}">+1일</button>
          <button data-range="7" class="${ui.from === addDays(ui.to, -6) ? 'active' : ''}">7일</button>
          <button data-range="30" class="${ui.from === addDays(ui.to, -29) ? 'active' : ''}">30일</button>
          <button data-range="all">전체</button>
        </div>
        ${canCheckMail?'<button type="button" id="f-mail" class="btn btn-sm" aria-controls="tbody" aria-pressed="false">메일 특이사항만</button>':''}
        <select class="select select-sm" id="f-assign" aria-label="배정 상태">
          <option value="">전체 배차</option>
          <option value="effective">유효 운송</option><option value="deskReview">업체 의뢰 및 별도 확인</option><option value="attention">변경·취소·중복 검토</option>
          <option value="pendingAll">배정 미확정 전체</option><option value="unassigned">기사 섭외 필요 · 사유 없음</option><option value="followup">별도 확인</option><option value="sourceMissing">원본 대조 제외 · 누락·구간 변경</option><option value="carrier">업체 의뢰 · 실기사 입력 대기</option>
          ${yardAccess?progressOptions:''}<option value="assigned">배차 완료</option><option value="closed">매출·매입 마감 포함</option>
          <option value="planned">가배차 확정</option>
          <option value="exception">취소·미출고·지원</option><option value="notshipped">미출고만</option><option value="review">자료 확인</option><option value="duplicate">동일 중복</option>
        </select>
        <select class="select select-sm" aria-label="마감 여부" id="f-close"><option value="">마감 여부 전체</option><option value="closed">한쪽 이상 마감</option><option value="sale">매출만 마감</option><option value="purchase">매입만 마감</option><option value="both">양쪽 마감</option><option value="open">양쪽 미마감</option></select><select class="select select-sm" aria-label="마감 자료" id="f-evidence"><option value="">마감 자료 전체</option><option value="yes">자료 있음</option><option value="no">자료 없음</option></select><button class="btn btn-sm btn-ghost" id="f-close-refresh">마감 자료 새로 고침</button><select class="select select-sm" id="f-region" hidden aria-label="도착 권역"><option value="">전체 권역</option></select>
        <div class="toolbar-spacer"></div>
        <div class="toolbar-actions">
          <button class="btn btn-sm btn-ghost" id="board-mobile-toggle">${ui.mobileTable?'카드 보기':'표 보기'}</button>
          <button class="btn btn-sm btn-ghost" id="btn-columns" title="목록에 표시할 열 선택">${icon('columns')} 표시할 열</button>
          <button type="button" class="btn btn-sm btn-ghost" id="btn-split">${icon('split')} <span>분할 보기</span></button>
          <button class="btn btn-sm btn-ghost" id="btn-full" title="메뉴를 접고 배차판을 넓게 표시">${icon('maximize')} 집중</button>
        </div>
      </div>
      <div class="board-toolbar-line board-toolbar-sub board-month">
        <div id="vin-paste-result" hidden><span role="status"></span> <button type="button" class="btn btn-sm btn-ghost" id="vin-paste-clear">목록 검색 해제</button></div>
        <strong class="small">월별 조회</strong>
        <div class="date-strip" role="group" aria-label="배차 월 선택" id="month-strip"></div>
      </div>
      <div class="board-toolbar-line board-toolbar-sub">
        <div class="date-strip" role="group" aria-label="배차 일자 선택" id="date-strip"></div>
        <div class="toolbar-spacer"></div>
        <span class="small muted" id="result-meta"></span>
      </div>
    </div>
    <div id="board-regions" role="group" aria-label="도착 권역별 오더" class="dispatch-region-strip">
      <strong>도착 권역</strong>
      <div class="dispatch-region-options"></div>
      <span>페이지당 최대 500건</span>
    </div>
    <div class="board-work board-mode" id="board-work">
      <div class="board-panel">
        <div class="board-actionbar">
          <div class="row layout-gap-7px-0b797e">
            <button class="btn btn-sm btn-ghost" id="btn-select-unassigned">${icon('check')} 섭외 대상 선택</button>
            <span id="board-page-top"></span>
            <button class="btn btn-sm btn-ghost" id="btn-export">${icon('download')} 내보내기</button>
          </div>
          <div class="row layout-gap-6px-3f0497">
            <span class="tiny muted" id="scroll-hint">Enter 상세 · Alt+Enter 상태 · Shift+Space 선택</span>
            <details class="board-more" ${canEdit?'':'hidden'}><summary class="btn btn-sm">⋯ 더보기</summary><div>
            <button class="btn btn-danger" id="btn-unassign-all" disabled>선택 배정 해제</button>
            <button class="btn btn-danger" id="btn-clean" ${admin?'':'hidden disabled'}>기간 삭제</button></div></details>
            <button class="icon-btn" id="btn-scroll-top" title="맨 위로" aria-label="맨 위로">${icon('arrowUp')}</button>
          </div>
        </div>
        <div class="bulkbar hidden" id="bulkbar">
          <span class="bulk-count"><b id="bulk-n">0</b>건 선택</span>
          <button class="btn btn-xs btn-primary" id="bulk-assign">${icon('users')} 기사 일괄 배정</button>
          <button class="btn btn-xs btn-ghost" id="bulk-export">${icon('download')} 선택 엑셀</button>
          ${supabaseMode()&&workspaceProfile()?.role==='admin'?'<button class="btn btn-xs btn-primary" id="gm-prepare">광명 상차 묶음 지정</button><button class="btn btn-xs" id="gm-withdraw">미사용 묶음 회수</button>':''}
          ${supabaseMode()&&nativeWriter?'<button class="btn btn-xs btn-primary" id="bulk-partner">협력사에 전달</button>':''}
          <button class="btn btn-xs btn-ghost" id="bulk-clear">선택 해제</button>
          <span class="tiny muted" id="bulk-note"></span>
        </div>
        <div class="table-wrap board-table-wrap">
          <div id="board-undo" role="status" hidden></div>
          <div class="table-scroll board-scroll" id="board-scroll" tabindex="-1">
            <table class="data board-table ${ui.density}" id="tbl">
              <colgroup id="cols"></colgroup>
              <thead id="thead"></thead>
              <tbody id="tbody"></tbody>
            </table>
          </div>
          <div class="table-foot" id="board-foot"></div>
        </div>
      </div>
      <aside class="board-side" id="board-side" aria-label="배차 상세" hidden></aside>
    </div>
    <details class="section import-history">
      <summary>${icon('database')} 가져오기 이력 <span class="tiny muted">파일 단위로 되돌리기</span></summary>
      <div class="table-wrap layout-margin-top-10px-df9281">
        <table class="data">
          <thead><tr><th>파일</th><th>가져온 시각</th><th class="num">신규</th><th class="num">갱신</th><th>기간</th><th></th></tr></thead>
          <tbody id="import-body"></tbody>
        </table>
      </div>
    </details>
  `;

  const boardRoot=view.querySelector('#board-work');
  const tools=view.querySelector('#board-tools-toggle');
  function expandTools(on){
    tools.setAttribute('aria-expanded',String(on));
    tools.textContent=on?'업무 도구 접기':'업무 도구 · 상세 필터';
    boardRoot.closest('#view')?.classList.toggle('board-lean',!on);
  }
  expandTools(!!(ui.closing||ui.evidence||ui.change||params.get('mail')));
  tools.onclick=()=>expandTools(tools.getAttribute('aria-expanded')!=='true');
  view.querySelector('#board-list-jump').onclick=()=>boardRoot.scrollIntoView({block:'start'});
  const splitButton=view.querySelector('#btn-split');
  const splitWidth=matchMedia('(min-width: 960px)');
  const splitActive=()=>ui.split && splitWidth.matches;
  boardRoot.classList.toggle('mobile-table',!!ui.mobileTable);
  $('#board-mobile-toggle').onclick=()=>{
    ui.mobileTable=!ui.mobileTable;savePrefs(ui);
    boardRoot.classList.toggle('mobile-table',ui.mobileTable);
    $('#board-mobile-toggle').textContent=ui.mobileTable?'카드 보기':'표 보기';
    renderHeader();syncSelection();
  };
  if(scoped){const line=view.querySelector('#board-safety-basis');workspaceRpc('tms_workspace_manifest').then(m=>{
    if(line.isConnected&&m.profile?.stores?.includes('safety')&&Number.isSafeInteger(m.counts?.safety))line.textContent='안전점검 기록 '+nf(m.counts.safety)+'건';
  }).catch(()=>{if(line.isConnected)line.textContent='안전점검 건수 조회 지연';});}
  const shipping=yardAccess?boardShipping(boardRoot,()=>ready()?{
    ledger,gm:id=>gmBoard[id],rows:ledger.summary.counted.filter(r=>{
      const b=reviewBasis[r.date],flag=b?.orders?.[r.id]||b?.separate?.[r.id];
      return !['sourceMissing','dateMoved','routeChanged'].includes(flag);
    }).map(effectiveRow)
  }:null):null;
  const yard=mountBoardYard(boardRoot,yardAccess,shipping?.locations,()=>ledger?.summary.counted||[],shipping?.report);
  const noticeBrands=new Set(BRANDS.map(canonicalProductBrand));
  const boardDay=()=>state.dispatch.find(r=>r.id===ui.selectedId)?.date||ui.to||base;
  view.querySelector('#urgent-open')?.addEventListener('click',()=>openUrgent({date:ui.from||boardDay(),end:ui.to||boardDay(),brand:ui.brand||boardQueryBrand(ui.q),client:ui.client}));
  const showMvms=async(day,review=false)=>{
    if(!ledger || day<ui.from || day>ui.to)return toast('배차 조회를 먼저 완료하세요.','warn');
    await reviewLoad;
    if(!boardRoot.isConnected||!ledger||day<ui.from||day>ui.to)return;
    const status=latestStatus?.days?.find(d=>d.day===day);
    const basis=ready()&&!failedStatus&&!['failed','no_tab'].includes(status?.status)&&reviewBasis[day];
    const scope=releaseScope(day,state.dispatch,basis);
    if(!scope)return toast('선택일 구글시트 대조 미확인 · 미출고 집계를 보류합니다. 배차 조회 후 다시 열어 주세요.','warn');
    const slots=new Map();
    for(const group of formationGroups(day,state).groups){
      for(const row of group.orders)slots.set(row.id,{rank:slots.size,driver:group.driverName,turn:group.turn});
    }
    const orders=ledger.summary.counted.filter(r=>r.date===day&&scope.eligible(r)).map(r=>({...effectiveRow(r),formationSlot:slots.get(r.id)}));
    openMvms(day,orders,(...args)=>{yard.sync(...args);shipping?.refresh();},review,scope);
  };
  if(yardAccess){
    $('#board-mvms').onclick=()=>showMvms(boardDay());
    $('#board-sona-conflict').onclick=()=>showMvms(ui.from,true);
  }
  if(yardAccess)$('#board-yard-upload').onclick=()=>openProductYard(boardDay(),day=>yard.invalidate(day));
  let preparation=null;
  async function wholeWorkspace(){
    if(!supabaseMode())return true;
    if(preparation)return false;
    try{
      if(!workspaceStoresReady(routeStores('board'))){
        const status=view.querySelector('#board-closing-status');
        preparation=ensureWorkspaceStores(routeStores('board'),()=>{if(status.isConnected)status.textContent='편집에 필요한 원장 자료 확인 중…';});
        await preparation;
      }
      if(!boardRoot.isConnected)return false;
      state=workspace;
      if(scoped){scoped=false;period=null;resetView(true);await reviewLoad;}
      return boardRoot.isConnected;
    }catch(error){toast('원장 준비 실패 · '+error.message,'error');return false;}
    finally{preparation=null;}
  }
  if(scoped)$('#board-read-time').textContent='조회 완료 '+new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
  if(scoped&&watchRange){
    const stamp=view.querySelector('#board-read-time');
    let lastInteraction=0,lastCheck=Date.now(),changed=false;
    const watchHost=view.querySelector('#board-sheet-watch'),tomorrow=addDays(today,1);
    if(canEdit&&watchHost){
      watchHost.hidden=false;
      paintWatch=setupSheetWatch(watchHost,{tomorrow,selected:base,admin,inRange:rangeStart<=tomorrow&&base>=tomorrow,
        onComplete:async job=>{
          lastCheck=0;
          try{await defaultWindow();}catch{/* Displayed in the status panel. */}
          if(!stamp.isConnected||job.day<rangeStart||job.day>base)return;
          changed=true;
          notify();
        }});
      paintWatch(latestStatus,failedStatus);
    }
    stamp.dataset.time=stamp.textContent;showMissing();
    const active=()=>stamp.isConnected&&!document.hidden;
    function noteInteraction(){lastInteraction=Date.now();}
    const panel=stamp.closest('.board-toolbar').parentElement;
    panel.addEventListener('pointerdown',noteInteraction);
    panel.addEventListener('keydown',noteInteraction);
    const blocked=()=>hasPendingSupabase()||document.querySelector('[aria-modal="true"],dialog[open]');
    const busy=()=>working||preparation||changes.size||watchHost?.querySelector('details[open]')||blocked()||Date.now()-lastInteraction<60000||ui.selected.size||ui.selectedId||vinBatch||ui.page||ui.q||ui.assign||ui.change||ui.closing||ui.evidence||ui.origin||ui.region||ui.brand||ui.status
      ||view.querySelector('#f-from').value!==rangeStart||view.querySelector('#f-to').value!==base
      ||view.contains(document.activeElement)&&document.activeElement.matches('input,select,textarea');
    const rollover=()=>relative&&seoulWorkday()!==today;
    watchDispatchClock(stamp,async()=>{
      if(!active())return;
      if(!rollover()&&Date.now()-lastCheck>=15000){
        lastCheck=Date.now();
        try{
          const next=await defaultWindow();
          if(!active())return;
          const flagsChanged=next?.flags!=null&&next.flags!==(lastFlags??'');
          if(next?.flags!=null)lastFlags=next.flags;
          changed=changed||validDate(next?.from)&&validDate(next?.to)&&(flagsChanged||(next.changedAt||'')!==lastSheetChange);
          if(!changed)showMissing();
          else lastSheetChange=next.changedAt||'';
        }catch{ /* Midnight still advances when the status endpoint is down. */ }
      }
      if(!rollover()&&!changed)return;
      if(!busy()){await renderBoard(view,{...ctx,knownSheetVersion:rollover()?'':lastSheetChange,knownFlags:rollover()?null:lastFlags});return;}
      notify();
    });
    function notify(){
      const shortcut=document.createElement('button');
      shortcut.type='button';shortcut.className='btn btn-primary btn-sm';
      shortcut.textContent=rollover()?'날짜 변경 · '+({today:'오늘',tomorrow:'내일','next-day':'오늘·내일'}[relative.mode])+' 다시 조회':'시트 대조 결과 · 다시 조회';
      shortcut.onclick=()=>{
        if(working||preparation||blocked())return toast('작업을 저장하고 열린 창을 닫은 후 다시 조회하세요.','warn');
        if((ui.selected.size||vinBatch)&&!confirm('현재 선택을 해제하고 다시 조회할까요?'))return;
        view.querySelector('#board-read').click();
      };
      stamp.replaceChildren(shortcut);
    }
  }
  function validateDates(){
    const start=$('#f-from'),end=$('#f-to'),invalid=!validDate(start.value)||!validDate(end.value)||start.value>end.value;
    const dirty=start.value!==ui.from||end.value!==ui.to;
    const note=$('#board-dates-note');
    note.textContent=invalid?(start.value&&end.value?'시작일이 종료일보다 늦습니다. 기간을 다시 확인하세요.':'시작일과 종료일을 입력하세요.') : dirty?'배차 조회를 눌러 변경한 기간을 적용하세요.':'';
    if((invalid||dirty)&&ui.from&&ui.to)note.textContent+=' 현재 목록 '+ui.from+' ~ '+ui.to;
    note.classList.toggle('text-red',invalid);
    for(const input of [start,end])input.setAttribute('aria-invalid',String(invalid));
    $('#board-read').disabled=invalid;
    $('#btn-clean').disabled=!admin||invalid||dirty;
    $('#btn-unassign-all').disabled=!canEdit||invalid||dirty||!ui.selected.size||!ready()||ui.assign==='sourceMissing';
    return !invalid;
  }
  $('#board-read').onclick=()=>{
    if(!validateDates())return;
    const from=$('#f-from').value,to=$('#f-to').value;
    if(!validDate(from)||!validDate(to)||from>to)return toast('조회 시작일과 종료일을 확인하세요.','warn');
    const dates=relative&&from===rangeStart&&to===base?{follow:relative.mode}:{date:to,from};
    const params=new URLSearchParams({...dates,view:'manage',sort:ui.sort,dir:ui.dir,closing:ui.closing,evidence:ui.evidence,q:ui.q,assign:ui.assign,change:ui.change,region:ui.region,brand:ui.brand,client:ui.client,origin:ui.origin});
    if(mailOnly)params.set('mail','1');else params.delete('mail');
    history.replaceState(history.state,'','#/board?'+params);
    renderBoard(view,{...ctx,params,refreshRange:true});
  };
  $('#f-assign').value=ui.assign;
  const brandFilter=document.createElement('select');
  brandFilter.className='select select-sm';brandFilter.setAttribute('aria-label','브랜드');
  for(const name of ['',...new Set([...boardBrands,...state.dispatch.map(boardBrand)])])brandFilter.add(new Option(name||'전체 브랜드',name));
  brandFilter.value=ui.brand;ui.brand=brandFilter.value;
  const clientFilter=document.createElement('select');
  clientFilter.className='select select-sm';clientFilter.setAttribute('aria-label','거래처');
  clientFilter.add(new Option('전체 거래처',''));
  for(const c of [...new Set([ui.client,...state.dispatch.map(r=>String(r.customer||'').trim())].filter(Boolean))].sort())clientFilter.add(new Option(c,c));
  clientFilter.value=ui.client;
  clientFilter.onchange=()=>{ui.client=clientFilter.value;resetView();};
  $('#f-region').before(brandFilter,clientFilter);
  if(ui.origin){
    const chip=document.createElement('button');
    chip.dataset.originChip='';chip.type='button';chip.className='btn btn-sm btn-ghost';
    chip.textContent='출발지 · '+ui.origin+' ×';chip.title='출발지 필터 해제';
    chip.onclick=()=>{
      ui.origin='';chip.remove();
      const params=new URLSearchParams(location.hash.split('?')[1]);params.delete('origin');
      history.replaceState(history.state,'','#/board'+(params.size?'?'+params:''));
      resetView();
    };
    $('#f-region').before(chip);
  }
  brandFilter.onchange=()=>{ui.brand=brandFilter.value;resetView();};
  if (!scoped&&!state.dispatch.length) $('#page-banner').innerHTML = banner('아직 배차 데이터가 없습니다. 기존 배차판 파일을 업로드하면 바로 분석과 가배차를 사용할 수 있습니다.', 'warn');
  else if (lastImport) $('#page-banner').innerHTML = `<div class="insight layout-margin-bottom-10px-e885e4">${icon('check')}<div class="small">최근 <b>${esc(lastImport.fileName)}</b> · 신규 ${nf(lastImport.inserted)} · 갱신 ${nf(lastImport.updated)} · <span class="tiny">${esc(lastImport.sheets?.slice(0, 2).join(', ') || '')}</span></div></div>`;

  /* ---------------- data ---------------- */
  let reviewUnavailable=false,reviewBasis=null,reviewLoad=Promise.resolve();
  const queueReason=r=>pendingReview(effectiveRow(r),reviewBasis)||(!r.driver&&!r.driverId&&!r.manualAssignmentClearedAt&&sheetMarkers.get(r.date)?.has(r.id)?'waiting':'');
  const progress=yardAccess?boardProgress($('#board-tracking'),yard,()=>resetView(true),queueReason):null;
  const ready=()=>!!reviewBasis&&!reviewUnavailable;
  function showCategory(key){
    if(!ready()&&key)return;
    if(progressKeys.includes(key)&&progress?.missing(key))return;
    if(key==='sourceMissing'&&ui.assign!=='sourceMissing'){
      for(const k of ['brand','client','origin','region','closing','evidence','status'])ui[k]='';
      for(const el of [brandFilter,clientFilter,$('#f-region'),$('#f-close'),$('#f-evidence')])el.value='';
      view.querySelector('[data-origin-chip]')?.remove();mailOnly=false;
    }
    ui.assign=ui.assign===key?'':key;
    ui.change='';ui.selected.clear();
    $('#f-assign').value=ui.assign;resetView();
  }
  $('#summary').onclick=e=>{const b=e.target.closest('[data-category]');if(b)showCategory(b.dataset.category);};
  $('#board-review-list').onclick=()=>showCategory('sourceMissing');
  if(progress)$('#board-tracking').onclick=e=>{
    if(e.target.closest('[data-update]')){shipping?.refresh();return progress.update();}
    const btn=e.target.closest('[data-progress]');if(btn)showCategory(btn.dataset.progress);
  };
  const eligible=r=>ready()&&!separatedOrder(r,reviewBasis)&&ledger.byId.get(r.id)?.kind==='pending'&&!ledger.byId.get(r.id)?.duplicate&&!queueReason(r);
  const mailPanel=view.querySelector('#board-mail');
  const tripDelay=document.createElement('small');tripDelay.className='mf-trip-delay';mailPanel.before(tripDelay);
  let mailIndex=new Map(),mailRun=0,mailCount=null,mailError=false;
  const mailButton=view.querySelector('#f-mail');
  function paintMailFilter(){
    if(!mailButton)return;
    const count=mailProgress||(mailCount===null?(mailError?'다시 확인':'확인 중'):nf(mailCount)+'건'+(mailError?' · 일부 미확인':''));
    mailButton.textContent=(mailOnly?'✓ ':'')+'메일 특이사항만 · '+count;
    mailButton.classList.toggle('btn-primary',mailOnly);
    mailButton.setAttribute('aria-pressed',String(mailOnly));
    mailButton.title='조회 기간에 메일과 연결된 배차 수(판단 완료 포함) · '+(mailOnly?'다시 누르면 해제':'현재 조건에서 해당 배차만 보기');
  }
  if(mailButton)mailButton.onclick=()=>{
    mailOnly=!mailOnly;
    const url=new URLSearchParams(location.hash.split('?')[1]);
    if(mailOnly)url.set('mail','1');else url.delete('mail');
    history.replaceState(history.state,'','#/board?'+url);
    resetView();
  };
  const mailEntries=r=>mailIndex.get(JSON.stringify([r.id,r.date,String(r.vin||'').trim().toUpperCase()]))||[];
  const mailFor=r=>[...new Set(mailEntries(r).map(x=>(x.held?'보류 · ':'')+x.summary))];
  const mailHeld=r=>mailEntries(r).some(x=>x.held);
  function mailNote(r){
    const entries=sortedMail(r);
    const tooltip=esc(mailFor(r).join(' / '));
    return mailTags(entries).map(t=>'<span class="mf-note'+(entries.some(x=>x.held&&mailTag(x)===t)?' mf-stop':'')+'" title="'+tooltip+'">'+esc(t)+'</span>').join('');
  }
  let mailChecks=new Map();
  const mailKey=r=>JSON.stringify([r.id,r.date,String(r.vin||'').trim().toUpperCase()]);
  const assessmentFor=r=>mailChecks.get(mailKey(r));
  const mailStatus=r=>{
    if(mailEntries(r).every(x=>x.trip))return '운송 참고';
    const check=assessmentFor(r);
    return check?.verdict==='normal'?'정상 배차 가능':check?.verdict==='review'?'추가 확인 필요':check?.recheck?'재확인 필요':'판단 대기';
  };
  const mailWhen=t=>t?new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'';
  const sortedMail=r=>mailEntries(r).slice().sort((a,b)=>Number(!!b.held)-Number(!!a.held)||Number(b.summary.startsWith('운송 일정 변경'))-Number(a.summary.startsWith('운송 일정 변경'))||Date.parse(b.at)-Date.parse(a.at));
  function mailBadge(r){
    if(!mailEntries(r).length)return '';
    const first=sortedMail(r)[0],held=mailHeld(r),check=assessmentFor(r);
    const danger=held||check?.verdict==='review';
    const title=held?'메일 보류 · 자동문자 중지':first.trip?'운송 참고':first.summary.startsWith('운송 일정 변경')?'메일 · 일정 변경':'메일 특이사항';
    return '<button type="button" data-order-detail class="mf-marker mf-inspect '+(danger?'mf-stop':check?.verdict==='normal'?'mf-clear':'mf-wait')+'" title="'+esc(mailFor(r).join(' / '))+'"><span>'+title+' '+esc(mailTag(first))+'</span><strong>'+mailStatus(r)+'</strong></button>';
  }
  const reviewBoxes=new Set();
  function refreshReviewBox(box){
    if(!box.isConnected){reviewBoxes.delete(box);return;}
    if(box.dataset.saving)return;
    const r=allRows.find(x=>String(x.id)===box.dataset.mailInspect);
    if(!r||box.dataset.orderKey!==mailKey(r)||!mailEntries(r).length){
      box.replaceChildren();box.hidden=true;delete box.dataset.current;return;
    }
    const check=assessmentFor(r),held=mailHeld(r),events=sortedMail(r);
    const signature=JSON.stringify([check?.stamp,events]);
    if(box.dataset.current===signature)return;
    box.dataset.current=signature;
    box.hidden=false;
    box.className='mf-judgment '+(held||check?.verdict==='review'?'mf-caution':check?.verdict==='normal'?'mf-done':'');
    box.innerHTML='<div class="mf-judgment-head"><b>메일 특이사항</b><strong>'+mailStatus(r)+'</strong></div>'+
      '<div>현재 운송일 <b>'+esc(r.date)+'</b> · '+esc(r.vin)+'</div>'+
      events.map(x=>'<div class="mf-event"><b>'+(x.trip?esc(x.summary):esc(mailTag(x))+' · '+esc(x.summary))+'</b><small>'+esc((x.trip?'운송 특이사항 접수 ':x.auto?'공용 메일 수신 ':'승인 공유 ')+mailWhen(x.at))+'</small></div>').join('')+
      (r.note?'<p>기존 비고 · '+esc(r.note)+'</p>':'')+
      (held?'<p class="mf-held-text">자동문자 중지 중입니다. 관리자만 메일 특이사항에서 보류를 해제할 수 있습니다.</p>':'')+
      (check?.at?'<p>'+esc((check.actor||'담당자')+' 확인 · '+mailWhen(check.at))+'</p>':check?.recheck?'<p>이전 판단 뒤 메일 또는 배차가 변경되었습니다.</p>':'')+
      (check?.stamp&&canEdit?'<div class="mf-decide"><button type="button" data-verdict="normal" aria-pressed="'+(check.verdict==='normal')+'">정상 배차 가능</button><button type="button" data-verdict="review" aria-pressed="'+(check.verdict==='review')+'">추가 확인 필요</button></div><small>담당자 판단만 기록합니다. 배차 상태·일자와 문자 보류는 유지됩니다.</small>':'')+
      '<div role="status"></div>';
    box.onclick=async ev=>{
      const btn=ev.target.closest('[data-verdict]');
      if(!btn||box.dataset.saving||btn.dataset.verdict===check?.verdict||!mailPanel.isConnected)return;
      const busy=v=>box.querySelectorAll('button').forEach(b=>b.disabled=v);
      const result=box.querySelector('[role=status]');
      busy(true);box.dataset.saving='1';result.textContent='판단을 저장하는 중…';
      try{
        const saved=await workspaceRpc('mm_mail_flags',{p_input:{op:'judge',id:check.id,day:check.day,vin:check.vin,stamp:check.stamp,verdict:btn.dataset.verdict}},{timeoutMs:8000});
        if(!saved?.ok)throw Error('판단 저장 결과를 확인하세요.');
        result.textContent='저장 완료 · 표시 갱신 중';
        toast('담당자 판단을 기록했습니다.','success');
      }catch{
        result.textContent='저장 결과를 확인하지 못했습니다. 최신 배차와 메일을 확인하세요.';
        toast('메일과 배차를 다시 조회합니다. 최신 확인 결과를 확인하세요.','warn');
      }finally{
        delete box.dataset.saving;busy(false);await checkMail(true);
      }
    };
  }
  function bindMailReview(root){
    const box=root.querySelector('[data-mail-inspect]');
    if(!box)return;
    reviewBoxes.add(box);refreshReviewBox(box);
  }

  let mailProgress='',mailActive='',mailRetry;
  async function checkMail(force=false){
    if(!yardAccess||!canOpenPage(workspaceProfile()?.role,'mail-flags')||!mailPanel.isConnected||document.hidden)return;
    const from=ui.from,to=ui.to,key=from+'~'+to;
    if(!validDate(from)||!validDate(to)||(!force&&mailActive===key))return;
    clearTimeout(mailRetry);
    mailActive=key;
    const n=++mailRun;
    const current=()=>mailPanel.isConnected&&n===mailRun&&from===ui.from&&to===ui.to;
    function progress(step,label){
      if(!current())return;
      mailProgress='확인 중 '+step+'/3';
      paintMailFilter();
      tripDelay.textContent='메일 특이사항 '+mailProgress+' · '+label;
      tripDelay.setAttribute('role','status');
      tripDelay.classList.remove('mf-trip-delay');
    }
    progress(1,'메일과 운송 시트 조회');
    const next=new Map(),checks=new Map(),errors=[],missing=new Set();
    let done=0,retry=false;
    async function fetchPart(sheet){
      const title=sheet?'운송 시트':'메일';
      try{
        const data=await (sheet?workspaceRpc('mm_trip_flags',{p:{op:'board',from,to}},{timeoutMs:8000}):workspaceRpc('mm_mail_flags',{p_input:{op:'board',from,to}},{timeoutMs:8000}));
        if(!Array.isArray(data?.rows)||data.disabled)throw Object.assign(Error(),{status:data?.disabled?403:502});
        if(sheet&&(!data.ok||Date.now()-Date.parse(data.ok)>1500000))errors.push('운송 시트 원본 갱신 지연 · 직전 수신 자료');
        return data;
      }catch(e){
        const denied=e.status===401||e.status===403||e.code==='42501'||/로그인.*(만료|변경|해제)|다시 로그인/.test(e.message);
        if(!denied){
          missing.add(sheet);retry=retry||!!(e.retryable||!e.status||e.status>=500);
        }
        errors.push(title+' '+(denied?'로그인·권한 확인':e.code==='read_timeout'||e.code==='57014'?'응답 시간 초과':navigator.onLine===false?'오프라인':'조회 실패'));
        return null;
      }finally{
        if(++done===1)progress(2,(sheet?'메일':'운송 시트')+' 응답 대기');
      }
    }
    const [result,trip]=await Promise.all([fetchPart(false),fetchPart(true)]);
    if(!current())return;
    progress(3,'배차 일자·VIN 대조 및 비고 반영');
    await new Promise(resolve=>setTimeout(resolve,0));
    if(!current())return;
    for(const c of result?.checks||[])checks.set(JSON.stringify([c.id,c.day,c.vin]),c);
    let kept=false;
    for(const [k,old] of mailIndex){
      const keep=old.filter(x=>missing.has(!!x.trip));
      if(keep.length){next.set(k,keep);kept=true}
    }
    for(const row of [...(result?.rows||[]),...(trip?.rows||[])]){
      const k=JSON.stringify([row.id,row.day,row.vin]);
      if(!next.has(k))next.set(k,[]);
      next.get(k).push(row);
    }
    const changed=mailCount===null||mailIndex.size!==next.size||[...next.keys()].some(k=>!mailIndex.has(k));
    const failed=errors.length>0;
    mailActive='';mailProgress='';
    tripDelay.textContent=errors.join(' / ')+(kept?' · 이전 결과 포함':'');
    tripDelay.classList.toggle('mf-trip-delay',failed);
    const errorChanged=mailError!==failed;
    mailError=failed;
    mailIndex=next;mailChecks=checks;
    if(retry&&force!=='retry'){
      tripDelay.textContent+=' · 3초 후 자동 재확인';
      mailRetry=setTimeout(()=>{if(current())checkMail('retry')},3000);
    }
    for(const box of reviewBoxes)refreshReviewBox(box);
    const rank=r=>mailHeld(r)?0:assessmentFor(r)?.verdict==='review'?1:assessmentFor(r)?.verdict==='normal'?4:mailFor(r).some(t=>t.startsWith('운송 일정 변경'))?2:3;
    const found=period.rows.filter(r=>mailFor(r).length).sort((a,b)=>rank(a)-rank(b)),expanded=mailPanel.querySelector('details[open]');
    mailCount=failed&&!found.length?null:found.length;
    paintMailFilter();
    if(mailOnly&&(changed||errorChanged))resetView(true);
    const heldCount=found.filter(mailHeld).length;
    mailPanel.classList.toggle('mf-urgent',heldCount>0);
    mailPanel.hidden=!failed&&!found.length;
    mailPanel.innerHTML=(failed?'<button type="button" class="btn btn-sm" data-reload>다시 확인</button>':'')+(
      found.length?'<details '+(expanded?'open':'')+'><summary>'+(heldCount?'보류 '+heldCount+'대 · 자동문자 중지　':'')+'메일 특이사항 '+found.length+'대 · 판단 대기 '+found.filter(r=>!assessmentFor(r)?.verdict).length+'대 · 추가 확인 '+found.filter(r=>assessmentFor(r)?.verdict==='review').length+'대</summary>'+
       found.map((r,i)=>'<div class="mf-row"><button type="button" class="btn btn-sm" data-jump="'+i+'">'+esc([r.date,r.vin,r.destination].join(' · '))+'</button><div><strong>'+mailStatus(r)+'</strong>'+mailFor(r).map(esc).join('<br>')+'</div></div>').join('')+'</details>':'');
    mailPanel.onclick=e=>{const el=e.target.closest('button');if(el?.hasAttribute('data-reload'))checkMail();else if(el?.hasAttribute('data-jump'))openDetail(found[Number(el.dataset.jump)]);};
    const visible=new Map(allRows.map(r=>[String(r.id),r]));
    for(const el of view.querySelectorAll('[data-mail-note]')){
      const row=visible.get(el.dataset.mailNote);el.innerHTML=row?mailNote(row):'';
    }
    for(const el of view.querySelectorAll('[data-mail-id]')){
      const row=visible.get(el.dataset.mailId);el.innerHTML=row?mailBadge(row):'';
    }
  }
  if(yardAccess){
    const wake=()=>{if(mailPanel.isConnected&&!document.hidden)checkMail();};
    document.addEventListener('visibilitychange',wake);
    const timer=setInterval(()=>{if(!mailPanel.isConnected){clearInterval(timer);document.removeEventListener('visibilitychange',wake);}else checkMail();},30000);
  }

  let gmBoard={},sources=[];
  const refreshOverlay = () => {
    const inputs=[state.dispatch,state.assignments,state.drivers,state.equipment,ui.from,ui.to];
    if(period&&inputs.every((value,i)=>value===sources[i]))return;
    sources=inputs;period=periodView(state,ui.from,ui.to);ledger=period.ledger;fleetLinks=createFleetLinks(state.drivers,state.equipment);
    if(yardAccess){
      const warning=$('#board-sona-conflict');
      const n=ui.from===ui.to?duplicateSonaOrders(ui.from,ledger.summary.counted):0;
      warning.hidden=!n;warning.classList.toggle('hidden',!n);
      warning.textContent=n?'벤츠 번호 중복 '+n+'건 확인':'';
    }
    overlay=new Map();for(const a of period.assignments)if(a.status==='confirmed')for(const oid of a.orderIds||[])overlay.set(oid,{date:a.date,driverName:a.driverName,vehicleNo:a.vehicleNo,driverId:a.driverId,planId:a.id,formation:a.formation,turn:a.orderTurns?.[oid],totalCount:a.totalCount});
    tripPerformance=summarizePerformance({...state,dispatch:ledger.summary.counted,assignments:period.assignments,transportHistory:[]});
    progress?.reset();reviewUnavailable=false;reviewBasis=null;shipping?.reset();closingFlags=new Map();closingReady=false;closingState='확인 중';
    mailIndex=new Map();mailChecks=new Map();mailPanel.hidden=true;mailCount=null;mailError=false;mailActive='';mailProgress='';++mailRun;checkMail();
    const request=++closingRequest,days=period.rows.map(r=>r.date).filter(validDate).sort();
    if(!days.length){reviewBasis={};closingState='해당 기간 운송 없음';closingReady=true;return;}
    const current=()=>boardRoot.isConnected&&request===closingRequest;
    const closing=loadClosingStatus(days[0],days.at(-1)).then(flags=>{
      if(current()){closingFlags=flags;closingReady=true;closingState=flags.size?'서버 마감 상태 확인 완료':'마감 자료 없음';resetView(true);}
    }).catch(e=>{if(current()){closingState='마감 상태 조회 실패 · '+e.message;resetView(true);}});
    const reviews=loadDispatchReview(days[0],days.at(-1)).then(result=>{if(current()){
       if(!result||typeof result!=='object'||Array.isArray(result))throw Error('원본 대조 응답 오류');
       reviewBasis=result;shipping?.reset();
       lastGoodReview={identity,from:ui.from,to:ui.to,at:new Date().toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul'}),result};
       shownDays=undefined;dayUnits.clear();
       for(const row of period.rows)if(separatedOrder(row,result))ui.selected.delete(row.id);
     }}).catch(()=>{if(current()){
       reviewUnavailable=true;
       if(lastGoodReview?.identity===identity&&lastGoodReview.from===ui.from&&lastGoodReview.to===ui.to)reviewBasis=lastGoodReview.result;
     }});
    reviewLoad=Promise.all([closing,reviews]).then(()=>{
      if(!current())return;
      if(reviewUnavailable)closingState+=' · 배차 예외 조회 실패';
      resetView(true);
      if(ready()&&progress)void progress.update();
    });
  };

  const yardCompare=new Intl.Collator('ko',{numeric:true});
  const filtered = () => {
    const tokens = ui.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let rows = mailOnly ? period.rows.filter(r=>mailEntries(r).length) : period.rows.slice();
    rows=rows.filter(r=>ui.assign==='sourceMissing'?!!separatedOrder(r,reviewBasis)||reviewBasis?.[r.date]?.orders?.[r.id]==='sourceMissing':!separatedOrder(r,reviewBasis));
    if(ui.origin)rows=rows.filter(r=>dispatchOrigin(r)===ui.origin);
    if(ui.brand)rows=rows.filter(r=>boardBrand(r)===ui.brand);
    if(ui.client)rows=rows.filter(r=>String(r.customer||'').trim()===ui.client);
    if(progressKeys.includes(ui.assign))rows=rows.filter(r=>progress?.match(ui.assign,effectiveRow(r),ledger.byId.get(r.id)));
    if(ui.assign==='attention')rows=rows.filter(r=>needsAttention(r,ledger.byId.get(r.id)));
    if(ui.assign==='effective')rows=rows.filter(r=>{const item=ledger.byId.get(r.id);return !item?.duplicate&&['assigned','pending'].includes(item?.kind);});
    if(ui.assign==='deskReview')rows=rows.filter(r=>{const item=ledger.byId.get(r.id);return !item?.duplicate&&((item?.kind==='assigned'&&carrierAssigned(effectiveRow(r)))||(item?.kind==='pending'&&queueReason(r)));});
    if(ui.change)rows=rows.filter(r=>dispatchChanges(r)[ui.change]);
    if (ui.status) rows = rows.filter((r) => r.status === ui.status);
    if (ui.assign === 'carrier') rows=rows.filter(r=>ledger.byId.get(r.id)?.kind==='assigned'&&!ledger.byId.get(r.id)?.duplicate&&carrierAssigned(effectiveRow(r)));
    if(ui.assign==='pendingAll')rows=rows.filter(r=>ledger.byId.get(r.id)?.kind==='pending'&&!ledger.byId.get(r.id)?.duplicate);
    if (ui.assign === 'unassigned') rows = rows.filter(eligible);
    if(ui.assign==='followup')rows=rows.filter(r=>ledger.byId.get(r.id)?.kind==='pending'&&!ledger.byId.get(r.id)?.duplicate&&queueReason(r));
    if (ui.assign === 'assigned') rows = rows.filter((r) => ledger.byId.get(r.id)?.kind==='assigned');
    if (ui.assign === 'planned') rows = rows.filter((r) => !!effectiveRow(r).confirmedPlanId&&ledger.byId.get(r.id)?.kind==='assigned');
    if (ui.assign === 'notshipped') rows=rows.filter(r=>r.status==='notshipped');
    if (ui.assign === 'exception') rows = rows.filter((r) => ledger.byId.get(r.id)?.kind==='excluded');
    if(ui.assign==='review')rows=rows.filter(r=>ledger.byId.get(r.id)?.kind==='held');
    if(ui.closing)rows=closingReady?rows.filter(r=>{const f=closingFlags.get(r.id);const key=f?.sale?(f.purchase?'both':'sale'):f?.purchase?'purchase':'open';return ui.closing==='closed'?key!=='open':key===ui.closing;}):[];
    if(ui.evidence)rows=closingReady?rows.filter(r=>closingFlags.has(r.id)===(ui.evidence==='yes')):[];
    if(ui.assign==='closed')rows=rows.filter(r=>closingFlags.get(r.id)?.sale||closingFlags.get(r.id)?.purchase);
    if(ui.assign==='duplicate')rows=rows.filter(r=>ledger.byId.get(r.id)?.duplicate);

    if(tokens.length)rows=rows.filter(r=>{
      const effective=effectiveRow(r);
      const text=[r.customer,orderCustomer(r.customer),r.destination,r.vin,partnerLabel(effective.driver),effective.vehicleNo,r.model,r.origin,r.brand,boardBrand(r),boardBrand(r)==='GM 뷰익'?'GM BUICK':'',brandSearchText(r)].filter(Boolean).join(' ').toLowerCase();
      return matchMany(text, ui.q);
    });
    const ranks=ui.sort==='shipping'&&shipping?new Map(rows.map(r=>[r.id,shipping.rank(r)])):null;
    const positions=ui.sort==='yard'?new Map(rows.map(r=>[r.id,yard.position(r)])):null;
    const va = (r) => {
      if(ranks)return ranks.get(r.id);
      if(positions)return positions.get(r.id);
      if (ui.sort === 'date') return `${r.date} ${r.sheet || ''} ${String(r.rowNumber || 0).padStart(6, '0')}`;
      if(ui.sort==='route')return [r.origin,r.destination].join(' ');
      if(ui.sort==='vehicle')return [r.model,r.vin].join(' ');
      if(ui.sort==='region')return destinationRegion(r);
      if(ui.sort==='driver')return effectiveRow(r).driver||'';
      if(ui.sort==='status')return operatingStage(ledger.byId.get(r.id),closingFlags.get(r.id)).label;
      if(ui.sort==='formation')return tripPerformance?.byOrder.get(r.id)?.key||'';
      if (ui.sort === 'count' || ui.sort === 'turn' || ui.sort === 'billed') return num(effectiveRow(r)[ui.sort]);
      return str(r[ui.sort]);
    };
    rows.sort((a, b) => {
      const x = va(a), y = va(b);
      if(ranks&&(!x||!y))return Number(!x)-Number(!y);
      if(positions){if(!x||!y)return Number(!x)-Number(!y);return yardCompare.compare(x,y)*(ui.dir==='desc'?-1:1);}
      const cmp = typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'ko');
      return cmp * (ui.dir === 'desc' ? -1 : 1);
    });
    return rows;
  };

  const renderTripSummary=analysis=>{
    const area=$('#board-trip-groups');if(!area)return;
    area.innerHTML=`<p class="small muted layout-margin-12px-0-0e001e">검색 결과에 포함된 회전 묶음입니다. 일부 VIN만 검색한 경우 묶음의 전체 운송은 상세에서 확인하세요. 회전·차량 미입력은 1회전으로 추정하지 않습니다.</p><button class="btn btn-sm btn-ghost" id="board-trip-export">회전·VIN 연결표 내려받기</button><div class="scroll-x"><table class="data"><thead><tr><th>일자</th><th>기사 / 차량</th><th>회전</th><th>배차</th><th>검색 운송</th><th>전체 묶음</th><th></th></tr></thead><tbody>${analysis.groups.slice(0,200).map((g,i)=>{const full=tripPerformance?.groups.find(x=>x.key===g.key)||g;return `<tr><td>${esc(g.date)}</td><td>${esc(g.driverName)}<div class="tiny muted">${esc(g.vehicleNo)}</div></td><td>${g.turn}${g.origins.size>1?`<div class="tiny text-amber">복수 상차지 확인</div>`:``}</td><td>1건</td><td>${nf(g.units)}대</td><td>${nf(full.units)}대</td><td><button class="btn btn-sm btn-ghost" data-trip-detail="${i}">VIN·편성 상세</button></td></tr>`;}).join('')}</tbody></table></div><p class="small muted">${nf(analysis.total.tripCount)}개 묶음 중 상위 200개 표시 · 편성 정보 미확인 ${nf(analysis.total.unclassifiedRecords)}건 · 중복/식별 상충 ${nf(analysis.held.length)}건은 별도 확인</p>`;
    area.querySelectorAll('[data-trip-detail]').forEach(b=>b.onclick=()=>{const part=analysis.groups[Number(b.dataset.tripDetail)],g=tripPerformance?.groups.find(x=>x.key===part.key)||part;openModal({title:`${g.driverName} · ${g.turn}회전 · 1배차`,sub:`${g.date} · ${g.vehicleNo} · 운송 ${g.units}대`,size:'wide',body:`<p class="small">${g.confirmed?'확정 편성과 연결된 묶음':'기존 배차 기록 기준 묶음 · 확정 여부와 구분합니다.'}</p>${g.origins.size>1?`<p class="small text-amber">출발지가 여러 곳인 기록입니다. 원본 회전 값과 운행 동선을 확인한 뒤 편성하세요.</p>`:''}<table class="data"><thead><tr><th>VIN</th><th>차종</th><th>구간</th><th>대수</th></tr></thead><tbody>${g.orders.map(r=>`<tr><td>${esc(r.vin)}</td><td>${esc(r.model)}</td><td>${esc(r.origin)} → ${esc(r.destination)}</td><td>${nf(r.count)}</td></tr>`).join('')}</tbody></table>`,foot:`<button class="btn btn-ghost" data-close>닫기</button>`});});
    $('#board-trip-export').onclick=()=>exportXlsx({'회전별 배차':[['일자','기사','차량','회전','배차건수','조회운송대수','과거한도기록','적재율'],...analysis.groups.map(g=>[g.date,g.driverName,g.vehicleNo,g.turn,1,g.units,g.capacity??'',g.utilization??''])],'VIN별 연결':[['일자','기사','차량','회전','VIN','차종','운송대수'],...analysis.groups.flatMap(g=>g.orders.map(r=>[g.date,g.driverName,g.vehicleNo,g.turn,r.vin,r.model,r.count]))]},`배차판_회전별_${ui.from}_${ui.to}.xlsx`);
  };
  const refreshSummary = (rows) => {
    const scope=period.rows.filter(r=>!separatedOrder(r,reviewBasis));
    const separateCount=period.rows.length-scope.length;
    const separateView=ui.assign==='sourceMissing';
    const tabs=$('#board-change-tabs');
    tabs.innerHTML=CHANGE_FILTERS.map(([key,label])=>`<button class="btn btn-sm ${ui.change===key?'btn-primary':'btn-ghost'}" data-change="${key}" aria-pressed="${ui.change===key}">${label} ${nf(key?scope.filter(r=>dispatchChanges(r)[key]).length:scope.length)}건</button>`).join('');
    if(separateCount||separateView){
      const separate=document.createElement('button');separate.type='button';
      separate.className='btn btn-sm '+(separateView?'btn-primary':'btn-ghost');
      separate.textContent=separateView?'배차판으로 돌아가기':'원본 대조 제외 '+nf(separateCount)+'건';
      separate.onclick=()=>{ui.selected.clear();ui.assign=separateView?'':'sourceMissing';$('#f-assign').value=ui.assign;ui.change='';resetView();};
      tabs.append(separate);
    }
    tabs.querySelectorAll('[data-change]').forEach(b=>b.onclick=()=>{ui.change=b.dataset.change;if(ui.change==='cancelled'&&['unassigned','assigned','planned'].includes(ui.assign)){ui.assign='';$('#f-assign').value='';}resetView();});
    const metrics=ledger.summaryFor(rows.filter(r=>!separatedOrder(r,reviewBasis)));
    const sameTrips=metrics.counted.length===ledger.summary.counted.length&&metrics.counted.every((row,i)=>row===ledger.summary.counted[i]);
    visibleTripPerformance=sameTrips?tripPerformance:summarizePerformance({...state,assignments:period.assignments,dispatch:metrics.counted,transportHistory:[]});
    if($('#board-trip-details').open)renderTripSummary(visibleTripPerformance);
    const total = rows.length;
    const counted=metrics.counted;
    const demand = metrics.units;
    const full=separateCount?ledger.summaryFor(scope):ledger.summary;
    $('#board-scope').textContent='전체 유효 운송 '+nf(full.units)+'대 · 배정 '+nf(full.assignedUnits)+'대 · 검색 결과 '+nf(demand)+'대 ('+nf(total)+'행)';
    const unassignedRows=metrics.pending.filter(r=>!queueReason(r));
    // The quick totals above the list stay scoped to the selected dates.
    const unassigned = unassignedRows.reduce((s, r) => s + (unitsOf(r)), 0);
    const box = (label, value, unit, tone, sub) => `<div class="bm ${tone || ''}"><span>${label}</span><b>${value}<small>${unit}</small></b>${sub ? `<em>${sub}</em>` : ''}</div>`;
    $('#dispatch-extra').innerHTML = `
      ${box('VIN 운송 기록', nf(total), '건', '', `${ui.from || '전체'} ~ ${ui.to || '전체'}`)}
      ${box('회전별 배차',nf(visibleTripPerformance.total.tripCount),'건','',`회전 미확인 ${nf(visibleTripPerformance.total.unclassifiedRecords)}건`)}
      ${box('예외',nf(metrics.excludedRecords),'건','','취소·미출고·지원')}
      ${box('자료 확인',nf(metrics.heldRecords),'건',metrics.heldRecords?'warn':'','유효 대수 집계 보류')}
      ${box('동일 내용 중복',nf(metrics.duplicateRecords),'건','','중복 대수 제외 · 원본 보존')}`;
    // Quick filters show the same period totals even after narrowing the list.
    const waitingUnits=full.pending.filter(r=>!queueReason(r)).reduce((n,r)=>n+unitsOf(r),0);
    const rate=full.units?Math.round(1000*full.assignedUnits/full.units)/10:0;
    const dayReview=reviewBasis?.[ui.to];
    const proof=$('#board-review-info'),excluded=$('#board-review-list');
    const query=ui.q.trim().replace(/\s+/g,'').toUpperCase();
    const hiddenHits=query||vinBatch?period.rows.filter(r=>{
      const vin=String(r.vin||'').toUpperCase();
      return separatedOrder(r,reviewBasis)&&(vinBatch?vinBatch.keys.has(vin)||vinBatch.keys.has(vin.slice(-9)):vin.includes(query));
    }):[];
    excluded.disabled=!ready();
    excluded.setAttribute('aria-pressed',String(separateView));
    excluded.textContent=separateView?'배차판으로 돌아가기':hiddenHits.length?'검색 VIN 대조 제외 '+hiddenHits.length+'건 보기':'원본 대조 제외 '+(reviewBasis?nf(separateCount):'—')+'건';
    proof.classList.toggle('board-alert',!ready()||!!hiddenHits.length);
    const at=dayReview?.at?new Date(dayReview.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'기록 없음';
    proof.textContent=reviewUnavailable?'원본 대조 실패 · '+(reviewBasis?'직전 대조 '+lastGoodReview.at+' 기준 임시 표시':'집계 보류')+' · 전달·내보내기 중지':!reviewBasis?'원본 대조 중':hiddenHits.length?[...new Set(hiddenHits.map(r=>reviewLabels[separatedOrder(r,reviewBasis)]))].join(' / '):ui.from===ui.to?'선택일 대조 '+at:'종료일 대조 '+at;
    if(reviewUnavailable){
      const retry=document.createElement('button');retry.type='button';retry.className='btn btn-xs';retry.textContent='다시 대조';
      retry.onclick=()=>{period=null;resetView(true);};proof.append(' ',retry);
    }
    const categories=[['effective','유효 운송',full.units],['assigned','배정 운송',full.assignedUnits],['unassigned','기사 섭외 필요',waitingUnits],['followup','별도 확인',full.pendingUnits-waitingUnits]];
    if(ready()&&lastGoodReview?.result===reviewBasis)lastGoodReview.totals={categories,rate};
    const snapshot=ready()?{categories,rate}:reviewUnavailable&&reviewBasis?lastGoodReview?.totals:null;
    $('#summary').innerHTML=categories.map(([key,label],i)=>'<button type="button" class="bm" data-category="'+key+'" aria-pressed="'+(ui.assign===key)+'" '+(ready()?'':'disabled')+'><span>'+label+'</span><b>'+(snapshot?nf(snapshot.categories[i][2])+'대':'—')+'</b></button>').join('')+'<div class="bm-progress">배차 진행 <b>'+(snapshot?snapshot.rate+'%':'—')+'</b></div>';
    if(!ready()){
      $('#board-scope').textContent='원본 대조 전 · 화면에 표시한 원장 '+nf(total)+'행';
      $('#result-meta').textContent='대조 전 임시 목록 · '+nf(total)+'행';
    }
    if(progress){
      $('#board-tracking').hidden=!ready();
      if(ready())progress.paint(scope,ledger,ui);
    }
    $('#board-tracking')?.querySelectorAll('[data-progress]').forEach(b=>{b.title='조회 기간 전체 기준 · 현재 검색·권역 조건과 함께 적용';});
    if(ready())$('#result-meta').innerHTML = (separateView?'원본 대조 목록 · 누락 및 이전 구간은 유효 대수에서 제외 · ':'')+`<b>${nf(total)}</b>원장 행 · 원본 대수 공란·오류 ${nf(rows.filter(r=>inferredUnit(r)||!unitsOf(r)).length)}건 (정산에서 확인) · 유효 ${nf(demand)}대 · 배정 미확정 ${nf(metrics.pendingUnits)}대 (사유 없음·기사 섭외 <b class="${unassigned ? 'text-orange' : ''}">${reviewBasis ? nf(unassigned) : '—'}</b>대 · 별도 확인 ${reviewBasis ? nf(metrics.pendingUnits-unassigned) : '—'}대)`;
  };

  let calendarRows, calendarPlans, calendarDrivers, calendarDays=[], monthDays=new Map(), dayUnits=new Map();
  let shownDays, dayMonth='';
  const renderDates = () => {
    const months = $('#month-strip');
    if (calendarRows !== state.dispatch || calendarPlans !== state.assignments || calendarDrivers !== state.drivers) {
      calendarRows=state.dispatch; calendarPlans=state.assignments; calendarDrivers=state.drivers;
      calendarDays=scoped?[...new Set([base,ui.from,ui.to,...state.dispatch.map(r=>r.date),...state.imports.flatMap(i=>i.dates||[])])].filter(validDate).sort().reverse():latestDates(Infinity).filter(validDate);
      monthDays=new Map(); dayUnits=new Map(); shownDays=undefined;
      for (const date of calendarDays) {
        const key=date.slice(0,7);
        if (!monthDays.has(key)) monthDays.set(key,[]);
        monthDays.get(key).push(date);
      }
      months.innerHTML=[...monthDays.keys()].map(month=>{
        const [year,number]=month.split('-');
        return `<button type="button" class="date-chip" data-month="${month}" aria-pressed="false"><b>${year}년 ${Number(number)}월</b></button>`;
      }).join('') || '<span class="tiny muted">등록된 월 없음</span>';
    }
    const fromMonth=ui.from.slice(0,7);
    const sameMonth=fromMonth && fromMonth===ui.to.slice(0,7);
    const fullMonth=sameMonth && ui.from===fromMonth+'-01' && ui.to===monthRange(fromMonth)[1];
    if (fullMonth) dayMonth=fromMonth;
    else if (!sameMonth || fromMonth!==dayMonth) dayMonth='';
    for (const b of months.querySelectorAll('[data-month]')) {
      const active=!!fullMonth && b.dataset.month===fromMonth;
      b.classList.toggle('on',active);b.setAttribute('aria-pressed',String(active));
    }
    if (fullMonth && shownDays!==dayMonth) {
      for (const day of monthDays.get(dayMonth)||[]) dayUnits.set(day,0);
      for (const r of period.ledger.summary.counted) if(!separatedOrder(r,reviewBasis))dayUnits.set(r.date,(dayUnits.get(r.date)||0)+dispatchUnits(r));
    }
    const dates=dayMonth ? monthDays.get(dayMonth)||[] : calendarDays.slice(0,14);
    const strip = $('#date-strip');
    if (shownDays!==dayMonth) {
      shownDays=dayMonth;
      strip.innerHTML=dates.map(d=>{
        if((!scoped||(d>=ui.from&&d<=ui.to))&&!dayUnits.has(d))dayUnits.set(d,periodView(state,d,d).ledger.summary.counted.reduce((n,r)=>n+(separatedOrder(r,reviewBasis)?0:dispatchUnits(r)),0));
        return `<button type="button" class="date-chip" data-date="${d}" title="${dateLabel(d,true)}"><b>${shortDate(d)}</b><span>${scoped&&(d<ui.from||d>ui.to)?'':nf(dayUnits.get(d))}</span></button>`;
      }).join('') || '<span class="tiny muted">배차 데이터 없음</span>';
    }
    for(const b of strip.querySelectorAll('[data-date]')){
      const active=ui.from===b.dataset.date && ui.to===ui.from;
      b.classList.toggle('on',active);b.setAttribute('aria-pressed',String(active));
    }
  };

  const visibleCols = () => DEFAULT_COLS.filter((k) => ui.cols.has(k)).concat([...ui.cols].filter((k) => !DEFAULT_COLS.includes(k) && COLS[k]));
  const compactWidths={date:70,status:108,shipping:105,customer:98,route:155,vehicle:154,yard:103,driver:109,formation:110,count:48,region:64};
  let useCompact=false;
  const colWidth=key=>(useCompact&&compactWidths[key])||COLS[key].w;
  const stickyLeft = () => {
    const map = {};
    let left = 38;
    for (const k of visibleCols()) {
      if (COLS[k].sticky) { map[k] = left; left += colWidth(k); }
    }
    return map;
  };
  const renderHeader = () => {
    const cols = visibleCols();
    useCompact=$('#board-scroll').clientWidth<=1200;
    const sticky=stickyLeft();
    const widths = [38, ...cols.map(colWidth)];
    $('#cols').innerHTML = widths.map((w) => `<col width="${w}">`).join('');
    const table=$('#thead').closest('table');
    for(const [key,left] of Object.entries(sticky))table.style.setProperty('--board-left-'+key,left+'px');
    const th = (k) => {
      const c = COLS[k];
      if(k==='yard'&&!yardAccess)return '<th scope="col">상품차량 위치</th>';
      const arrow = ui.sort === k ? (ui.dir === 'asc' ? '↑' : '↓') : '';
      const cls = [c.num ? 'num' : '', c.sticky ? 'sticky-col' : ''].filter(Boolean).join(' ');
      const stickyAttr=c.sticky?'data-fixed-column="'+k+'"':'';
      const tip=k==='shipping'?'출고 시각 또는 첫 확인 후 30분부터 운송 중 추정 · 실제 출발·도착 기록 우선 · 조회된 상태 기준 정렬':k==='yard'?'조회가 끝난 위치 기준 · 미조회 및 미등록은 마지막':['turn','formation'].includes(k)?'회전은 같은 기사·운송차량이 하루 동안 운송하는 순서입니다.':'';
      return `<th scope="col" aria-sort="${ui.sort===k?(ui.dir==='asc'?'ascending':'descending'):'none'}" title="${tip}" class="${cls}" width="${colWidth(k)}" ${stickyAttr}><button class="th-sort" data-sort="${k}">${c.label}${tip?' ⓘ':''}<span>${arrow}</span></button></th>`;
    };
    $('#thead').innerHTML = `<tr>
      <th class="sel sticky-col layout-width-38px-dab1fb"><input type="checkbox" id="select-all" aria-label="현재 결과 전체 선택" title="현재 결과 전체 선택"></th>
      ${cols.map(th).join('')}
    </tr>`;
    $('#select-all').onchange = async (e) => {
      if (e.target.checked) {
        if (allRows.length > 300 && !(await confirmBox(`${nf(allRows.length)}건을 모두 선택할까요?`, { title: '전체 선택', ok: '선택' }))) { e.target.checked = false; return; }
        selectKeys(ui.selected,allRows.map(r=>r.id),true);
      } else {
        ui.selected.clear();
      }
      syncSelection();
    };
    $$('#thead [data-sort]').forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.sort;
        if (ui.sort === k) ui.dir = ui.dir === 'asc' ? 'desc' : 'asc';
        else { ui.sort = k; ui.dir = 'asc'; }
        const query=new URLSearchParams(location.hash.split('?')[1]);
        query.set('sort',k);query.set('dir',ui.dir);
        history.replaceState(history.state,'','#/board?'+query);
        resetView();view.querySelector('[data-sort="'+k+'"]')?.focus();
      };
    });
  };

  const cell = (k, r) => {
    const record=ledger.byId.get(r.id),plan=overlay.get(r.id),group=tripPerformance?.byOrder.get(r.id);r=effectiveRow(r);

    switch (k) {
      case 'date': return `<td class="nowrap ${COLS[k].sticky ? 'sticky-col' : ''}" ${COLS[k].sticky ? `data-fixed-column="${k}"` : ''}><div class="t-title num">${shortDate(r.date)}</div>${r.arrivalDate?`<div class="tiny muted">도착 ${esc(r.arrivalDate)}</div>`:''}<div class="tiny muted">${esc(r.sheet || '')}</div></td>`;
      case 'customer': return `<td class="${COLS[k].sticky ? 'sticky-col' : ''}" ${COLS[k].sticky ? `data-fixed-column="${k}"` : ''}><div class="t-title ellipsis layout-max-width-146px-a74ab3">${hl(orderCustomer(r.customer) || '-', ui.q)}</div><div class="tiny muted">${esc(boardBrand(r)==='GM 뷰익'||boardBrand(r)==='GM'?boardBrand(r):brandOf(r)==='지커'?'지커':r.brand || brandOf(r))}</div></td>`;
      case 'route': return `<td title="${esc([r.origin,r.destination].join(' → '))}">${r.sheetLeg===1||r.sheetLeg===2?'<strong class="badge">'+r.sheetLeg+'/2구간 · 경유</strong>':''}<div class="muted">${hl(r.origin||'-',ui.q)}</div><b>→ ${hl(r.destination||'-',ui.q)}</b></td>`;
      case 'shipping': return '<td>'+(shipping&&ready()?shipping.slot(r):'대조 대기')+'</td>';
      case 'yard': return '<td>'+yard.slot(r)+'</td>';
      case 'vehicle': return `<td class="sticky-col" data-fixed-column="vehicle" title="${esc([r.model,r.vin].filter(Boolean).join(' · '))}"><div class="board-vehicle"><span>${esc(r.model || '-')}</span><span class="mono">${hl(r.vin || '', ui.q)}</span></div></td>`;
      case 'driver': { const links=fleetLinks.dispatch(r);const marker=!r.driver&&!r.driverId&&!r.manualAssignmentClearedAt&&r.status==='normal'&&(sheetMarkers.get(r.date)?.get(r.id)||(r.sourceAssignmentMarker&&'등록 시 '+r.sourceAssignmentMarker));return `<td title="${esc([r.driver,r.vehicleNo].filter(Boolean).join(' · '))}">${record?.kind==='held'?`<span class="badge amber">자료 확인</span><div class="tiny muted">${esc(record.reason)}</div>`:record?.kind==='excluded'?'<span class="badge gray">집계 제외</span>':record?.kind==='assigned'?`<div class="t-title">${hl(partnerLabel(driverDisplayName(r.driver)),ui.q)}</div>${progress?.badge(r)||''}${carrierAssigned(r)?'<span class="badge blue">'+esc(record.reason)+'</span>':''}<div class="tiny muted mono">${esc(r.vehicleNo||'-')}</div>${plan?`<span class="badge blue">${plan.formation?'편성 확정':'가배차 확정'}</span>`:''}`:`<span class="badge amber">${esc(reviewBasis?(reviewLabels[queueReason(r)]||'기사 섭외 필요'):'대조 중')}</span>${marker?'<div class="tiny text-amber">'+esc(marker)+' · 실기사 대기</div>':''}${r.manualAssignmentClearedAt?'<div class="tiny text-amber">사용자 배차 해제</div>':''}`}${record?.duplicate?'<div class="tiny text-amber">동일 중복 · 대수 제외</div>':''}<div class="tiny muted">${group?`${group.turn}회전 · 묶음 ${nf(group.units)}대`:'회전·차량 정보 확인'}</div><span data-gm-plan="${esc(r.id)}">${esc(gmPhase(gmBoard[r.id])||(r.gmLoad?'실상차 · 점검 완료':''))}</span>${links.issues.length?`<details class="op-link-check"><summary>현재 명부 대조 ${links.issues.length}건</summary>${links.issues.map(message=>`<div>${esc(message)}</div>`).join('')}<small>과거 배차의 기사·차량을 현재 명부로 자동 변경하지 않습니다.</small></details>`:''}</td>`;
      }
      case 'formation':return `<td>${group?`<b>${group.turn}회전 · 1배차</b><div class="tiny muted">전체 묶음 ${nf(group.units)}대 · ${esc(stopSummary(group.orders))} · ${group.confirmed?'편성 확정':'기록 기준 검토'}</div>${group.utilization==null?'<span class="tiny muted">과거 한도 기록 없음</span>':`<span class="tiny muted">적재 ${group.units}/${group.capacity}대 (${group.utilization}%)</span>`}`:'<span class="badge amber">편성 정보 미확인</span>'}</td>`;
      case 'count': return `<td class="num"><b>${dispatchUnits(r)?nf(dispatchUnits(r)):'<span class="badge amber">'+esc(countIssue(r))+'</span>'}</b></td>`;
      case 'turn': return `<td class="num">${Number.isInteger(Number(r.turn))&&Number(r.turn)>0?nf(r.turn):'미확인'}</td>`;
      case 'status': return `<td class="sticky-col op-status-cell" data-fixed-column="${k}">${separatedOrder(r,reviewBasis)?(separatedOrder(r,reviewBasis)==='routeChanged'?'변경 전 구간':'원본 누락')+' · 집계 제외':operatingBadges(record,closingFlags.get(r.id),closingReady,closingState,canEdit)}${!['normal','cancelled','notshipped','support',undefined].includes(r.status)?statusBadge(r.status):''}${changeBadges(r)}<span data-mail-id="${esc(r.id)}">${mailBadge(r)}</span><button class="row-detail" type="button" data-order-detail tabindex="-1" aria-label="배차 상세">상세</button></td>`;
      case 'region': return `<td><span class="tag">${esc(destinationRegion(r))}</span></td>`;
      case 'billed': return `<td class="num">${r.billed ? nf(r.billed) : '-'}</td>`;
      case 'note': return `<td class="small ellipsis layout-max-width-126px-9229e8" title="${esc(r.note || '')}"><span data-mail-note="${esc(r.id)}">${mailNote(r)}</span>${esc(r.note || '')}</td>`;
      default: return '<td></td>';
    }
  };

  const rowHtml = (r) => {
    const plan = overlay.get(r.id);
    const stage=operatingStage(ledger.byId.get(r.id),closingFlags.get(r.id));
    const carrierWaiting = stage.key === 'assigned' && carrierAssigned(effectiveRow(r));
    const cls = ['op-row-'+stage.tone,carrierWaiting?'op-row-carrier':'',stage.closed?'op-row-closed':'',r.status === 'cancelled' || r.status === 'notshipped' ? 'row-cancelled' : r.status === 'support' ? 'row-support' : '', ui.selectedId === r.id ? 'selected' : ''].filter(Boolean).join(' ');
    const cols = visibleCols();
    const name=[r.date,orderCustomer(r.customer),r.origin,'→',r.destination,r.vin].filter(Boolean).join(' ');
    return `<tr class="clickable ${cls}" data-id="${esc(r.id)}" tabindex="0" aria-label="${esc(name)} 배차 상세 열기" aria-keyshortcuts="Enter Space Shift+Space Alt+Enter">
      <td class="sel sticky-col layout-left-0-6aca26"><input type="checkbox" data-check="${esc(r.id)}" tabindex="-1" title="선택 · Shift+Space" ${ui.selected.has(r.id) ? 'checked' : ''} aria-label="${esc(name)} 선택"></td>
      ${cols.map((k) => {const html=cell(k,r).replace('<td','<td data-col-key="'+k+'" data-label="'+COLS[k].label+'"');return k==='driver'&&r.partnerArrivalAt?html.replace('</td>','<div class="tiny">'+esc(r.transportPartner||'협력사')+' · 도착예정 '+esc(new Date(r.partnerArrivalAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}))+'</div></td>'):html;}).join('')}
    </tr>`;
  };

  const renderFoot = () => {
    const total=allRows.length, pages=Math.max(1,Math.ceil(total/PAGE_SIZE));
    const start=ui.page*PAGE_SIZE;
    const options=Array.from({length:pages},(_,i)=>
      `<option value="${i+1}" ${ui.page===i?'selected':''}>${i+1}</option>`
    ).join('');
    const jump=id=>`<label class="board-jump">페이지 <select class="select select-sm" id="${id}" aria-label="이동할 페이지" ${pages===1?'disabled':''}>${options}</select> / ${nf(pages)}</label>`;
    const foot=$('#board-foot'), quick=$('#board-page-top');
    quick.innerHTML=pages>1?jump('board-quick-page')+'<span class="small muted">· '+nf(start+1)+'–'+nf(Math.min(start+PAGE_SIZE,total))+'건</span>':'';
    foot.innerHTML=`<span aria-live="polite">조회 기간 원장 ${nf(period.rows.length)}행 · 검색 결과 ${nf(total)}행 · ${total?nf(start+1)+'–'+nf(Math.min(start+PAGE_SIZE,total)):'0'}건 표시</span>
      <div class="board-pager">
        <button type="button" class="btn btn-sm" id="board-prev" ${ui.page===0?'disabled':''}>이전</button>
        ${jump('board-page')}
        <button type="button" class="btn btn-sm" id="board-next" ${ui.page+1>=pages?'disabled':''}>다음</button>
      </div>`;
    const move=(page,id)=>{
      showPage(page);
      const scroll=$('#board-scroll');
      const tall=scroll.clientHeight>window.innerHeight;
      const target=tall?$('#board-quick-page'):$('#'+id);
      (target?.disabled?$('#board-page'):target)?.focus({preventScroll:true});
      if(tall)boardRoot.scrollIntoView({block:'start'});
    };
    $('#board-prev').onclick=()=>move(ui.page-1,'board-prev');
    $('#board-next').onclick=()=>move(ui.page+1,'board-next');
    for(const el of [$('#board-page'),$('#board-quick-page')]){
      if(el)el.onchange=()=>move(Number(el.value)-1,el.id);
    }
  };
  function showPage(page){
    ui.page=Math.max(0,Math.min(page,Math.ceil(allRows.length/PAGE_SIZE)-1));
    const slice=allRows.slice(ui.page*PAGE_SIZE,(ui.page+1)*PAGE_SIZE);
    $('#tbody').innerHTML=slice.map(rowHtml).join('');
    yard.connect($('#tbody'));
    shipping?.connect(ui.cols.has('shipping')&&ready()?slice:[]);
    if($('#board-scroll').scrollTop)$('#board-scroll').scrollTop=0;
    if(!slice.some(row=>row.id===ui.selectedId))ui.selectedId=null;
    renderSide(slice.find(row=>row.id===ui.selectedId));
    renderFoot();
    syncSelection();
  }

  const regionOptions=$('#board-regions .dispatch-region-options');
  const byRegion=(rows)=>{
    const buckets=new Map(REGIONS.map(name=>[name,[]]));
    for(const r of rows){
      const key=destinationRegion(r)||'기타/미확인';
      if(!buckets.has(key))buckets.set(key,[]);
      buckets.get(key).push(r);
    }
    if(ui.region&&!buckets.has(ui.region))ui.region='';
    const names=['',...buckets.keys()];
    if(regionOptions.childElementCount!==names.length||names.some((key,i)=>regionOptions.children[i].dataset.zone!==key)){
      regionOptions.replaceChildren(...names.map(key=>{
        const button=document.createElement('button');
        button.type='button';button.dataset.zone=key;button.setAttribute('aria-controls','tbl');
        button.append(key||'전체',document.createElement('span'));
        return button;
      }));
    }
    for(const button of regionOptions.children){
      const key=button.dataset.zone, n=key?buckets.get(key).length:rows.length;
      button.lastElementChild.textContent=nf(n);
      button.setAttribute('aria-label',(key||'전체')+' '+nf(n)+'건');
      button.setAttribute('aria-pressed',String(ui.region===key));
      button.disabled=!!key&&!n&&key!==ui.region;
    }
    return ui.region?buckets.get(ui.region):rows;
  };
  const resetView = (keepLimit = false) => {
    const priorTop=keepLimit?$('#board-scroll').scrollTop:0;
    refreshOverlay();$('#f-evidence').disabled=$('#f-close').disabled=!closingReady;$('#f-assign option[value=closed]').disabled=!closingReady;$('#board-closing-status').textContent=closingState+' · 금액 없이 마감 여부만 표시합니다.';
    $('#board-closing-status').classList.toggle('closing-warning',closingState.includes('실패'));
    const customerLink=view.querySelector('#board-customer');
    if(customerLink){
      const q=new URLSearchParams({tab:'showrooms',day:ui.to||base,date:ui.to||base});
      const brand=ui.brand;
      if(noticeBrands.has(brand)){
        q.set('brand',brand);
        customerLink.onclick=null;
        customerLink.title=brand+' · 고객사 안내';
      }else{
        customerLink.title='안내할 브랜드 선택';
        customerLink.onclick=e=>{
          e.preventDefault();
          openModal({title:'고객사 안내',sub:brand?brand+' 필터와 일치하는 안내 항목이 없습니다. 안내할 브랜드를 선택하세요.':'안내할 브랜드를 선택하세요.',
            body:'<div class="ops-tools-list">'+BRANDS.map(label=>{
              const choice=new URLSearchParams(q);choice.set('brand',canonicalProductBrand(label));
              return '<a class="btn" href="#/customer-share?'+esc(choice.toString())+'" data-link>'+esc(label)+'</a>';
            }).join('')+'</div>',foot:'<button class="btn" data-close>닫기</button>',
            onMount(el,close){el.querySelectorAll('[data-link]').forEach(a=>a.onclick=()=>close());}});
        };
      }
      customerLink.href='#/customer-share?'+q;
    }
    renderDates();
    allRows = filtered();
    if(vinBatch){
      const hits=matchPastedVins(vinBatch.keys,period.rows,allRows).ids;
      allRows=allRows.filter(r=>hits.has(r.id));
    }
    allRows=byRegion(allRows);
    if(vinBatch){
      const {ids,missing,ambiguous,hidden}=matchPastedVins(vinBatch.keys,period.rows,allRows);
      allRows=allRows.filter(row=>ids.has(row.id));
      if(selectPasted){ui.selected=new Set(ids);selectPasted=false;}
      else for(const id of ui.selected){if(!ids.has(id))ui.selected.delete(id);}
      const info=[`차대번호 ${vinBatch.keys.size}개 · 일치 ${ids.size}건`];
      for(const [label,values] of [['조회 기간에 없음',missing],['여러 행 일치',ambiguous],['현재 필터 제외',hidden],['형식 확인',vinBatch.invalid]]){
        if(values.length)info.push(label+' '+values.length+'개 ('+values.join(', ')+')');
      }
      $('#vin-paste-result span').textContent=info.join(' · ');
    }
    $('#vin-paste-result').hidden=!vinBatch;
    paintMailFilter();
    if(ui.selected.size){
      const visible=new Set(allRows.map(r=>r.id));
      for(const id of ui.selected)if(!visible.has(id))ui.selected.delete(id);
    }
    if (!keepLimit) ui.page = 0;
    const focused=view.querySelector('#tbody tr:focus')?.dataset.id;
    $('#tbody').innerHTML = '';
    refreshSummary(allRows);
    renderHeader();
    if (allRows.length) {
      showPage(ui.page);
      if(priorTop)$('#board-scroll').scrollTop=priorTop;
      if(focused)view.querySelector('#tbody tr[data-id="'+CSS.escape(focused)+'"]')?.focus({preventScroll:true});
    } else {
      ui.page = 0;
      ui.selectedId = null;
      const waiting=(ui.closing||ui.evidence||ui.assign==='closed')&&!closingReady;
      const waitingReview=ui.assign==='sourceMissing'&&!reviewBasis;
      const progressMissing=progressKeys.includes(ui.assign)&&progress?.missing(ui.assign);
      $('#tbody').innerHTML=`<tr><td colspan="${ui.cols.size+1}"><div class="empty"><h4>${progressMissing?(ui.from===ui.to?'배차 후 상태를 확인하는 중이거나 조회가 지연됐습니다. 위에서 다시 확인하세요.':'운송일을 하루만 선택하세요.'):mailOnly&&mailCount===null?(mailError?'일부 자료 미확인 · 위에서 다시 확인하세요.':'메일 특이사항을 대조하는 중입니다…'):mailOnly&&!mailCount?'조회 기간에 메일 특이사항이 연결된 배차가 없습니다.':waitingReview?(reviewUnavailable?'구글시트 원본 대조 실패 · 배차 조회를 다시 눌러 주세요.':'구글시트 원본 대조 중…'):waiting?'마감 상태를 아직 확인하지 못했습니다':'조건에 맞는 배차가 없습니다. 기간과 검색어를 확인하세요.'}</h4><button class="btn btn-primary" id="board-reset">필터 초기화</button> ${ui.q||vinBatch?'<button class="btn" id="board-relax-search">검색어 지우기</button>':''}</div></td></tr>`;
      $('#board-reset').onclick=()=>{
        mailOnly=false;ui.selected.clear();clearBatch();
        for(const key of ['q','change','assign','region','brand','client','origin','status','closing','evidence'])ui[key]='';
        for(const el of [searchBox,brandFilter,clientFilter,$('#f-assign'),$('#f-region'),$('#f-close'),$('#f-evidence')])el.value='';
        view.querySelector('[data-origin-chip]')?.remove();
        const url=new URLSearchParams(location.hash.split('?')[1]);
        for(const k of ['q','change','assign','region','brand','client','origin','status','closing','evidence'])url.delete(k);
        url.delete('mail');history.replaceState(history.state,'','#/board?'+url);resetView();
      };
      const relax=$('#board-relax-search');if(relax)relax.onclick=()=>{clearBatch();searchBox.value=ui.q='';resetView();};
      renderFoot();
      renderSide(null);
    }
    syncSelection();
  };

  const syncSelection = () => {
    const n = ui.selected.size;
    validateDates();
    $('#bulkbar').classList.toggle('hidden', !n);
    for(const id of ['btn-export','bulk-export','bulk-partner','bulk-assign','btn-select-unassigned','gm-prepare','gm-withdraw']){
      const b=view.querySelector('#'+id);if(b)b.disabled=!ready()||(ui.assign==='sourceMissing'&&!id.includes('export'))||(exporting&&id.includes('export'));
    }
    $('#bulk-n').textContent = nf(n);
    const units=n?createDispatchLedger(state.dispatch.filter(r=>ui.selected.has(r.id)),{assignments:state.assignments,drivers:state.drivers}).summary.units:0;
    $('#bulk-note').textContent = n ? `운송 ${nf(units)}대 · 섭외 가능 ${nf(allRows.filter(r=>ui.selected.has(r.id)&&eligible(r)).length)}건` : '';
    $$('#tbody [data-check]').forEach((c) => { c.checked = ui.selected.has(c.dataset.check); });
    const selAll = $('#select-all');
    if (selAll) {
      const checked = allRows.reduce((n, r) => n + (ui.selected.has(r.id) ? 1 : 0), 0);
      selAll.checked = allRows.length > 0 && checked === allRows.length;
      selAll.indeterminate = checked > 0 && checked < allRows.length;
    }
    $$('#tbody tr[data-id]').forEach((tr) => tr.classList.toggle('selected', ui.selectedId === tr.dataset.id));
  };

  const selectRow = (id, { scroll = false } = {}) => {
    ui.selectedId = id;
    syncSelection();
    const tr = $(`#tbody tr[data-id="${CSS.escape(id)}"]`);
    if(!tr&&scroll){
      const index=allRows.findIndex(row=>row.id===id);
      if(index>=0){showPage(Math.floor(index/PAGE_SIZE));ui.selectedId=id;syncSelection();}
    }
    const target=tr||view.querySelector('#tbody tr.selected');
    if (target && scroll) target.scrollIntoView({ block: 'nearest' });
    const r = state.dispatch.find((x) => x.id === id);
    if (r) renderSide(r);
  };

  const updateSelected = () => {
    // keep checkbox/row state without rebuilding the table
    syncSelection();
  };

  /* ---------------- side panel ---------------- */
  const safetyPill = (it) => {
    const cls = it.code === 'risk' || it.code === 'overdue' ? 'red'
      : it.code === 'pending' || it.code === 'planned' || it.code === 'missing' || it.code === 'due' ? 'amber'
        : it.code === 'scheduled' ? 'blue' : it.code === 'na' ? 'gray' : 'green';
    return `<span class="badge ${cls}" title="${esc(it.detail || it.raw || '')}">${esc(it.label)}</span>`;
  };

  const sideHtml = (r, inDrawer = false) => {
    if (!r) return `<div class="side-empty">${icon('board')}<strong>행을 선택하세요</strong><span>선택한 배차의 상세·기사·차량·안전점검을<br>화면을 옮기지 않고 확인할 수 있습니다.</span></div>`;
    const entry=ledger?.byId.get(r.id),isAssigned=entry?.kind==='assigned';r=effectiveRow(r);
    const drv = isAssigned&&!carrierAssigned(r)?(r.driverId?state.drivers.find(d=>d.id===r.driverId):driverByName(r.driver)):null;
    const phone=canEdit&&isAssigned&&!carrierAssigned(r)?String(r.driverPhone||drv?.phone||'').replace(/\D/g,''):'';
    const eq = state.equipment.find((e) => normalizePlate(e.plateNo) === normalizePlate(r.vehicleNo));
    const safs = safetyForPlate(state.safety, r.vehicleNo);
    const saf = safs[0];
    const ss = saf ? safetySummary(saf) : null;
    const meta = statusMeta[r.status] || statusMeta.normal;
    const recent = isAssigned&&!carrierAssigned(r)
      ? state.dispatch.filter((x) => x.driver === r.driver && x.id !== r.id && x.date <= r.date).sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 5)
      : [];
    const kv = (k, v, cls = '') => `<div class="kv ${cls}"><span>${k}</span><b>${v ?? '-'}</b></div>`;
    return `
      <div class="side-head">
        <div data-ui-layout="layout-flex-1-286372">
          <div class="row layout-gap-6px-3f0497"><span class="badge ${meta.cls}">${meta.label}</span><span class="tag">${esc(boardBrand(r)==='GM 뷰익'||boardBrand(r)==='GM'?boardBrand(r):brandOf(r)==='지커'?'지커':r.brand || brandOf(r))}</span><span class="tag">${esc(destinationRegion(r))}</span></div>
          <h3 data-ui-layout="layout-font-size-17px-fef184">${esc(orderCustomer(r.customer) || '거래처 미상')}</h3>
          <div class="small muted">${dateLabel(r.date, true)} · ${esc(r.origin || '-')} → ${esc(r.destination || '-')}</div>
        </div>
        ${inDrawer ? '' : `<button class="icon-btn" id="side-close" title="닫기" aria-label="닫기">${icon('close')}</button>`}
      </div>
      <div class="side-body">
        <div class="side-actions mm-side-top">
          ${canEdit&&!readOnly&&eligible(r)&&!closingFlags.get(r.id)?.sale&&!closingFlags.get(r.id)?.purchase?'<button type="button" class="btn btn-sm btn-primary" data-side-assign>기사·차량 배정</button>':''}
          ${canEdit&&supabaseMode()?'<button type="button" class="btn btn-sm" data-order-contact>담당자 · 연락처 확인</button><span role="status" data-manager></span>':''}
        </div>
        <div class="side-section">
          <div class="side-title">배차 정보</div>
          <section data-mail-inspect="${esc(r.id)}" data-order-key="${esc(mailKey(r))}" hidden></section>
          ${kv('차대번호', `<span class="mono">${esc(r.vin || '-')}</span>`)}
          ${kv('차종', esc(r.model || '-'))}
          ${kv('Comm No.',esc(r.commNo||r.commission||r.commissionNo||r.sourceSnapshot?.commNo||r.sourceSnapshot?.commission||'원장 미등록'))}
          ${r.gmLoad ? kv('광명 상차',esc((r.gmLoad.turn?r.gmLoad.turn+'회전 · ':'')+(r.gmLoad.method==='qr'?'기사 QR':'기사 명단 선택')+' · 상품차량 점검 완료 · '+new Date(r.gmLoad.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})))+kv('사전 배정 → 실제 기사',esc(r.gmLoad.plannedName+' → '+r.gmLoad.name)) : gmBoard[r.id]?kv('광명 상차',esc('사전 배정 · '+gmBoard[r.id].planned+(gmBoard[r.id].run?'':' · 실물 확인 대기'))):''}
          ${gmBoard[r.id]?.run?kv('광명 운송',esc(gmReceipt(gmBoard[r.id]))):''}
          ${gmBoard[r.id]?.phase==='loaded'&&workspaceProfile()?.role==='admin'?'<button type="button" class="btn btn-sm" data-gm-release="'+esc(gmBoard[r.id].run)+'">출발 전 상차 묶음 취소</button>':''}
          ${r.gmLoad&&!r.gmLoad.departedAt&&workspaceProfile()?.role==='admin'?'<button type="button" class="btn btn-sm" data-gm-undo="'+esc(r.id)+'" data-request="'+esc(r.gmLoad.request)+'">상차 보고 원복</button>':''}
          ${kv('상품차량 위치',yard.slot(r))}
          ${r.sheetLeg===1||r.sheetLeg===2?kv('경유 운송',r.sheetLeg+' / 2구간 · '+esc(r.sheetVia||'')+' · 시트 도착지 '+esc(r.sheetOriginalDestination||'')):''}
          ${kv('출발 / 도착', `${esc(r.origin || '-')} → ${esc(r.destination || '-')}`)}
          ${kv('대수 / 회전', `${dispatchUnits(r)?nf(dispatchUnits(r)):'대수 확인 필요'}${dispatchUnits(r)?'대':''} / ${Number(r.turn)>0?nf(r.turn)+'회전':'회전 미확인'}`)}
          ${kv('청구 / 하불', `${r.billed ? `${nf(r.billed)}원` : '-'} / ${r.unpaid ? `${nf(r.unpaid)}원` : '-'}`)}
          ${kv('비고', esc(r.note || '-'))}
          ${['admin','dispatch','safety'].includes(workspaceProfile()?.role)?'<a class="btn btn-sm" href="#/dispatch-advice?'+esc(new URLSearchParams({order:r.id,day:r.date,origin:r.origin||'',destination:r.destination||''}).toString())+'">지정 출발·도착 시각 / 기사 안내</a>':''}
          ${kv('원본', `${esc(r.sheet || r.tab || '-')} / ${esc(r.rowNumber || '-')}`)}
        </div>
        <div class="side-section">
          <div class="side-title">기사 · 차량</div>
          ${isAssigned ? `
            <div class="driver-mini">
              <div class="avatar layout-width-36px-763258">${esc((r.driver || '?').slice(0, 1))}</div>
              <div data-ui-layout="layout-flex-1-286372">
                <strong>${esc(partnerLabel(driverDisplayName(r.driver)))}</strong>
                <small>${esc(carrierAssigned(r)?ledger.byId.get(r.id)?.reason:drv?.type || '기사')} · ${phone.length>=9?`<span data-phone>${esc(phone.slice(0,3))}-****-${esc(phone.slice(-4))}</span> <button type="button" class="btn btn-sm" data-show-phone data-order="${esc(r.id)}">번호 보기</button>`:canEdit?'연락처 없음':'연락처 비공개'}</small>
              </div>
              <button class="icon-btn" id="side-copy" title="차대번호 복사" aria-label="차대번호 복사">${icon('copy')}</button>
            </div>
            <div class="row layout-gap-5px-3db41e"><span class="badge blue">${esc(r.vehicleNo || drv?.vehicleNo || '차량 미지정')}</span>${eq ? `<span class="tag">${esc(eq.type)} · ${nf(eq.capacity)}대</span>` : ''}</div>
          ` : `<div class="insight warn layout-padding-9px-10px-320afb">${icon('warning')}<div><b>${esc(operatingStage(entry).label)}</b>${entry?.reason?' · '+esc(entry.reason):''}</div></div>`}
          ${eq ? `<div class="tiny muted layout-margin-top-7px-a0fc2e">보험 ${esc(eq.insuranceExpiry || '-')} · 검사 ${esc(eq.inspectionExpiry || '-')} · ${eq.status === 'active' ? '가동' : '정비/휴차'}</div>` : ''}
        </div>
        <div class="side-section">
          <div class="side-title">안전점검 <span class="tiny muted">${saf ? esc(saf.company || '') : '차량 미등록'}</span></div>
          ${ss ? `
            <div class="row layout-gap-5px-30c14e"><span class="badge ${ss.status === 'risk' ? 'red' : ss.status === 'ok' ? 'green' : 'amber'}">${esc(ss.label)}</span><span class="tiny muted">완료율 ${ss.completion}%</span></div>
            <div class="safety-mini">${ss.all.slice(1, 6).map((it) => `<div><span>${esc(it.label)}</span>${safetyPill(it)}</div>`).join('')}</div>
            <button class="btn btn-xs btn-ghost w-full" id="side-safety">${icon('shield')} 안전점검 상세</button>
          ` : `<div class="small muted">${scoped&&!workspaceStoresReady(['safety'])?'차량별 점검 내용은 안전점검에서 확인하세요.':'이 차량번호의 안전점검 기록이 없습니다.'}</div><button class="btn btn-xs btn-ghost w-full" id="side-safety">${icon('shield')} 안전점검 열기</button>`}
        </div>
        ${recent.length ? `
        <div class="side-section">
          <div class="side-title">${scoped?'조회 기간 내 최근 배차':'최근 배차'} <span class="tiny muted">${esc(r.driver)}</span></div>
          ${recent.map((x) => `<button class="side-recent" data-recent="${x.id}"><span>${shortDate(x.date)}</span><b>${esc(x.destination || '-')}</b><em>${nf(unitsOf(x))}대</em></button>`).join('')}
        </div>` : ''}
        <div class="side-actions">
          ${yardAccess&&canOpenPage(workspaceProfile()?.role,'customer-share')&&noticeBrands.has(canonicalProductBrand(boardBrand(r)))?'<button type="button" class="btn btn-sm" data-notice-link>이 차량 고객 안내</button>':''}
          <button class="btn btn-sm btn-primary" id="side-incident">${icon('alert')} 사고·클레임</button>
          ${isAssigned&&!carrierAssigned(r)?`<button class="btn btn-sm btn-ghost" id="side-driver">${icon('search')} 기사 이력</button>`:''}
        </div>
      </div>`;
  };

  const bindSide = (root, close) => {
    yard.connect(root);
    bindMailReview(root);
    const id=ui.selectedId,latest=changes.get(id);
    const profile=workspaceProfile(),nonce=workspaceSession()?.nonce;
    const valid=()=>root.isConnected&&boardRoot.isConnected&&ui.selectedId===id&&canEdit&&nonce&&workspaceSession()?.nonce===nonce&&profile.id===workspaceProfile()?.id&&profile.accessRevision===workspaceProfile()?.accessRevision;
    root.querySelector('[data-side-assign]')?.addEventListener('click',()=>{
     if(!valid())return;
     close?.();bulkAssignModal(id);
    });
    const contact=root.querySelector('[data-order-contact]');
    if(contact)contact.onclick=async()=>{
     const row=allRows.find(item=>item.id===id),out=root.querySelector('[data-manager]');
     if(!row||!valid()||contact.disabled)return;
     contact.disabled=true;out.textContent='열람 권한 확인 중…';
     try{
      if(await workspaceRpc('mm_board_contact_read',{p_order:id},{timeoutMs:6000})!==true)throw Error();
      if(!valid()||!out.isConnected)return;
      const name=row.unloadName||(!row.unloadPhone&&row.customerName);
      const phone=row.unloadPhone||(!row.unloadName&&row.customerPhone);
      out.textContent='배차 원장 · '+(name||'담당자 미등록')+' · '+(phone||'연락처 미등록');
      const hide=()=>{out.textContent='';contact.disabled=false;document.removeEventListener('visibilitychange',hide);};
      document.addEventListener('visibilitychange',hide,{once:true});setTimeout(hide,30000);
     }catch{if(valid()){out.textContent='열람 권한과 원장 연결을 확인하세요.';contact.disabled=false;}}
    };
    root.querySelector('[data-notice-link]')?.addEventListener('click',async()=>{
      const row=allRows.find(r=>r.id===id);
      if(!row)return;
      try{
        const {showroomLink}=await import('../showroom-notices.js');
        if(!root.isConnected||ui.selectedId!==id||!canOpenPage(workspaceProfile()?.role,'customer-share'))return;
        close?.();location.hash=showroomLink(id,row.date,canonicalProductBrand(boardBrand(row)));
      }catch{toast('고객 안내 화면을 열 수 없습니다. 다시 시도하세요.','warn');}
    });
    if(latest){
      const note=document.createElement('div');note.className='insight';
      note.textContent='최근 변경 · '+latest.actor+' · '+latest.at+' · '+latest.oldDriver+' → '+latest.newDriver+(latest.restored?' · 복원됨':'');
      if(!latest.restored){const b=document.createElement('button');b.className='btn btn-sm';b.textContent='이전 배정으로';b.onclick=()=>undoEdit(id,latest,close);note.append(b);}
      (root.querySelector('.modal-body')||root).prepend(note);
    }
    const reveal=root.querySelector('[data-show-phone]');
    if(reveal)reveal.onclick=async()=>{
      if(!canEdit||reveal.disabled)return;
      const raw=state.dispatch.find(item=>item.id===reveal.dataset.order);
      if(!raw)return;
      reveal.disabled=true;
      try{
        if(supabaseMode()&&await workspaceRpc('mm_board_contact_read',{p_order:raw.id},{timeoutMs:6000})!==true)throw Error();
        if(!reveal.isConnected||!boardRoot.isConnected)return;
        const row=effectiveRow(raw),phone=row.driverPhone||(row.driverId?state.drivers.find(d=>d.id===row.driverId):driverByName(row.driver))?.phone;
        if(!phone)throw Error();
        const number=root.querySelector('[data-phone]'),mask=number.textContent;
        number.textContent=phone;reveal.hidden=true;
        const copy=document.createElement('button');copy.className='btn btn-sm';copy.textContent='전화번호 복사';
        copy.onclick=async()=>{try{await navigator.clipboard.writeText(String(phone));toast('전화번호를 복사했습니다.','success');}catch{toast('복사하지 못했습니다.','warn');}};
        reveal.after(copy);
        setTimeout(()=>{copy.remove();number.textContent=mask;reveal.hidden=false;reveal.disabled=false;},30000);
      }catch{reveal.disabled=false;toast('전화번호 열람 기록을 확인하지 못했습니다. 다시 시도하세요.','warn');}
    };
    const release=root.querySelector('[data-gm-release]');
    if(release)release.onclick=async()=>{
      if(!confirm('이 차량을 포함한 상차 묶음 전체를 취소할까요? 사전 배정은 그대로 유지됩니다.'))return;
      release.disabled=true;try{await workspaceRpc('mm_gm_cancel_load',{p_report:release.dataset.gmRelease});close?.();$('#board-read').click();}
      catch(error){toast(error.message,'warn');}finally{release.disabled=false;}
    };
    const undo=root.querySelector('[data-gm-undo]');
    if(undo)undo.onclick=async()=>{
      if(!confirm('이 VIN의 출발·상품차량 점검 기록을 해제하고 사전 배정으로 되돌릴까요?'))return;
      undo.disabled=true;try{await workspaceRpc('mm_gm_undo',{p_order:undo.dataset.gmUndo,p_request:undo.dataset.request});close?.();$('#board-read').click();}
      catch(error){toast(error.message,'warn');}finally{undo.disabled=false;}
    };
    if(readOnly)root.querySelectorAll('#side-incident,#side-safety').forEach(el=>el.remove());
    root.querySelector('#side-close')?.addEventListener('click', () => {
      if (close) close();
      else closeSplit();
    });
    root.querySelector('#side-copy')?.addEventListener('click', async () => {
      const raw = state.dispatch.find((x) => x.id === ui.selectedId),r=raw?effectiveRow(raw):null;
      if (!r?.vin) return;
      try { await navigator.clipboard.writeText(r.vin); toast('차대번호를 복사했습니다.', 'success'); } catch { toast('복사할 수 없습니다.', 'warn'); }
    });
    root.querySelector('#side-incident')?.addEventListener('click', () => {
      const raw = state.dispatch.find((x) => x.id === ui.selectedId),r=raw?effectiveRow(raw):null;
      if (r) { if (close) close(); openIncident(r); }
    });
    root.querySelector('#side-safety')?.addEventListener('click', () => {
      const raw = state.dispatch.find((x) => x.id === ui.selectedId),r=raw?effectiveRow(raw):null;
      if (r) { if (close) close(); location.hash = `#/safety?plate=${encodeURIComponent(r.vehicleNo || '')}`; }
    });
    root.querySelector('#side-driver')?.addEventListener('click', () => {
      const raw = state.dispatch.find((x) => x.id === ui.selectedId),r=raw?effectiveRow(raw):null;
      if (!r?.driver) return;
      if (close) close();
      if(scoped){location.hash='#/board?'+new URLSearchParams({q:r.driver,from:addDays(r.date,-90),date:addDays(r.date,30)});return;}
      clearBatch();ui.q = r.driver; ui.from = addDays(r.date, -90); ui.to = addDays(r.date, 30); ui.assign = '';
      $('#f-q').value = ui.q; $('#f-from').value = ui.from; $('#f-to').value = ui.to;
      resetView();
    });
    root.querySelectorAll('[data-recent]').forEach((b) => {
      b.onclick = () => {
        const row = state.dispatch.find((x) => x.id === b.dataset.recent);
        if (!row) return;
        if (close) close();
        if (row.date < ui.from || row.date > ui.to) {
          ui.from = row.date; ui.to = row.date;
          $('#f-from').value = row.date; $('#f-to').value = row.date;
          resetView();
        }
        selectRow(row.id, { scroll: true });
      };
    });
  };

  function closeSplit(){
    ui.selectedId=null;
    ui.split=false;
    savePrefs(ui);
    renderSide(null);
    syncSelection();
    splitButton.focus({preventScroll:true});
  }
  function renderSide(r) {
    const side=boardRoot.querySelector('#board-side');
    const visible=splitActive();
    const wide=splitWidth.matches;
    splitButton.querySelector('span').textContent=wide ? (visible?'분할 닫기':'분할 보기') : '상세 보기';
    splitButton.title=wide ? (visible?'상세창을 닫고 목록 넓히기':'목록과 배차 상세 나란히 보기') : '현재 행 또는 이 페이지 첫 배차의 상세 열기';
    splitButton.classList.toggle('btn-soft',visible);
    if(wide){
      splitButton.setAttribute('aria-controls','board-side');
      splitButton.setAttribute('aria-expanded',String(visible));
    }else{
      splitButton.removeAttribute('aria-controls');
      splitButton.removeAttribute('aria-expanded');
    }
    boardRoot.classList.toggle('with-side',visible);
    side.hidden=!visible;
    if(!visible){side.replaceChildren();return;}
    side.scrollTop=0;
    if(!r){
      side.innerHTML='<div class="side-head"><strong>배차 상세</strong><button type="button" class="icon-btn" id="side-close" aria-label="분할 닫기">'+icon('close')+'</button></div>'+
        (allRows.length?sideHtml(null):'<p class="side-empty">조회 조건에 맞는 배차가 없습니다.</p>');
      side.querySelector('#side-close').onclick=closeSplit;
      return;
    }
    side.innerHTML=sideHtml(r);
    bindSide(side);
  }

  const openDetail = (r) => {
    if (splitActive()) {
      ui.selectedId = r.id;
      syncSelection();
      renderSide(r);
      return;
    }
    const drawer = openDrawer({
      onClose(){view.querySelector('#tbody tr[data-id="'+CSS.escape(r.id)+'"]')?.focus({preventScroll:true});},
      title: orderCustomer(r.customer) || '배차 상세',
      sub: `${dateLabel(r.date, true)} · ${r.origin || '-'} → ${r.destination || '-'}`,
      wide: true,
      body: sideHtml(r, true),
      onMount(el, close) {
        ui.selectedId = r.id;
        bindSide(el, close);
        el.querySelector('[data-close]')?.focus({preventScroll:true});
      },
    });
    return drawer;
  };

  async function openIncident(r) {
    if(readOnly||!await wholeWorkspace())return;
    openModal({
      title: '사고·클레임 등록',
      sub: `${orderCustomer(r.customer) || ''} · ${r.vin || ''} · ${r.destination || ''}`,
      body: `<div class="form-grid">
        <div class="field"><label>유형</label><select class="select" id="inc-type"><option>클레임</option><option>사고</option><option>지연</option><option>미출고</option><option>기타</option></select></div>
        <div class="field"><label>심각도</label><select class="select" id="inc-sev"><option>중</option><option>상</option><option>하</option></select></div>
        <div class="field"><label>비용 (원)</label><input class="input" type="number" id="inc-cost" placeholder="0"></div>
        <div class="field full"><label>내용</label><textarea class="textarea" id="inc-desc">${esc(r.origin || '')} → ${esc(r.destination || '')} 운송 관련</textarea></div>
      </div>`,
      foot: `<button class="btn btn-ghost" data-close>취소</button><button class="btn btn-primary" id="inc-save">등록</button>`,
      onMount(el, close) {
        el.querySelector('#inc-save').onclick = async () => {
          await saveIncident({
            date: r.date, type: el.querySelector('#inc-type').value, severity: el.querySelector('#inc-sev').value,
            driverId: r.driverId || '', driverName: r.driver, vehicleNo: r.vehicleNo, vin: r.vin,
            customer: r.customer, destination: r.destination, cost: num(el.querySelector('#inc-cost').value),
            description: el.querySelector('#inc-desc').value.trim(),
          });
          close();
          toast('사고·클레임에 등록했습니다. 평가에 반영됩니다.', 'success');
        };
      },
    });
  }

  /* ---------------- selection / bulk ---------------- */
  const selectedRows = () => allRows.filter(row => ui.selected.has(row.id));

  const bulkAssignModal = async (singleId) => {
    if(readOnly||!await wholeWorkspace())return;
    const rows = singleId ? state.dispatch.filter(r=>r.id===singleId) : selectedRows();
    if(!rows.length||rows.some(r=>!allRows.some(x=>x.id===r.id)))return toast('현재 목록에서 배차를 다시 선택하세요.','warn');
    const candidates=rows.filter(eligible);
    if (!candidates.length) return toast('선택한 건 중 배정 가능한 미배차 건이 없습니다.', 'warn');
    const dates = [...new Set(candidates.map((r) => r.date))];
    const activeDrivers = directoryDrivers(state.drivers).filter((d) => dates.every(date => availabilityOn(d,date,state.equipment).available)).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    if (!activeDrivers.length) return toast('선택한 날짜에 모두 운행 가능한 기사가 없습니다. 기사 스케줄을 확인하세요.', 'warn');
    openModal({
      title: '기사 일괄 배정',
      sub: `선택 ${nf(rows.length)}건 중 배정 가능 ${nf(candidates.length)}건`,
      body: `<div class="insight layout-margin-bottom-12px-b56987">${icon('info')}<div>선택한 미배차 건을 한 기사에게 <b>확정 배차</b>합니다. 이미 배차된 건·예외 건은 자동으로 제외됩니다.<br><span class="tiny">${dates.map((d) => `${shortDate(d)} ${nf(candidates.filter((r) => r.date === d).length)}건`).join(' · ')}</span></div></div>
        <div class="field"><label>배정 기사</label><select class="select" id="ba-driver"><option value="" selected disabled>기사를 선택하세요</option>${activeDrivers.map((d) => `<option value="${d.id}">${esc(d.name)} · ${esc(d.vehicleNo || '차량 미지정')} · ${esc(d.type || '')}</option>`).join('')}</select></div>
        <div class="grid grid-2 layout-margin-top-10px-df9281">
          ${(() => {
            const c = candidates.reduce((s, r) => s + (unitsOf(r)), 0);
            return `<div class="stat-tile"><span>배정 대수</span><b>${nf(c)}대</b></div><div class="stat-tile"><span>제외</span><b>${nf(rows.length - candidates.length)}건</b></div>`;
          })()}
        </div>`,
      foot: `<button class="btn btn-ghost" data-close>취소</button><button class="btn btn-primary" id="ba-go" disabled>${icon('check')} 확정 배정</button>`,
      onMount(el, close) {
        el.querySelector('#ba-driver').onchange=e=>{el.querySelector('#ba-go').disabled=!e.target.value;};
        el.querySelector('#ba-go').onclick = async () => {
          const driver = state.drivers.find((d) => d.id === el.querySelector('#ba-driver').value);
          if (!driver||working) return;
          if(!driver.vehicleNo)return toast('기사의 운송차량을 먼저 등록하세요.','warn');
          close();working=true;
          try {
            if(!await confirmBox(dates.slice().sort()[0]+' ~ '+dates.slice().sort().at(-1)+' · '+nf(candidates.length)+'건을 '+driver.name+' · '+driver.vehicleNo+'에 배정합니다.',{title:'배차 완료 확인',ok:'배정 확정'}))return;
            await assertWritable(candidates);
            const before=state.assignments.slice();
            const freshReview=await loadDispatchReview([...dates].sort()[0],[...dates].sort().at(-1));
            if(candidates.some(r=>pendingReview(effectiveRow(r),freshReview)))throw Error('원본 대조 결과가 변경됐습니다. 배차판에서 다시 선택하세요.');
            const res = await bulkAssignOrders(candidates, driver);
            await saved();
            if(candidates.length===1&&res.plans.length)rememberEdit(candidates[0],before,'기사 배정','미배차',driver.name,res.plans.map(p=>p.id));
            refreshOverlay();
            ui.selected.clear();
            resetView();
            toast(`${nf(res.assigned)}대를 ${driver.name} 기사로 확정 배정했습니다.${res.skipped ? ` (${res.skipped}건 제외)` : ''}`, 'success', 5000);
          } catch (err) { toast(`배정 실패: ${err.message}`, 'error'); } finally {working=false;}
        };
      },
    });
  };

  const openColumns = () => {
    openModal({
      title: '표시할 열',
      sub: '차종·차대번호, 상품차량 위치, 대수 등 필요한 열을 선택하세요. 추가한 열은 이 기기에 저장됩니다.',
      body: `<button type="button" class="btn btn-sm" id="col-basic">기본 ${yardAccess?9:8}열</button><div class="column-grid">${Object.entries(COLS).filter(([k])=>k!=='shipping'||yardAccess).map(([k, c]) => `<label class="check"><input type="checkbox" data-col="${k}" ${k==='status'?'disabled':''} ${ui.cols.has(k) ? 'checked' : ''}> ${c.label}</label>`).join('')}</div>`,
      foot: `<button class="btn btn-ghost" data-close>취소</button><button class="btn btn-primary" id="col-apply">적용</button>`,
      onMount(el, close) {
        el.querySelector('#col-basic').onclick=()=>el.querySelectorAll('[data-col]').forEach(i=>{i.checked=BASIC_COLS.includes(i.dataset.col);});
        el.querySelector('#col-apply').onclick = () => {
          const next = [...el.querySelectorAll('[data-col]:checked')].map((c) => c.dataset.col);
          if (!next.length) return toast('열을 하나 이상 선택하세요.', 'warn');
          ui.cols = new Set(next);
          savePrefs(ui);
          close();
          resetView();
        };
      },
    });
  };

  let exporting=false;
  const exportRows = async (rows, name) => {
    if(!ready())return toast('원본 대조 완료 후 내보낼 수 있습니다.','warn');
    if(exporting)return;
    if(!rows.length)return toast('내보낼 데이터가 없습니다.','warn');
    exporting=true;
    const buttons=Array.from(view.querySelectorAll('#btn-export,#bulk-export')).filter(b=>!b.disabled);
    buttons.forEach(b=>{b.disabled=true;});
    try{
      const snapshot=rows.map(r=>({...effectiveRow(r)}));
      const owner=workspaceProfile()?.id;
      if(yardAccess)toast('상품차량 위치를 확인하고 엑셀을 준비합니다.','info');
      const locations=await yard.exportPositions(snapshot);
      if(!boardRoot.isConnected||owner!==workspaceProfile()?.id||!ready())return;
      if(rows.some(r=>!allRows.includes(r)))return toast('목록이 바뀌었습니다. 다시 내보내세요.','warn');
      if(yardAccess&&!['admin','dispatch','safety'].includes(workspaceProfile()?.role))return;
      const data=snapshot.map(r=>toExportRow(r,locations.get(r.id)||''));
      await exportXlsx({배차판:[EXPORT_HEADERS,...data]},name);
    }catch(e){toast(e.message||'배차판 내보내기 실패','error');}
    finally{exporting=false;if(boardRoot.isConnected)syncSelection();}
  };

  /* ---------------- table events ---------------- */
  $('#tbody').addEventListener('click', (e) => {
    const check = e.target.closest('[data-check]');
    if (check) {
      selectKeys(ui.selected,[check.dataset.check],check.checked);
      updateSelected();
      return;
    }
    const statusBtn=e.target.closest('[data-stage-action]');
    if(statusBtn){
      const id=statusBtn.closest('tr').dataset.id,row=state.dispatch.find(r=>r.id===id);
      if(!row||!canEdit)return;
      const item=ledger.byId.get(id),stage=operatingStage(item,closingFlags.get(id));
      const assignable=eligible(row),releasable=item.kind==='assigned'&&!carrierAssigned(effectiveRow(row));
      openModal({title:stage.label,sub:row.date+' · '+(row.vin||'')+' · '+(row.destination||''),
        body:'<p>'+esc(stage.detail||'기사·차량 배정과 원본 배차 자료로 상태를 판정합니다.')+'</p><p>자료 확인·운송 제외는 원본과 실운송 검증 결과에 따릅니다.</p>',
        foot:'<button class="btn" data-detail>배차 상세</button>'+(stage.closed?'':assignable?'<button class="btn btn-primary" data-action>기사·차량 배정</button>':releasable?'<button class="btn btn-danger" data-action>선택 1건 배정 해제</button>':''),
        onMount(el,close){el.querySelector('[data-detail]').onclick=()=>{close();openDetail(row);};
          el.querySelector('[data-action]')?.addEventListener('click',()=>{close();if(assignable)bulkAssignModal(id);else releaseSelection(new Set([id]));});}});
      return;
    }
    if(e.target.closest('details,a,button,input,select,textarea,label,.sel')&&!e.target.closest('[data-order-detail]'))return;
    const tr=e.target.closest('tr[data-id]');
    if(!tr||e.detail>1)return;
    const r=state.dispatch.find(x=>x.id===tr.dataset.id);
    if(r){tr.focus({preventScroll:true});ui.selectedId=r.id;syncSelection();openDetail(r);}
  });

  $('#board-scroll').addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229 || e.target.closest('input, textarea, select, button, [contenteditable=true]')) return;
    const current=e.target.closest('tr[data-id]');
    if(current&&e.altKey&&e.key==='Enter'){e.preventDefault();current.querySelector('[data-stage-action]')?.click();return;}
    if(current&&(e.key==='Enter'||e.key===' ')){
      e.preventDefault();if(e.repeat)return;
      if(e.shiftKey&&e.key===' ')current.querySelector('[data-check]').click();
      else current.querySelector('[data-order-detail]').click();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(e.key)) return;
    if (e.key === 'Escape') {
      if(ui.full){setFull(false);return;}
      if(splitActive()){closeSplit();return;}
      ui.selectedId=null;syncSelection();
      return;
    }
    e.preventDefault();
    const idx = allRows.findIndex((r) => r.id === (current?.dataset.id||ui.selectedId));
    const next = Math.max(0, Math.min(allRows.length - 1, idx + (e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0)));
    if (allRows[next]) {
      const targetPage=Math.floor(next/PAGE_SIZE);
      if(targetPage!==ui.page)showPage(targetPage);
      selectRow(allRows[next].id, { scroll: true });
      view.querySelector('#tbody tr.selected')?.focus({preventScroll:true});
      if (e.key === 'Enter') openDetail(allRows[next]);
    }
  });
  $('#btn-scroll-top').onclick = () => { $('#board-scroll').scrollTo({ top: 0, behavior: 'smooth' }); };

  $('#btn-select-unassigned').onclick = async () => {
    const rows=allRows.filter(eligible);
    if (!rows.length) return toast('현재 필터에 미배차 건이 없습니다.', 'warn');
    if (rows.length > 300 && !(await confirmBox(`미배차 ${nf(rows.length)}건을 모두 선택할까요?`, { title: '미배차 선택', ok: '선택' }))) return;
    selectKeys(ui.selected,rows.map(r=>r.id),true);
    syncSelection();
  };
  $('#bulk-clear').onclick = () => { ui.selected.clear(); syncSelection(); };
  $('#bulk-assign').onclick = ()=>bulkAssignModal();
  $('#bulk-export').onclick = () => exportRows(selectedRows(), `M&M_선택배차_${todayStr()}.xlsx`);
  for(const [id,name] of [['gm-prepare','mm_gm_prepare'],['gm-withdraw','mm_gm_withdraw']]){
    const button=view.querySelector('#'+id);if(!button)continue;
    button.onclick=async()=>{
      const rows=selectedRows();if(!rows.length||rows.length>200)return toast('같은 구간의 배차 1~200건을 선택하세요.','warn');
      const counts=new Map();for(const r of rows)counts.set(r.driver||'기사 확인 필요',(counts.get(r.driver||'기사 확인 필요')||0)+1);
      if(!confirm((id==='gm-prepare'?'사전 배정 기사에게 이 묶음의 VIN 조회·상차 권한을 부여할까요?':'아직 사용하지 않은 묶음을 회수할까요?')+'\n'+rows.length+'대 · '+[...counts].map(([k,v])=>k+' '+v+'대').join(' / ')))return;
      button.disabled=true;try{await workspaceRpc(name,{p_ids:rows.map(r=>r.id),...(id==='gm-prepare'?{p_preview:Object.fromEntries(rows.map(r=>[r.id,['date','vin','driverId','driver','vehicleNo','origin','destination'].map(k=>String(r[k]??''))]))}:{})});toast(id==='gm-prepare'?'기사별 사전 배정 대수를 저장했습니다.':'묶음을 회수했습니다.','success');$('#board-read').click();}
      catch(error){toast(error.message,'warn');}finally{button.disabled=false;}
    };
  }
  const partnerButton=$('#bulk-partner');
  if(partnerButton)partnerButton.onclick=async()=>{
    try{const {choosePartner}=await import('./partner-orders.js');const rows=selectedRows();
      const current=()=>ready()&&boardRoot.isConnected&&ownerKey()===identity&&rows.length===ui.selected.size&&rows.every(r=>ui.selected.has(r.id)&&!separatedOrder(r,reviewBasis));
      if(!rows.length||!current())return toast('원본 대조와 선택 대상을 확인하세요.','warn');
      choosePartner(rows,()=>{ui.selected.clear();showPage(ui.page);},current);}
    catch(e){toast(e.message,'error');}
  };
  $('#btn-export').onclick = () => exportRows(allRows, `M&M_배차내역_${ui.from || 'all'}_${ui.to || 'all'}.xlsx`);

  /* ---------------- filters ---------------- */
  const setRange = async (from, to, segment = '') => {
    const follow=['today','tomorrow','next-day'].includes(segment)?segment:'';
    if(scoped && (follow||relative||from!==ui.from||to!==ui.to)){
      if(validDate(from)&&validDate(to)&&from<=to){
        const query=new URLSearchParams({view:'manage',...(follow?{follow}:{date:to,from})});
        for(const k of ['q','change','assign','region','brand','origin','sort','dir','closing','evidence'])if(ui[k])query.set(k,ui[k]);
        if(location.hash==='#/board?'+query)return renderBoard(view,{...ctx,params:query,refreshRange:true});
        location.hash='#/board?'+query;
        return;
      }
      if(!await wholeWorkspace())return;
    }
    if(from!==ui.from || to!==ui.to)ui.selected.clear();
    ui.from = from; ui.to = to;
    $('#f-from').value = from; $('#f-to').value = to;validateDates();
    $$('#range-seg button').forEach((b) => b.classList.toggle('active', b.dataset.range === segment));
    resetView();
  };
  const searchBox=$('#f-q');
  searchBox.title='엑셀에서 전체 차대번호 또는 끝 9자리 여러 셀을 복사해 붙여넣으면 일치한 행을 선택합니다.';
  const clearBatch=()=>{if(vinBatch)ui.selected.clear();vinBatch=null;selectPasted=false;};
  const typeSearch=debounce(()=>{if(!vinBatch){ui.q=searchBox.value;resetView();}},180);
  searchBox.addEventListener('input',()=>{ui.selected.clear();clearBatch();syncSelection();typeSearch();});
  searchBox.addEventListener('paste',event=>{
    const batch=pastedVins(event.clipboardData?.getData('text/plain')||'');
    if(!batch)return;
    event.preventDefault();searchBox.value=ui.q='';vinBatch=batch;selectPasted=true;resetView();
  });
  $('#vin-paste-clear').onclick=()=>{clearBatch();resetView();searchBox.focus();};
  $('#month-strip').onclick=e=>{
    const month=e.target.closest('[data-month]')?.dataset.month;
    if(monthDays.has(month))setRange(...monthRange(month));
  };
  $('#date-strip').onclick=e=>{
    const day=e.target.closest('[data-date]')?.dataset.date;
    if(!day)return;
    if(day!==workspace.workdate)setWorkdate(day);
    const wd=$('#workdate-label');if(wd)wd.textContent=dateLabel(day,true);
    setRange(day,day);
  };
  for(const field of [$('#f-from'),$('#f-to')]){
    field.setAttribute('aria-describedby','board-dates-note');
    field.oninput=field.onchange=()=>validateDates();
    field.onkeydown=e=>{if(e.key==='Enter'&&validateDates())$('#board-read').click();};
  }
  validateDates();
  $('#f-close').value=ui.closing;$('#f-evidence').value=ui.evidence;
  $('#f-evidence').onchange=e=>{ui.evidence=e.target.value;resetView();};
  $('#f-close').onchange=e=>{ui.closing=e.target.value;resetView();};
  $('#f-close-refresh').onclick=()=>{period=null;resetView(true);};
  $('#f-assign').addEventListener('change', (e) => { ui.selected.clear();ui.assign = e.target.value; resetView(); });
  const selectRegion=name=>{
    if(ui.region===name)return;
    ui.region=name;$('#f-region').value=name;
    ui.selected.clear();ui.selectedId=null;
    resetView();
  };
  regionOptions.onclick=e=>{
    const button=e.target.closest('button[data-zone]');
    if(button&&!button.disabled)selectRegion(button.dataset.zone);
  };
  $('#f-region').addEventListener('change',e=>selectRegion(e.target.value));
  $$('#range-seg button').forEach((b) => {
    b.onclick = () => {
      const v = b.dataset.range;
      const d = seoulWorkday();
      const range = relativeBoardRange(new URLSearchParams({follow:v}),d,addDays);
      if (range?.mode === v) setRange(range.from,range.to,v);
      else if (v === '7') setRange(addDays(d, -6), d, '7');
      else if (v === '30') setRange(addDays(d, -29), d, '30');
      else setRange('', '', 'all');
    };
  });

  $('#btn-density').onclick=e=>{
    const button=e.target.closest('[data-density]');if(!button)return;
    ui.density=button.dataset.density;
    for(const b of $('#btn-density').querySelectorAll('button')){
      b.setAttribute('aria-pressed',String(b===button));
      $('#tbl').classList.toggle(b.dataset.density,b===button);
    }
    savePrefs(ui);
  };
  splitButton.onclick = () => {
    const row=allRows.find(r=>r.id===ui.selectedId)||allRows[ui.page*PAGE_SIZE];
    if(!splitWidth.matches){
      if(!row)return toast('조회 조건에 맞는 배차가 없습니다.','warn');
      ui.selectedId=row.id;
      syncSelection();
      return openDetail(row);
    }
    if(ui.split){closeSplit();return;}
    ui.split=true;
    savePrefs(ui);
    if(row)selectRow(row.id);
    else renderSide(null);
    const side=boardRoot.querySelector('#board-side');
    if(side.getBoundingClientRect().top>window.innerHeight-120)side.scrollIntoView({block:'start'});
  };
  let wasWide=splitWidth.matches;
  const boardSize=new ResizeObserver(()=>{
    if(!boardRoot.isConnected){boardSize.disconnect();return;}
    if(wasWide===splitWidth.matches)return;
    wasWide=splitWidth.matches;
    renderSide(allRows.find(r=>r.id===ui.selectedId));
  });
  boardSize.observe(boardRoot);
  $('#btn-columns').onclick = openColumns;
  const setFull = (v) => {
    ui.full = v;
    document.body.classList.toggle('board-focus', v);
    $('#btn-full').innerHTML = `${icon(v ? 'minimize' : 'maximize')} ${v ? '집중 종료' : '집중'}`;
  };
  $('#btn-full').onclick = () => setFull(!ui.full);
  window.addEventListener('hashchange', () => document.body.classList.remove('board-focus'), { once: true });

  function showDuplicates(){
    if(!validateDates())return;
    if($('#f-from').value!==ui.from||$('#f-to').value!==ui.to)return toast('변경한 기간을 먼저 조회하세요.','warn');
    refreshOverlay();
    const {from,to}=ui;
    const groups=[...ledger.groups.values()].filter(g=>g.identity&&g.items.length>1);
    const held=groups.filter(g=>g.kind==='held').length;
    const skipped=period.rows.filter(r=>!ledger.byId.get(r.id)?.group?.identity).length;
    const marked=ledger.summary.duplicateRecords;
    const list=groups.sort((a,b)=>Number(b.kind==='held')-Number(a.kind==='held'));
    openModal({title:'VIN 중복 점검',size:'xl',
      sub:from+' ~ '+to+' · 검색 필터와 관계없이 조회 기간 전체 '+nf(period.rows.length)+'건',
      body:`<p role="status"><b>${!period.rows.length?'점검할 배차가 없습니다.':skipped===period.rows.length?'VIN 또는 구간이 없어 비교할 수 없습니다.':!list.length?'비교 가능한 배차에서 동일 조건 중복이 없습니다.':'중복 후보 '+nf(groups.length)+'묶음 · 확인 필요 '+nf(held)+'묶음 · 집계 제외 중복 '+nf(marked)+'건'}</b></p>
        <p class="small muted">운송일, VIN, 출발지, 도착지, 거래처, 차종, 도착일이 같은 배차를 비교합니다. VIN 또는 구간 누락으로 비교 제외 ${nf(skipped)}건. 점검만으로 원본이 변경되지 않습니다.</p>
        ${list.length?`<div class="scroll-x layout-max-height-55vh-8b25df"><table class="data"><thead><tr><th>운송일 · VIN</th><th>거래처 · 구간</th><th>기사 · 운송차량 · 원본 행</th><th>판정</th></tr></thead>
        <tbody>${list.map(g=>`<tr><td>${esc(g.row.date)}<br>${esc(g.row.vin)}</td><td>${esc(g.row.customer)}<br>${esc(g.row.origin)} → ${esc(g.row.destination)}</td>
          <td>${g.items.map(({raw:r,row})=>esc([row.driver||'미배차',row.vehicleNo||'차량 미지정',r.sheet||r.tab,r.rowNumber?r.rowNumber+'행':''].filter(Boolean).join(' · '))).join('<br>')}</td>
          <td>${g.kind==='held'?esc(g.reason):'동일 내용 · '+nf(g.exactCopies)+'건 집계 제외'}</td></tr>`).join('')}</tbody></table></div>`:''}`,
      foot:'<span role="status" data-check-status></span><button class="btn" data-check-full>보관·복원 검토</button><button class="btn btn-primary" data-close>닫기</button>',
      onMount(el,close){
        const review=el.querySelector('[data-check-full]'),status=el.querySelector('[data-check-status]');
        review.onclick=async()=>{
          if(preparation){status.textContent='원장을 준비 중입니다. 잠시 후 다시 시도해 주세요.';return;}
          review.disabled=true;status.textContent='배정·정산·마감 연결 확인 중…';
          try{
            if(!await wholeWorkspace())throw Error('원장 준비 실패 · 다시 시도해 주세요.');
            const result=await reviewDuplicates(from,to);
            if(!el.isConnected||!boardRoot.isConnected)return;
            if(from!==ui.from||to!==ui.to)throw Error('조회 기간이 변경되어 다시 점검해야 합니다.');
            close();
            archiveReview(from,to,result);
          }catch(e){status.textContent=e.message;review.disabled=false;}
        };
      }});
  }
  view.querySelector('#btn-duplicates')?.addEventListener('click',showDuplicates);
  function archiveReview(from,to,result){
      openModal({title:'중복 보관·복원 검토',size:'xl',body:`<p>${esc(from)} ~ ${esc(to)} · 원장 ${nf(result.totalRows)}행 · 대수 2 이상 ${nf(result.multipleUnits)}행 · 같은 VIN·운송일·거래처·차종·구간·도착일자 ${nf(result.groups.length)}개 그룹. 빈칸 보완 가능한 중복 ${nf(result.archiveCount)}건 / ${nf(result.archiveUnits)}대 정리 가능. 배정·정산·마감 연결 ${nf(result.protectedGroups)}그룹 / 실제 내용 충돌 ${nf(result.conflictGroups)}그룹 보류.</p><p class="small muted">${!result.archiveCount?'정리 가능한 건이 없어 버튼이 비활성화되어 있습니다. 아래 판정과 연결 여부를 확인하세요. ':''}정보가 더 많은 원본을 유지하고 한쪽에만 있는 차량번호·연락처·코드 등 빈칸을 보완합니다. 양쪽에 서로 다른 값이 있거나 가배차·정산·마감에 연결된 그룹은 보류합니다. 가배차 연결만 남았다면 창을 닫고 전체 배차 취소 후 다시 점검하세요. 정산·마감 자료는 담당자 확인이 필요합니다. 같은 VIN의 다른 구간은 별도 운송으로 유지합니다. 정리한 원본은 보관하며 복원할 수 있습니다.</p><div class="scroll-x layout-max-height-55vh-8b25df"><table class="data"><thead><tr><th>VIN / 구간</th><th>등록 내용 / 원본</th><th>판정</th></tr></thead><tbody>${result.groups.map(g=>`<tr><td>${esc(g.rows[0].vin)}<br>${esc(g.rows[0].origin)} → ${esc(g.rows[0].destination)}</td><td>${g.rows.map(r=>`${esc(r.driver || '미배차')} · ${nf(unitsOf(r))}대 · ${esc(r.sourceFile || '-')} / ${esc(r.sheet || r.tab || '')} ${esc(r.rowNumber || '')}행`).join('<br>')}</td><td>${g.protectedGroup?'배정·정산·예외 연결: 보류':g.conflict?'서로 다른 값: 확인 필요':'빈칸 보완 후 정리 가능'}</td></tr>`).join('') || '<tr><td colspan="3">동일 구간 중복이 없습니다.</td></tr>'}</tbody></table></div>`,foot:`<button class="btn btn-ghost" data-close>닫기</button>${result.lastArchive?'<button class="btn btn-ghost" id="dup-restore">최근 정리 복원</button>':''}<button class="btn btn-danger" id="dup-apply" ${result.archiveCount?'':'disabled'}>중복 보관·정리 (빈칸 보완)</button>`,onMount(el,close){
        el.querySelector('#dup-apply').onclick=async()=>{if(!await confirmBox('같은 운송의 빈칸을 보완하고 중복 원본을 보관 후 집계에서 제외할까요? 서로 다른 값이 있거나 배정·정산에 연결된 건은 유지합니다.',{title:'중복 정리',ok:'보관·정리',danger:true}))return;try{const done=await reviewDuplicates(from,to,true);close();renderBoard(view,ctx);toast(`${nf(done.archiveCount)}건 / ${nf(done.archiveUnits)}대 중복 정리 완료`,'success');}catch(e){toast(e.message,'error');}};
        el.querySelector('#dup-restore')?.addEventListener('click',async()=>{if(!await confirmBox('최근 정리 자료를 복원할까요? 중복 대수가 다시 집계됩니다.'))return;try{await restoreDuplicateArchive(result.lastArchive.key);close();renderBoard(view,ctx);toast('복원 완료','success');}catch(e){toast(e.message,'error');}});
      }});
  }
  const changes=new Map();
  let working=false;
  async function assertWritable(rows){
    if(!canEdit||!boardRoot.isConnected||!rows.length)throw Error('배차를 다시 선택하세요.');
    const days=rows.map(r=>r.date).sort();
    const flags=await loadClosingStatus(days[0],days.at(-1));
    if(!boardRoot.isConnected||rows.some(r=>flags.get(r.id)?.sale||flags.get(r.id)?.purchase))throw Error('이미 마감된 건은 변경할 수 없습니다.');
  }
  async function saved(){
    if(supabaseMode())await confirmSupabaseSaved();
  }
  function rememberEdit(raw,plans,action,oldDriver,newDriver,affected){
    const keys=new Set(affected);
    const related=p=>keys.has(p.id)||p.orderIds?.includes(raw.id);
    const updated=state.dispatch.find(r=>r.id===raw.id);
    if(!updated)return;
    const dayPlans=JSON.stringify(state.assignments.filter(p=>p.date===raw.date).sort((a,b)=>a.id.localeCompare(b.id)));
    const change={day:raw.date,dayPlans,at:new Date().toLocaleTimeString('ko-KR'),actor:workspaceProfile()?.name||'현재 사용자',
      action,oldDriver,newDriver,before:{dispatch:[raw],assignments:plans.filter(related)},
      after:{dispatch:[updated],assignments:state.assignments.filter(related)}};
    changes.set(raw.id,change);
    const line=view.querySelector('#board-undo');
    if(!line)return;
    line.hidden=false;line.textContent=raw.date+' · '+(raw.vin||raw.destination)+' · '+action+' 완료 ';
    const undo=document.createElement('button');undo.className='btn btn-sm';undo.textContent='되돌리기';
    undo.onclick=()=>undoEdit(raw.id,change);line.append(undo);
    setTimeout(()=>{if(undo.isConnected)line.hidden=true;},5000);
  }
  async function undoEdit(id,item,close){
    if(working||changes.get(id)!==item||item.restored)return;
    working=true;
    try{
      await assertWritable(item.after.dispatch);
      await restoreBoardEdit(item);
      item.restored=true;await saved();
      close?.();$('#board-undo').hidden=true;period=null;resetView();toast('이전 배정으로 복원했습니다.','success');
    }catch(e){toast(e.message,'warn');}finally{working=false;}
  }
  async function releaseSelection(ids){
    if(working||!canEdit||!ids.size||!validateDates())return;
    if($('#f-from').value!==ui.from||$('#f-to').value!==ui.to)return toast('변경한 기간을 먼저 조회하세요.','warn');
    working=true;
    const from=ui.from,to=ui.to;
    try{
      if(!await wholeWorkspace())return;
      const rows=state.dispatch.filter(r=>ids.has(r.id)&&r.date>=from&&r.date<=to);
      const visible=new Set(allRows.map(a=>a.id));
      if(rows.length!==ids.size||!rows.every(r=>visible.has(r.id)))throw Error('현재 결과 밖의 선택이 있습니다. 선택을 해제한 뒤 다시 선택하세요.');
      const flags=await loadClosingStatus(from,to);
      const blocked=new Set([...flags].filter(([,f])=>f.sale||f.purchase).map(([id])=>id));
      const preview=await cancelAssignments(from,to,true,ids,blocked);
      if(!preview.count)throw Error('해제할 배정이 없습니다. 마감·운송 진행·일부만 선택한 확정 편성을 확인하세요.');
      const first=preview.before.dispatch[0],prior=effectiveRow(first).driver||'배정';
      if(!await confirmBox(from+' ~ '+to+' 선택 '+nf(rows.length)+'건 중 '+nf(preview.count)+'건의 기사·차량·회전 배정을 해제합니다. '+(preview.count===1?(first.vin||first.destination)+' · '+prior+' ':'')+'보호 또는 미배정 '+nf(rows.length-preview.count)+'건은 유지합니다. 선택한 운송은 가배차안에서도 빠집니다.',{title:'선택 배정 해제',ok:'배정 해제',danger:true}))return;
      await assertWritable(preview.before.dispatch);
      const result=await cancelAssignments(from,to,false,ids,blocked,preview.before);
      await saved();ui.selected.clear();ui.selectedId=null;period=null;resetView();renderSide(null);
      if(result.count===1)rememberEdit(first,result.before.assignments,'배정 해제',prior,'미배차',result.before.assignments.map(p=>p.id));
      else toast(nf(result.count)+'건 배정 해제 완료','success');
    }catch(e){toast(e.message,'warn');}finally{working=false;}
  }
  $('#btn-unassign-all').onclick=()=>releaseSelection(new Set(ui.selected));
  $('#btn-clean').onclick=async()=>{
    if(!admin||working||!validateDates()||$('#btn-clean').disabled||!ui.from||!ui.to)return;
    const from=ui.from,to=ui.to;
    working=true;
    try{
      if(!await wholeWorkspace())return;
      const target=()=>state.dispatch.filter(r=>r.date>=from&&r.date<=to);
      const items=target(),ids=new Set(items.map(r=>r.id));
      if(!items.length)throw Error('삭제할 자료가 없습니다.');
      if(state.assignments.some(p=>p.orderIds?.some(id=>ids.has(id))))throw Error('연결된 편성이 있습니다. 편성 내역을 먼저 확인하세요.');
      const span=from===to?from:from+' ~ '+to;
      const message=span+' 전체 배차 '+nf(items.length)+'건을 삭제합니다. 검색·선택 조건은 적용되지 않습니다. 되돌릴 수 없습니다.';
      if(!await confirmBox(message,{title:'기간 삭제 · 1/2',ok:'대상 확인',danger:true}))return;
      const verified=await new Promise(resolve=>openModal({title:'기간 삭제 · 2/2',sub:message,
        body:'<label>확인할 기간을 그대로 입력하세요. <b>'+esc(span)+'</b><input class="input" autocomplete="off" id="delete-span"></label>',
        foot:'<button class="btn" data-close>취소</button><button class="btn btn-danger" id="delete-ok" disabled>영구 삭제</button>',
        onMount(el,close){const field=el.querySelector('#delete-span'),ok=el.querySelector('#delete-ok');
          field.oninput=()=>ok.disabled=field.value.trim()!==span;
          ok.onclick=()=>{if(field.value.trim()===span){resolve(true);close();}};field.focus();},
        onClose:()=>resolve(false)}));
      if(!verified)return;
      await assertWritable(items);
      const latest=target();
      if(ui.from!==from||ui.to!==to||latest.length!==items.length||latest.some(r=>!ids.has(r.id)))throw Error('대상이 변경됐습니다. 다시 조회하세요.');
      const n=await deleteDispatchByDates(from,to);
      await saved();ui.selected.clear();changes.clear();period=null;resetView();toast(nf(n)+'건을 삭제했습니다.','success');
    }catch(e){toast(e.message,'error');}finally{working=false;}
  };
  view.querySelector('#btn-sheet-history')?.addEventListener('click',()=>openSheetHistory(ui.from||base,ui.to||base));
  const importSheet=$('#btn-google-import');
  if(!admin){importSheet.hidden=true;importSheet.disabled=true;}
  importSheet.onclick=()=>{
    if(!admin||working||preparation||!validateDates())return;
    if(supabaseMode()&&hasPendingSupabase())return toast('저장을 마친 후 시트를 갱신하세요.','warn');
    const from=$('#f-from').value,to=$('#f-to').value;
    if(ui.selected.size||vinBatch){
      if(!confirm('갱신 후 새로 조회하면 현재 선택이 해제됩니다. 계속할까요?'))return;
    }
    openSheetImport({refreshOnReview:true,from:from||base,to:to||base,onImported:job=>{
      if(!boardRoot.isConnected||working||preparation||supabaseMode()&&hasPendingSupabase())return;
      if(job?.day&&(job.day<from||job.day>to)){
        toast(job.day+' 대조 완료 · 해당 날짜를 선택해 배차를 확인하세요.','success');
        defaultWindow().catch(()=>{});return;
      }
      $('#board-read').click();
    }});
  };
  $('#btn-template').onclick = () => exportXlsx({ '배차판 템플릿': buildTemplateRows() }, 'M&M_배차판_템플릿.xlsx');
  if(canEdit)$('#btn-historical-upload').onclick=async()=>!readOnly&&await wholeWorkspace()&&openHistoricalUpload({onSaved:date=>{location.hash='#/board?date='+date;renderBoard(view,{...ctx,params:new URLSearchParams({date})});}});
  if(canEdit){
    $('#btn-upload').onclick = openUpload;
    const files=$('#board-files'),tools=$('#board-file-tools');
    files.onclick=()=>{tools.hidden=!tools.hidden;files.setAttribute('aria-expanded',String(!tools.hidden));};
    tools.onkeydown=e=>{if(e.key==='Escape'){files.click();files.focus();}};
  }

  async function openUpload() {
    if(readOnly||!await wholeWorkspace())return;
    const session = { parsed: null, fileName: '', buffer: null, overrides: {} };
    const { el, close } = openModal({
      title: '배차표 엑셀 등록',
      sub: 'XLSX · XLS · CSV · ODS / 여러 시트를 한 번에 인식합니다.',
      size: 'xwide',
      body: `<div id="upl-body">
        <div class="steps">
          <div class="step on" data-step="1"><span class="n">1</span>파일 선택</div><span class="step-sep"></span>
          <div class="step" data-step="2"><span class="n">2</span>열 매핑 확인</div><span class="step-sep"></span>
          <div class="step" data-step="3"><span class="n">3</span>가져오기</div>
        </div>
        <div class="dropzone" id="dz">
          <div class="dz-icon">${icon('upload')}</div>
          <h4>배차판 파일을 끌어다 놓으세요</h4>
          <p>또는 클릭해서 선택 · 최대 40MB · 원본 파일은 수정하지 않습니다</p>
          <input type="file" id="file" accept=".xlsx,.xls,.xlsm,.csv,.ods" class="hidden">
        </div>
        <div id="upl-result" data-ui-layout="layout-margin-top-16px-92c18f"></div>
      </div>`,
      foot: `<button class="btn btn-ghost" data-close>닫기</button><button class="btn btn-primary" id="btn-commit" disabled>${icon('check')} 가져오기</button>`,
      onMount(_el, _close) {
        const dz = _el.querySelector('#dz');
        const input = _el.querySelector('#file');
        const commitBtn = _el.querySelector('#btn-commit');
        dz.onclick = () => input.click();
        dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); };
        dz.ondragleave = () => dz.classList.remove('over');
        dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove('over'); const f = e.dataTransfer.files?.[0]; if (f) handleFile(f); };
        input.onchange = () => { if (input.files?.[0]) handleFile(input.files[0]); };

        async function handleFile(file) {
          if (file.size > 40 * 1024 * 1024) return toast('40MB 이하 파일만 업로드할 수 있습니다.', 'warn');
          session.fileName = file.name;
          const res = _el.querySelector('#upl-result');
          res.innerHTML = `<div class="file-card"><div class="fi">${icon('file')}</div><div class="meta"><strong>${esc(file.name)}</strong><small>읽는 중… 대용량 파일은 1~2분 걸릴 수 있습니다.</small></div></div>`;
          try {
            await loadWorkbookLibrary();
            session.buffer = await readFile(file);
            session.parsed = parseWorkbook(session.buffer, file.name);
            renderPreview(_el, session, commitBtn);
          } catch (err) {
            res.innerHTML = `<div class="insight warn">${icon('warning')}<div>${esc(err.message)}</div></div>`;
          }
        }

        commitBtn.onclick = async () => {
          if (!session.parsed) return;
          const overrides = collectOverrides(_el);
          const parsed = Object.keys(overrides).length ? parseWorkbook(session.buffer, session.fileName, { mappingOverrides: overrides }) : session.parsed;
          const rows = parsed.sheets.flatMap((sh) => sh.rows).filter((r) => r.date);
          const skipped = parsed.sheets.flatMap((sh) => sh.rows).length - rows.length;
          if (!rows.length) return toast('가져올 수 있는 행이 없습니다. 열 매핑을 확인하세요.', 'warn');
          commitBtn.disabled = true;
          commitBtn.innerHTML = '<span class="small">저장 중… 0%</span>';
          const normalized = rows.map((r) => ({ ...r, dedupeKey: [r.date, r.vin, r.departTime, r.destination, r.driver].join('|') }));
          try {
            const result = await commitDispatch(normalized, {
              fileName: session.fileName,
              sheets: parsed.sheets.map((s) => s.name),
              dates: parsed.totals.dates,
              warnings: parsed.warnings,
            }, (p) => { commitBtn.innerHTML = `<span class="small">저장 중… ${Math.round(p * 100)}%</span>`; });
            const autoDrivers = session.el?.querySelector('#import-drivers')?.checked;
            let newDrivers = { created: 0, linked: 0 };
            if (autoDrivers) newDrivers = await registerDriversFromRows(normalized);
            const latest = parsed.totals.dateTo;
            if (latest) await setWorkdate(latest);
            close();
            toast(`${nf(result.inserted)}건 신규 · ${nf(result.updated)}건 갱신 · ${nf(result.held || 0)}건 중복·필수값·마감 확인 보류${skipped ? ` · ${skipped}건 제외` : ''}${newDrivers.created || newDrivers.linked ? ` · 기사 ${newDrivers.created}명 등록${newDrivers.linked ? ` · ${newDrivers.linked}명 별칭 연결` : ''}` : ''}`, 'success', 6000);
            renderBoard(view, ctx);
          } catch (err) {
            commitBtn.disabled = false;
            commitBtn.innerHTML = '가져오기';
            toast(`저장 실패: ${err.message}`, 'error');
          }
        };
      },
    });
  }

  function renderPreview(el, session, commitBtn) {
    session.el = el;
    const p = session.parsed;
    const box = el.querySelector('#upl-result');
    const step = (n) => el.querySelectorAll('.step').forEach((s) => {
      const i = Number(s.dataset.step);
      s.classList.toggle('on', i === n);
      s.classList.toggle('done', i < n);
    });
    step(2);
    const allRows = p.sheets.flatMap((s) => s.rows);
    const preview = allRows.slice(0, 8);
    box.innerHTML = `
      <div class="file-card layout-margin-bottom-12px-b56987">
        <div class="fi">${icon('file')}</div>
        <div class="meta"><strong>${esc(p.fileName)}</strong><small>시트 ${p.sheets.length}개 · ${nf(p.totals.rows)}행 · ${p.totals.dateFrom || '?'} ~ ${p.totals.dateTo || '?'}</small></div>
        <span class="badge green">인식 완료</span>
      </div>
      ${p.warnings.length ? `<div class="insight warn layout-margin-bottom-12px-b56987">${icon('warning')}<div>${p.warnings.slice(0, 4).map(esc).join('<br>')}</div></div>` : ''}
      <div class="row layout-gap-6px-81d317">
        <span class="badge blue">${nf(p.totals.rows)}행</span>
        <span class="badge gray">${p.sheets.length}시트</span>
        ${p.totals.duplicates ? `<span class="badge amber">중복 의심 ${nf(p.totals.duplicates)}</span>` : ''}
        ${p.totals.missingDriver ? `<span class="badge amber">운전자 없음 ${nf(p.totals.missingDriver)}</span>` : ''}
        ${p.totals.missingDate ? `<span class="badge red">일자 없음 ${nf(p.totals.missingDate)}</span>` : ''}
      </div>
      <label class="check layout-margin-bottom-10px-b922c8"><input type="checkbox" id="import-drivers" checked> 배차판에만 있는 운전자 <b>${nf(unknownDriversFromRows(allRows).length)}명</b>을 기사로 자동 등록</label>
      <div class="card layout-overflow-hidden-e563cf">
        <div class="card-tight row-between layout-border-bottom-1px-solid-var--51fd18">
          <strong data-ui-layout="layout-font-size-12px-a49cca">시트별 열 매핑</strong>
          <span class="tiny muted">자동 인식이 틀리면 직접 바꿀 수 있습니다</span>
        </div>
        <div data-ui-layout="layout-max-height-250px-caf900">
          <table class="map-table">
            <thead><tr><th data-ui-layout="layout-width-110px-5a5f7a">시트</th><th>거래처</th><th>배차일자</th><th>도착지</th><th>차대번호</th><th>기사</th><th>댓수/회전</th></tr></thead>
            <tbody>
              ${p.sheets.map((sh) => `<tr data-sheet="${esc(sh.name)}">
                <td><strong>${esc(sh.name)}</strong><div class="tiny muted">${nf(sh.rowCount)}행</div></td>
                ${['customer', 'date', 'destination', 'vin', 'driver'].map((key) => `<td>${mapSelect(sh, key)}</td>`).join('')}
                <td>${mapSelect(sh, 'count')}${mapSelect(sh, 'turn')}</td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>
        <div class="card-tight layout-border-top-1px-solid-var---l-38f7dd">
          <details>
            <summary data-ui-layout="layout-cursor-pointer-43ecdc">나머지 열 매핑 보기 (출발지·차종·연락처·청구 등)</summary>
            <div data-ui-layout="layout-margin-top-10px-6fc658">
              ${p.sheets.map((sh) => `<div><div class="tiny muted layout-margin-bottom-3px-e17b53">${esc(sh.name)}</div>${FIELD_DEFS.filter((f) => !['customer', 'date', 'destination', 'vin', 'driver', 'count', 'turn'].includes(f.key)).map((f) => `<div data-ui-layout="layout-margin-bottom-4px-0d248a"><span class="tiny muted">${f.label}</span>${mapSelect(sh, f.key)}</div>`).join('')}</div>`).join('')}
            </div>
          </details>
        </div>
      </div>
      <div class="section-head"><h3>미리보기</h3><span class="hint">앞 8행</span></div>
      <div class="scroll-x layout-border-1px-solid-var---line--26e6a0">
        <table class="preview-table">
          <thead><tr><th>일자</th><th>거래처</th><th>출발지</th><th>도착지</th><th>차종</th><th>차대번호</th><th>기사</th><th>대수</th><th>상태</th></tr></thead>
          <tbody>
            ${preview.map((r) => `<tr><td>${esc(r.date)}</td><td>${esc(orderCustomer(r.customer))}</td><td>${esc(r.origin)}</td><td>${esc(r.destination)}</td><td>${esc(r.model).slice(0, 24)}</td><td>${esc(r.vin)}</td><td>${esc(r.driver) || '<span class="muted">미배차</span>'}</td><td>${unitsOf(r)||esc(countIssue(r))}</td><td>${statusMeta[r.status]?.label || '정상'}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>`;
    commitBtn.disabled = false;
    step(3);
  }

  function mapSelect(sh, key) {
    const idx = sh.mapping[key];
    return `<select data-map="${esc(sh.name)}:${key}">
      <option value="">—</option>
      ${sh.headers.map((h, i) => `<option value="${i}" ${i === idx ? 'selected' : ''}>${esc(h || `열 ${i + 1}`)}</option>`).join('')}
    </select>`;
  }

  function collectOverrides(el) {
    const out = {};
    el.querySelectorAll('[data-map]').forEach((sel) => {
      const [sheet, key] = sel.dataset.map.split(':');
      if (!out[sheet]) out[sheet] = {};
      if (sel.value !== '') out[sheet][key] = Number(sel.value);
      else out[sheet][key] = undefined;
    });
    return out;
  }

  /* ---------------- import history ---------------- */
  const renderImports = () => {
    const body = $('#import-body');
    if (!body) return;
    if (!state.imports.length) {
      body.innerHTML = `<tr><td colspan="6" class="muted small layout-padding-18px-d26477">아직 업로드한 이력이 없습니다.</td></tr>`;
      return;
    }
    body.innerHTML = state.imports.slice(0, 8).map((imp) => {
      const dates = (imp.dates || []).slice().sort();
      const range = dates.length ? `${dates[0]} ~ ${dates[dates.length - 1]}` : '-';
      return `<tr>
        <td><div class="t-title">${esc(imp.fileName)}</div><div class="tiny muted">시트 ${imp.sheets?.length || 0}개</div></td>
        <td class="small muted">${timeAgo(imp.importedAt)}</td>
        <td class="num">${nf(imp.inserted)}</td>
        <td class="num">${nf(imp.updated)}</td>
        <td class="small">${esc(range)}${imp.sheets?.length > 2 ? ` · ${esc(imp.sheets.slice(0, 2).join(', '))} 외` : ''}</td>
        <td class="right nowrap"><button class="btn btn-xs btn-ghost" data-import-range="${esc(imp.id)}">기간 보기</button> <button class="btn btn-xs btn-danger" data-del-import="${esc(imp.id)}">${icon('trash')} 삭제</button></td>
      </tr>`;
    }).join('');
    body.querySelectorAll('[data-import-range]').forEach((b) => {
      b.onclick = () => {
        const imp = state.imports.find((x) => x.id === b.dataset.importRange);
        if (!imp?.dates?.length) return;
        const dates = imp.dates.slice().sort();
        setRange(dates[0], dates[dates.length - 1], '');
      };
    });
    body.querySelectorAll('[data-del-import]').forEach((b) => {
      b.onclick = async () => {
        const imp = state.imports.find((x) => x.id === b.dataset.delImport);
        if (!imp) return;
        if (!(await confirmBox(`'${imp.fileName}'으로 가져온 배차 ${nf(imp.inserted + imp.updated)}건을 모두 삭제할까요?`, { title: '가져오기 삭제', ok: '삭제', danger: true }))) return;
        if(readOnly||!await wholeWorkspace())return;
        const n = await deleteImport(imp.id);
        toast(`${nf(n)}건을 삭제했습니다.`, 'success');
        refreshOverlay();
        resetView();
        renderImports();
      };
    });
  };

  view.querySelector('#board-trip-details').ontoggle=()=>{if(view.querySelector('#board-trip-details').open&&visibleTripPerformance)renderTripSummary(visibleTripPerformance);};
  /* ---------------- init ---------------- */
  refreshOverlay();
  const regionSet = new Set();
  if(ui.region)regionSet.add(ui.region);
  for (const r of period.rows) regionSet.add(destinationRegion(r));
  $('#f-region').innerHTML = `<option value="">전체 권역</option>${[...regionSet].filter(Boolean).sort().map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join('')}`;
  $('#f-region').value=ui.region;
  resetView();
  if(returning){
    if(returning.page&&allRows.length)showPage(returning.page);
    const scroll=$('#board-scroll');
    scroll.scrollTop=returning.top;scroll.scrollLeft=returning.left;
  }
  const key=crypto.randomUUID();
  history.replaceState({...history.state,boardKey:key},'',location.href);
  view.rememberBoard=()=>{
    if(ownerKey()!==identity||vinBatch||!boardRoot.isConnected)return;
    const scroll=$('#board-scroll');
    const filters={q:searchBox.value};
    for(const k of ['brand','origin','client','region','assign','change','closing','evidence','sort','dir','status'])filters[k]=ui[k];
    keepBoardReturn({key,identity,at:Date.now(),filters,from:ui.from,to:ui.to,page:ui.page,
      top:scroll.scrollTop,left:scroll.scrollLeft,day:hasPendingSupabase()||changes.size?null:verifiedDay});
  };
  renderImports();
  if(scoped&&state.dispatch.some(r=>[r.origin,r.destination].some(site=>['광명보관소','광명딜리버리센터'].includes(String(site||'').replace(/\s/g,''))))){
    const anchor=view.querySelector('#board-read');
    async function checkLoads(){
      if(!anchor?.isConnected)return;
      try{
        if(!document.hidden){
          const snapshot=await workspaceRpc('mm_gm_board',{p_from:ui.from,p_to:ui.to});
          if(!anchor.isConnected)return;
          const changed=state.dispatch.some(r=>r.date>=ui.from&&r.date<=ui.to&&(r.gmLoad?.request||null)!==(snapshot[r.id]?.request||null));
          if(changed&&!hasPendingSupabase()&&!view.querySelector('input:focus,select:focus,textarea:focus')&&!ui.selected.size&&!vinBatch&&!document.querySelector('[aria-modal="true"],dialog[open]')){
            await renderBoard(view,{...ctx,refreshRange:true});return;
          }
          gmBoard=snapshot;shipping?.paint();for(const el of view.querySelectorAll('[data-gm-plan]')){const g=gmBoard[el.dataset.gmPlan];el.textContent=gmPhase(g);el.className=g?.run?'badge '+(g.phase==='loaded'?'amber':'green'):'';}
          if(ui.split)renderSide(state.dispatch.find(r=>r.id===ui.selectedId));
        }
      }catch{/* Manual date lookup remains available. */}
      if(anchor.isConnected)setTimeout(checkLoads,30000);
    }
    checkLoads();
  }
  if(readOnly){
    view.querySelectorAll('#btn-duplicates,#btn-unassign-all,#btn-google-import,#btn-upload,#btn-clean,#bulk-assign,[data-del-import]').forEach(el=>{el.disabled=true;el.hidden=true;});
    const notice=document.createElement('p');notice.className='insight';notice.textContent=canEditBoard(workspaceProfile()?.role)?'신규 등록 및 수정은 배차 등록·수정에서 이용하세요.':'배차판 조회 전용 · 조회, 검색 및 엑셀 내려받기가 가능합니다.';view.prepend(notice);
  }
}
