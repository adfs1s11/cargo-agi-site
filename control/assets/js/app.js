import {installListOrder} from './ui/column-order.js';
installListOrder();
import {installSearchInputs} from './core/multi-search.js';
installSearchInputs();
import {renderWorkMenu} from './ui/work-menu.js';
import {dispatchWorkflow,mountDispatchNav} from './ui/dispatch-workflow.js';




import {loadWorkbookLibrary} from './core/utils.js';
import {loadedWorkspaceStores} from './core/supabase-cloud.js';
import {installDirectoryLinks} from './core/driver-directory.js';
import {routeStores} from './core/workspace-lazy.js';
import {showQueryProgress,measureMenu,loadingCard} from './core/query-progress.js';
import {readFailureReason} from './core/workspace-read-recovery.js';
import {refreshFleetClasses} from './core/fleet.js';



import {loadForwardingAccess} from './core/forwarding-store.js';
import {selectWorkspaceCache} from './core/db.js';


import {loadRegionMappings} from './core/destination-regions-store.js';
import {workspaceStoresReady,ensureWorkspaceStores,enableFastWorkspaceStart} from './core/supabase-cloud.js';




import {bootSharedWorkspace,startSharedWorkspace} from './core/cloud.js';
import { $, esc, icon, todayStr, toast } from './core/utils.js';
import { state, initData } from './core/data.js';
import { initShell, parseHash, renderRoute, setRouteHandler, setPageMeta, menuEntry, renderSidebar, updateWorkdateLabel, setTopbarActions, applyWorkdate } from './ui/shell.js';

import renderBoard,{mountBoardTabs} from './ui/board-views.js';














import renderLogin from './ui/login.js';
import {workspaceRpc,supabaseMode,workspaceProfile,workspaceSession,canRemember,rememberThisBrowser,deviceLoginEnabled,enablePersonalBrowser,personalBrowserEnabled} from './core/supabase-session.js';
import {canOpenPage,firstPage,cacheScope,delegatedView} from './core/workspace-access.js';
import { initAccount, isAuthenticated, logout } from './core/auth.js';
import { renderMobileHub, renderDriverMobile, renderAgentMobile, renderCustomerMobile } from './ui/mobile.js';

const loadPage=load=>async(view,options)=>{const page=await load();if(view.isConnected)return page.default(view,options);};
const renderTraining=loadPage(()=>import('./ui/pages/safety-training.js'));
const renderMonthlyHistory=loadPage(()=>import('./ui/pages/monthly-history.js'));
const renderLoadEfficiency=loadPage(()=>import('./ui/pages/load-efficiency.js'));
const renderFleet=loadPage(()=>import('./ui/pages/shared-fleet.js'));
const renderDispatchReference=loadPage(()=>import('./ui/pages/dispatch-reference.js'));
const renderKgm=loadPage(()=>import('./ui/pages/kgm.js'));
const renderForwarding=loadPage(()=>import('./ui/pages/forwarding.js'));
const renderNoticeAdmin=loadPage(()=>import('./ui/pages/driver-notices.js'));
const renderDestinationRegions=loadPage(()=>import('./ui/pages/destination-regions.js'));
const renderDriverAppAdmin=loadPage(()=>import('./ui/pages/driver-app-admin.js'));
const renderTrucks=loadPage(()=>import('./ui/pages/commercial-trucks.js'));
const renderDriverSafety=loadPage(()=>import('./ui/pages/driver-safety.js'));
const renderCustomerShare=loadPage(()=>import('./ui/pages/customer-share.js'));
function progressLabel(p){
 const names={dispatch:'배차 원장',transportHistory:'과거 운송이력',equipment:'운송차량',drivers:'기사 명부',settings:'설정',assignments:'배차 편성',imports:'업로드 이력',products:'상품차량',incidents:'사고·클레임',meta:'참고자료',rates:'운송 단가',safety:'안전 점검',settlements:'정산',closings:'마감',historyImports:'과거 등록 이력',settlementImports:'정산 등록 이력',photos:'사진'};
 return (names[p.store]||'자료 준비')+' · '+p.loaded.toLocaleString()+' / '+p.total.toLocaleString()+'건'+(p.retry?' · 자동 재시도 '+p.retry+'/2':p.secondsLeft>0?' · 약 '+p.secondsLeft+'초 남음':'');
}
const renderDashboard=loadPage(()=>import('./ui/pages/dashboard.js'));
const renderPortTransport=loadPage(()=>import('./ui/pages/port-transport.js'));
const renderAssign=loadPage(()=>import('./ui/pages/assign.js'));
const renderFormation=loadPage(()=>import('./ui/pages/formation.js'));
const renderDrivers=loadPage(()=>import('./ui/pages/drivers.js'));
const renderEquipment=loadPage(()=>import('./ui/pages/equipment.js'));
const renderSafety=loadPage(()=>import('./ui/pages/safety.js'));
const renderVehicleSafety=loadPage(()=>import('./ui/pages/vehicle-safety.js'));
const renderProducts=loadPage(()=>import('./ui/pages/products.js'));
const renderIncidents=loadPage(()=>import('./ui/pages/incidents.js'));
const renderEvaluation=loadPage(()=>import('./ui/pages/evaluation.js'));
const renderSettings=loadPage(()=>import('./ui/pages/settings.js'));
const renderAdmin=loadPage(()=>import('./ui/pages/admin.js'));
const renderSettlement=loadPage(()=>import('./ui/pages/settlement.js'));
const renderSchedule=loadPage(()=>import('./ui/pages/schedule.js'));
const renderEngine=loadPage(()=>import('./ui/pages/engine.js'));

const PAGES = {
 ...Object.fromEntries([['port-import','입항차 보세운송'],['port-export','KGM 수출운송'],['port-closing','보세·수출운송 마감']].map(([id,title])=>[id,{render:(view,options)=>renderPortTransport(view,{...options,section:id}),title,sub:'별도 운송 일정 · 매출·매입 마감 · 주간 실적'}])),
 executive:{render:loadPage(()=>import('./executive-dashboard.js')),title:'경영진 대시보드',sub:'운송·손익·장비 및 사업계획'},
 'work-menu':{render:renderWorkMenu,title:'전체 메뉴 찾기',sub:'업무명이나 예전 메뉴 이름으로 검색해 바로 이동하세요.'},
 'load-efficiency':{render:renderLoadEfficiency,title:'적재 대수별 운영 효율',sub:'장비 정원·상품차종별 배차 실적과 2대 장비 전환 검토'},
 'safety-training':{render:renderTraining,title:'안전교육·자료',sub:'일정·교육내용·참석 확인·자료·사진·계획서 연결'},
 'monthly-history':{render:renderMonthlyHistory,title:'월별 운송이력',sub:'과거 배차판 대조 · 누락분 등록 · 기사별 검토'},
 fleet:{render:renderFleet,title:'통합 가용 차량 선택',sub:'공통 차량·기사 · 부서별 일정과 연결 상태'},
 'mail-flags':{render:loadPage(()=>import('./ui/pages/mail-flags.js')),title:'메일 특이사항',sub:'배차와 정산에 필요한 공지를 검토하고 공유합니다.'},
 'dispatch-reference':{render:renderDispatchReference,title:'배차 참고자료',sub:'수도권 순번·지방 상하행 조건·협력업체 연락처'},
 ...Object.fromEntries([['kgm','KGM 전용 배차판'],['kgm-notify','KGM 고객 안내'],['kgm-import','KGM 엑셀 업로드'],['kgm-resources','KGM 가용 기사·차량']].map(([id,title])=>[id,{render:(view,options)=>renderKgm(view,{...options,section:id}),title,sub:'KGM 전용 배차 · 가용 기사·차량'}])),
 ...Object.fromEntries([['forwarding','포워딩 업무현황'],['forwarding-orders','포워딩 오더'],['forwarding-containers','컨테이너 운송 주선'],['forwarding-settlement','포워딩 매출·매입 정산'],['forwarding-advances','대납금 관리']].map(([id,title])=>[id,{render:(view,options)=>renderForwarding(view,{...options,section:id}),title,sub:'오더 · 운송 주선 · 매출/매입 · 대납금'}])),
  'sale-parties': {render:loadPage(()=>import('./ui/pages/party-directory.js')),title:'매출 거래처',sub:'배차판 거래처명과 청구할 사업자를 연결합니다.'},
  'purchase-parties': {render:loadPage(()=>import('./ui/pages/party-directory.js')),title:'매입 거래처',sub:'소속 기사와 운송료를 지급할 사업자를 연결합니다.'},
  'actual-review':{render:loadPage(()=>import('./ui/actual-review.js')),title:'실운송 검증',sub:'운송일별 대조와 주간 마감'},
  'sale-closing': {render:view=>renderSettlement(view,{closingSide:'sale'}),title:'매출 마감',sub:'거래처별 운송 오더 선택 마감'},
  'purchase-closing': {render:view=>renderSettlement(view,{closingSide:'purchase'}),title:'매입 마감',sub:'기사·소속회사별 운송 오더 선택 마감'},
  'sale-rates': {render:view=>renderSettlement(view,{rateSide:'sale'}),title:'매출 단가표',sub:'거래처·브랜드·구간별 매출 공급가'},
  'purchase-rates': {render:view=>renderSettlement(view,{rateSide:'purchase'}),title:'매입 단가표',sub:'기사·브랜드·구간별 매입 공급가'},
  'truck-accounts':{render:loadPage(()=>import('./ui/pages/truck-accounts.js')),title:'상용트럭 담당자 계정 관리',sub:'조회 차량과 담당자 계정을 관리합니다.'},
  'commercial-volvo':{render:view=>renderTrucks(view,{params:new URLSearchParams('brand=Volvo')}),title:'볼보 트럭 운송',sub:'전 항차 통합 조회 · 입항부터 도착까지'},
  'commercial-trucks':{render:view=>renderTrucks(view,{params:new URLSearchParams('brand=Mercedes-Benz')}),title:'벤츠 트럭 운송',sub:'전 항차 통합 조회 · 입항부터 도착까지'},
  'ops-dashboard':{render:loadPage(()=>import('./ui/pages/ops-dashboard.js')),title:'자동화 운영 현황',sub:'미해결 경고와 배차 대조, 복구 및 문자 발송 이력을 확인합니다.'},
  'notice-monitor':{render:loadPage(()=>import('./ui/pages/notice-monitor.js')),title:'배정 문자 대시보드',sub:'배송 전날 브랜드별 배차 마감과 배정 안내를 확인합니다.'},
  'customer-share':{render:renderCustomerShare,title:'거래처 배차 안내',sub:'고객사별 조회 링크·기간·해제 관리'},
  'lotte-board':{render:loadPage(()=>import('./ui/pages/lotte-board.js')),title:'롯데렌터카 상행 배차',sub:'출발일·도착일 기준 운송 일정과 미정 물량을 확인합니다.'},
  'partner-orders':{render:loadPage(()=>import('./ui/pages/partner-orders.js')),title:'협력사 오더 관리',sub:'전달한 오더와 협력사 회신을 확인합니다.'},
  'staff-accounts':{render:loadPage(()=>import('./ui/pages/staff-accounts.js')),title:'직원 계정 관리',sub:'직원 계정과 권한을 관리합니다.'},
  'partner-accounts':{render:loadPage(()=>import('./ui/pages/partner-accounts.js')),title:'협력사 계정 관리',sub:'담당자 이메일 계정과 운송 협력사를 연결하거나 해제합니다.'},
  formation:{render:renderFormation,title:'배차 편성',sub:'적재 한도 검토·동일 회전 1배차로 편성'},
  'dispatch-advice': {render:loadPage(()=>import('./ui/pages/dispatch-advice.js')),title:'거점·브랜드 관리',sub:'배차별 주의사항과 기사 정기 공지'},
  'driver-notices': {render:renderNoticeAdmin,title:'공지 관리',sub:'사고 전파·브랜드별 출고 주의사항·기사 확인 현황'},
  'agent-app-admin': {render:loadPage(()=>import('./ui/pages/agent-app-admin.js')),title:'주재원용 앱 관리',sub:'테슬라 검수 엑셀 등록 및 검수 진행 현황'},
  'driver-app-admin': {render:renderDriverAppAdmin,title:'기사 앱 관리',sub:'기사 인증·공지·점검·차량 위치'},
  'driver-safety': {render:renderDriverSafety,title:'기사 모바일 장비점검',sub:'고객사 양식·기사 접속·접수·리포트'},
  'vehicle-safety': { render:renderVehicleSafety,title:'차량 안전관리',sub:'차량별 점검표·작업계획서·조치 이력' },
  schedule: { render: renderSchedule, title: '기사 스케줄', sub: '운행 요일·출근·휴무와 가용 기사 확인' },
  'division-results': {render:loadPage(()=>import('./ui/pages/division-results.js')),title:'부서별 실적·계획',sub:'2026년 전표 대조와 2027년 사업계획'},
  profit: {render:loadPage(()=>import('./ui/pages/profit.js')),title:'월별 손익·사업계획',sub:'실적 · 분기 및 연간 계획 · 회의자료'},
  settlement: { render: renderSettlement, title: '정산·마감', sub: '매출·매입 단가 적용과 월별 마감' },
  engine: { render: renderEngine, title: '배차엔진', sub: '장기 운송 이력과 신규 기사·장비 유사도' },
  admin: { render: renderAdmin, title: '관리자 페이지', sub: '관리자 계정·샘플 자료 설정' },
  'destination-regions': {render:renderDestinationRegions,title:'도착지·권역 전환표',sub:'배차 도착지 자동 분류 · 공용 전환표'},
  dashboard: { render: renderDashboard, title: '대시보드', sub: '오늘의 운송 현황을 한눈에 확인합니다.' },
  board: { render: renderBoard, title: '배차판', sub: '일 800~1,600대 규모의 배차를 빠르게 확인·배정합니다.' },
  'delivery-schedule':{render:loadPage(()=>import('./ui/pages/delivery-schedule.js')),title:'배송 예정 정보',sub:'수입차 예정 물량과 배차판 등록 여부를 확인합니다.'},
  assign: { render: renderAssign, title: '가배차', sub: '이력·등급·권역을 반영한 추천 배차.' },
  drivers: { render: renderDrivers, title: '기사 관리', sub: '기사 정보·선호 권역·평가등급.' },
  equipment: { render: renderEquipment, title: '운송차량', sub: '카캐리어·탁송 장비와 보험·검사.' },
  safety: { render: renderSafety, title: '안전점검', sub: '등록 운송차량의 점검 현황·점검 이력·안전작업계획서.' },
  products: { render: renderProducts, title: '상품차량', sub: '브랜드·모델 시세와 월간 최신화.' },
  incidents: { render: renderIncidents, title: '사고·클레임', sub: '현장 이슈 기록과 평가 반영.' },
  evaluation: { render: renderEvaluation, title: '기사 평가', sub: '5개 부문 100점 · 확정 사고 감점 · S~F 등급.' },
  settings: { render: renderSettings, title: '설정·연동', sub: '브랜드·기준·Google Sheets·저장공간.' },
  mobile: { render: renderMobileHub, title: '현장 모바일', sub: '기사·주재원·고객 화면.' },
};

const MOBILE = {
  'm/safety': {render:(view,params)=>renderVehicleSafety(view,{params}),title:'모바일 안전점검',sub:'차량 셀프 체크·사진·조치 기록'},
  'm/driver': { render: renderDriverMobile, title: '기사용', sub: '오늘의 배차와 완료 보고' },
  'm/agent': { render: renderAgentMobile, title: '주재원용', sub: '현장 도착·출고 확인' },
  'm/customer': { render: (view)=>{view.innerHTML='<div class="card card-pad"><h2>고객 전용 조회</h2><p>운영자에게 받은 거래처 전용 링크를 이용하세요.</p><a class="btn btn-primary" href="customer/">고객 전용 조회 열기</a></div>';}, title: '고객용', sub: '배송 상태 조회' },
};

let mailAttentionTimer,mailAttentionState;
function mountMailAttention(event){
 clearTimeout(mailAttentionTimer);
 const link=document.getElementById('mail-attention');
 const user=workspaceSession()?.user?.id,nonce=workspaceSession()?.nonce;
 if(!link||workspaceProfile()?.role!=='admin'||!user||!nonce){
  mailAttentionState=null;
  return;
 }
 if(mailAttentionState?.user!==user||mailAttentionState?.nonce!==nonce){
  mailAttentionState={user,nonce,ok:0,text:'',fails:0,hot:false};
 }
 const a=mailAttentionState;
 const valid=()=>a===mailAttentionState&&workspaceProfile()?.role==='admin'&&workspaceSession()?.user?.id===user&&workspaceSession()?.nonce===nonce;
 const current=()=>valid()?document.getElementById('mail-attention'):null;
 function paint(){
  const el=current();if(!el)return;
  const recent=a.ok&&Date.now()-a.ok<120000;
  const old=a.error&&recent?' · '+new Date(a.ok).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hour12:false})+' 기준':'';
  el.textContent=(recent?a.text:'배차 메일')+old+(a.step?' · 확인 중 '+a.step+'/3':a.error?' · '+a.error:recent?'':' · 확인 중');
  el.classList.toggle('mf-hot',!!(recent&&a.hot));
  el.title=a.step?['','연결 상태 확인','미확인·보류 건수 조회','응답 검증 및 표시'][a.step]:a.error?'최근 조회 상태 · '+a.error:'연결된 차량을 먼저 표시합니다. 알림 확인과 보류 해제는 별개입니다.';
  el.onclick=()=>{if(location.hash==='#/mail-flags?tab=alerts')document.querySelector('.mf-shell [data-op=refresh]')?.click()};
 }
 function plan(delay){
  clearTimeout(mailAttentionTimer);
  if(!current()||document.hidden)return;
  a.next=Date.now()+delay;mailAttentionTimer=setTimeout(poll,delay);
 }
 async function poll(){
  if(!current()||document.hidden||a.running)return;
  if(navigator.onLine===false){a.error='오프라인';paint();plan(30000);return}
  a.running=true;
   a.step=1;paint();
  let delay=30000;
  try{
   a.step=2;paint();
   const v=await workspaceRpc('mm_mail_flags',{p_input:{op:'attention'}},{timeoutMs:7000});
   if(!current()||a.again)return;
   a.step=3;paint();
   if(!['alerts','holds','schedule','blocked'].every(k=>Number.isInteger(v?.[k])&&v[k]>=0))throw Object.assign(Error(),{code:'format'});
   a.text=['배차 메일',v.blocked?'보류 '+v.blocked+'대':'',v.schedule?'일정 변경 '+v.schedule+'대':'',v.alerts?'미확인 '+v.alerts+'건':v.holds?'보류 요청 '+v.holds+'건':''].filter(Boolean).join(' · ');
   a.hot=!!(v.alerts||v.holds||v.blocked);a.ok=Date.now();a.error='';a.fails=0;
  }catch(e){
   if(!current()||a.again)return;
   const auth=e.status===401||e.status===403||e.code==='42501'||/로그인.*(만료|변경|종료|해제)|다시 로그인/.test(e.message);
   if(auth){
    a.ok=0;a.text='';a.hot=false;a.error=e.status===403||e.code==='42501'?'권한 확인':'재로그인 필요';
    a.stop=true;
   }else{
    const retryable=e.retryable||!e.status||e.status===408||e.status===429||e.status>=500;
    a.fails++;delay=retryable&&e.status!==429?([2000,6000][a.fails-1]||30000):30000;
    const reason=navigator.onLine===false?'오프라인':e.code==='read_timeout'||e.code==='57014'?'응답 지연':e.status>=500||e.status===429?'서버 혼잡':!e.status&&!e.code?'연결 불안정':'조회 오류';
    a.error=reason+' · '+(delay/1000)+'초 후 재시도';
    console.warn('배차 메일 집계 조회',{status:e.status||0,reason,attempt:a.fails});
   }
  }finally{
   a.running=false;a.step=0;
   if(current()){
    paint();
    if(!a.stop){plan(a.again?0:delay)}
    a.again=false;
   }
  }
 }
 const force=event?.type==='mail-attention-refresh'||event?.type==='online';
 if(force&&event.type==='mail-attention-refresh'){a.ok=0;a.error=''}
 paint();
 if(document.hidden||a.stop)return;
 if(a.running){if(force)a.again=true;return}
 if(!force&&a.next>Date.now())plan(a.next-Date.now());else poll();
}
window.addEventListener('mail-attention-refresh',mountMailAttention);
window.addEventListener('online',mountMailAttention);
document.addEventListener('visibilitychange',mountMailAttention);

function topbarFor(id) {
  const g = state.settings.google;
  const sync = g?.url
    ? `<button class="chip sheet-sync-chip" data-sync title="Google Sheets 동기화">${icon('cloud')} ${g.lastSync ? '동기화됨' : '연동 대기'}</button>`
    : '';
  setTopbarActions(`
    ${state.settings.demo ? '<span class="badge amber" title="샘플 데이터가 포함되어 있습니다">샘플</span>' : ''}
    ${sync}
    ${supabaseMode()&&workspaceProfile()?.role==='admin'&&['mail-flags','dispatch-reference','board'].every(p=>canOpenPage('admin',p))?'<a href="#/mail-flags?tab=alerts" class="btn btn-sm btn-outline" data-link id="mail-attention" aria-live="polite">배차 메일</a>':''}
    <span class="badge blue" title="모든 입력·표시 금액은 공급가이며 부가세는 별도입니다">금액: 부가세 별도</span>
    <button class="btn btn-sm btn-ghost" id="available-popup">가용 기사</button>
    <a class="btn btn-sm btn-ghost" href="#/admin" data-link>관리자</a>
    ${supabaseMode()&&canRemember()?'<button class="btn btn-sm btn-ghost" id="remember-browser" title="개인 업무용 브라우저에서만 사용하세요. 로그아웃하면 해제됩니다.">'+(deviceLoginEnabled()?'이 PC 로그인 유지 중':'이 PC 로그인 유지')+'</button>':''}
    ${supabaseMode()&&canRemember()&&workspaceProfile()?.role==='admin'?'<button class="btn btn-sm btn-ghost" id="personal-browser" title="본인 전용 브라우저 한 곳에서만 설정합니다.">개인 PC 30일 유지</button>':''}
    <button class="btn btn-sm btn-ghost" id="auth-logout">로그아웃</button>
    <a class="btn btn-sm btn-ghost" href="#/mobile" data-link title="현장 모바일">${icon('mobile')} 모바일</a>
  `);
  $('[data-sync]')?.addEventListener('click', () => { location.hash = '#/settings'; });
  const personal=$('#personal-browser');
  if(personal){
    showPersonalBrowser();
    personal.onclick=async()=>{
      if(!confirm('본인 전용 노트북의 이 브라우저에 30일 동안 로그인을 유지할까요?\n직접 사용하면 기간이 연장되며 자동 조회는 제외됩니다. 로그아웃하면 해제됩니다.'))return;
      personal.disabled=true;
      try{await enablePersonalBrowser();toast('이 브라우저에서 30일 로그인을 유지합니다.');}
      catch(error){toast(error.message,'error');}
      finally{showPersonalBrowser();}
    };
  }
  const remember=$('#remember-browser');
  if(remember){
    remember.disabled=deviceLoginEnabled();
    remember.onclick=async()=>{
      remember.disabled=true;
      try{await rememberThisBrowser();remember.textContent='이 PC 로그인 유지 중';toast('이 PC에서는 최초 로그인부터 최대 24시간 동안 로그인을 유지합니다.');}
      catch(error){remember.disabled=false;toast(error.message,'error');}
    };
  }
  $('#auth-logout')?.addEventListener('click', logout);
  $('#available-popup')?.addEventListener('click',()=>{location.hash='#/fleet?date='+encodeURIComponent(state.workdate||todayStr());});
  if($('#available-popup'))$('#available-popup').textContent='통합 가용 차량';
  if(supabaseMode()){
    const role=workspaceProfile()?.role;
    if(!canOpenPage(role,'settings'))document.querySelector('#topbar-actions [data-sync]')?.remove();
    if(role!=='admin')document.querySelector('#topbar-actions a[href="#/admin"]')?.remove();
    if(!canOpenPage(role,'mobile'))document.querySelector('#topbar-actions a[href="#/mobile"]')?.remove();
    if(!canOpenPage(role,'fleet'))$('#available-popup')?.remove();
  }
}

let menuRead=null;
function route({ path, segments, params }) {
  if(document.querySelector('#view')?.dataset.kgmDirty==='true'){if(!confirm('KGM 화면에 저장하지 않은 입력이 있습니다. 이동할까요?')){history.replaceState(null,'',document.querySelector('#view').dataset.kgmHash);return;}}
  if(document.querySelector('#view')?.dataset.forwardingDirty==='true'){if(!confirm('저장하지 않은 입력이 있습니다. 이동하면 입력이 사라집니다. 이동할까요?')){history.replaceState(null,'',document.querySelector('#view').dataset.forwardingHash);return;}}
  if (!isAuthenticated()) { if(supabaseMode()){location.reload();}else{logout();} return; }
  if(supabaseMode()&&path==='staff-chat'){location.reload();return;}
  if(path==='dashboard'&&params.has('detail')){
    params.delete('detail');
    history.replaceState(null,'','#/dashboard'+(params.size?'?'+params:''));
  }
  if(supabaseMode()&&!canOpenPage(workspaceProfile()?.role,path.startsWith('m/')?path:(segments[0]||'dashboard'))){location.hash='#/'+firstPage(workspaceProfile()?.role);return;}
  const via=supabaseMode()&&delegatedView(workspaceProfile()?.role,segments[0]||'dashboard',params);
  const flow = via?null:dispatchWorkflow(segments[0],params,state.workdate || todayStr());
  if (flow && supabaseMode() && !canOpenPage(workspaceProfile()?.role,flow.page)) { location.hash='#/'+firstPage(workspaceProfile()?.role); return; }
  if (flow && location.hash !== flow.hash) history.replaceState(null,'',flow.hash);
  const storePage = flow?.page || (path.startsWith('m/') ? path : segments[0] || 'dashboard');
  const boardView = storePage === 'board' && (params.get('view')!=='available'||!supabaseMode()||canOpenPage(workspaceProfile()?.role,'formation')) ? params.get('view') : '';
  const editor = storePage==='board' && !['groups','available','period'].includes(boardView);
  const neededStores = editor ? [...routeStores('crew-check'),'equipment','imports'] : ((storePage==='m/agent' && params.get('task')!=='list' && ['admin','dispatch'].includes(workspaceProfile()?.role)) || (storePage==='customer-share' && params.get('tab')==='showrooms')) ? routeStores('crew-check') : storePage==='work-menu' ? [] : boardView==='period' ? routeStores('crew-check') : ['groups','available'].includes(boardView) ? [...routeStores('crew-check'), 'equipment']
    : routeStores(flow?.tab==='crews'?'crew-check':storePage);
  if (flow) params = new URLSearchParams(flow.hash.split('?')[1]);
  document.getElementById('dispatch-workflow')?.remove();
  document.getElementById('board-view-switch')?.remove();
  document.getElementById('related-work-menu')?.remove();
  // A distinct host makes stale asynchronous responses unable to overwrite the next page.
  menuRead?.abort();menuRead=null;
  const previous=$('#view'),view=previous.cloneNode(false);
  // A successful gate reroutes once. Carry the original start time across that boundary.
  const timingId=storePage==='board'&&boardView==='available'?'board-available':storePage;
  const done=previous.gateTiming?.hash===location.hash?previous.gateTiming.done:measureMenu(timingId,workspaceSession()?.nonce||'local');
  previous.rememberBoard?.();
  previous.cancelSchedule?.();
  previous.cancelEvaluation?.();
  view.classList.remove('notice-center','nc-admin','forwarding-workspace','kgm-workspace');view.dataset.kgmDirty='false';delete view.dataset.kgmHash;view.dataset.forwardingDirty='false';delete view.dataset.forwardingHash;view.dataset.regionDirty='false';previous.replaceWith(view);
  document.body.classList.remove('board-focus');
  document.body.classList.toggle('role-mode', path.startsWith('m/'));
  document.querySelector('.nav-backdrop')?.remove();
  $('#sidebar')?.classList.remove('open');
  view.innerHTML = '';
  if(!via&&storePage==='board')mountBoardTabs(view,params);

  if(!via&&!editor&&supabaseMode()&&workspaceProfile()?.role!=='forwarding'&&storePage!=='executive'&&!workspaceStoresReady(neededStores)){
    renderSidebar(flow?'formation':storePage);
    setPageMeta(PAGES[segments[0]]?.title||'업무 자료', '선택한 메뉴에 필요한 자료를 준비합니다.');
    view.innerHTML=loadingCard();
    const gate=view.firstElementChild;
    gate.insertAdjacentHTML('beforeend','<p data-load-progress role="status"></p><button class="btn" data-load-cancel>취소</button>');
    const progress=view.querySelector('[data-load-progress]');
    const tracker=showQueryProgress(progress,'원장 버전과 메뉴 자료 확인 중…');
    const controller=new AbortController();menuRead=controller;
    const stop=()=>{controller.abort();tracker.stop();};
    view.querySelector('[data-load-cancel]').onclick=()=>{stop();location.hash='#/work-menu';};
    ensureWorkspaceStores(neededStores,p=>tracker.stage(progressLabel(p)),controller.signal).then(()=>{if(progress.isConnected&&!controller.signal.aborted){view.gateTiming={hash:location.hash,done};renderRoute();}}).catch(e=>{if(controller.signal.aborted||!progress.isConnected)return;gate.querySelector('h3').textContent='자료를 불러오지 못했습니다';gate.querySelector('p').remove();gate.querySelector('.query-skeleton').remove();progress.textContent=e.message;const retry=document.createElement('button');retry.className='btn btn-primary';retry.textContent='다시 조회';retry.onclick=renderRoute;progress.after(retry);}).finally(tracker.stop);
    return;
  }

  if (MOBILE[path]) {
    const m = MOBILE[path];
    setPageMeta(m.title, m.sub);
    document.title = `${m.title} · M&M`;
    view.innerHTML=loadingCard();
    const pending=view.firstElementChild;
    Promise.resolve().then(async()=>{
      if(path==='m/safety')await loadWorkbookLibrary();
      if(!view.isConnected)return;
      await m.render(view,params);
      pending.remove();
      if(view.isConnected)done();
    }).catch(e=>{if(view.isConnected)view.textContent=e.message;});
    window.scrollTo(0, 0);
    return;
  }

  const id = flow?.page || (PAGES[segments[0]] ? segments[0] : 'dashboard');
  const page = PAGES[id];
  view.innerHTML=loadingCard();
  const menuId = flow ? 'formation' : id;
  renderSidebar(menuId);
  const entry = menuEntry(menuId);
  setPageMeta(flow ? '배차 편성' : (entry?.label || page.title), flow ? '편성을 만들고 저장한 초안을 회전별로 검토·확정합니다.' : (entry?.description || page.sub));
  updateWorkdateLabel();
  topbarFor(id);
  mountMailAttention();
  if(via){
    const hash=location.hash;
    import('./ui/staff-menu-view.js').then(module=>{if(view.isConnected&&location.hash===hash)return module.default(view,id,params);})
     .then(()=>{if(view.isConnected&&location.hash===hash)done();})
     .catch(e=>{if(view.isConnected)view.textContent='추가 업무 조회 실패 · '+e.message;});
    return;
  }
  if (flow) mountDispatchNav(view,flow,applyWorkdate);
  try {
    view.dataset.regionDirty='false';
    const routeHash=location.hash;
    const renderPage=()=>Promise.resolve().then(async()=>{
      // Scoped staff cannot read company settings. Fetch only the numeric scoring policy.
      if(supabaseMode() && ['drivers','evaluation','monthly-history','assign','formation','schedule'].includes(id)
        && ['dispatch','settlement','safety'].includes(workspaceProfile()?.role)){
        try {
          const policy = await workspaceRpc('mm_driver_evaluation_policy', {}, {timeoutMs:5000});
          if(!view.isConnected)return;
          if(!policy?.weights) throw Error('평가 기준 없음');
          state.settings.eval = policy;
        } catch {
          if(!view.isConnected)return;
          if(id==='evaluation') throw Error('평가 기준을 불러오지 못했습니다. 다시 조회하세요.');
          toast('최신 배점을 확인하지 못했습니다. 표시되는 등급은 참고용입니다.', 'warn');
        }
      }
      if(supabaseMode()&&['drivers','purchase-closing','evaluation','safety','vehicle-safety'].includes(id)&&['admin','dispatch','safety','settlement'].includes(workspaceProfile()?.role)){
        const links=await workspaceRpc('tms_directory_review',{p_action:'links'});
        if(!view.isConnected)return;
        installDirectoryLinks(links);
      }
      const excelPages=['division-results','profit','drivers','equipment','products','safety','safety-plans','safety-plan-center','sale-closing','purchase-closing','sale-rates','purchase-rates','settlement','commercial-trucks','commercial-volvo','destination-regions','engine','assign','fleet','vehicle-safety','driver-safety','formation','equipment-safety'];
      if(excelPages.includes(id))await loadWorkbookLibrary();
      if(view.isConnected){
        const placeholder=view.querySelector('[data-menu-preparing]');
        await page.render(view,{tab:params.get('tab'),params,date:flow?.date});
        placeholder?.remove();
        if(view.isConnected&&location.hash===routeHash)done();
      }}).catch(err=>{if(!view.isConnected)return;console.error(err);view.innerHTML=`<div class="card card-pad"><h3>화면을 표시하지 못했습니다</h3><p>${esc(err.message)}</p><button class="btn btn-primary" id="route-retry">다시 조회</button></div>`;view.querySelector('#route-retry').onclick=renderRoute;});
    if(id==='board'&&editor)loadRegionMappings().catch(e=>console.warn(e.message)).finally(()=>{if(view.isConnected&&location.hash===routeHash)renderPage();});
      else if(['drivers','schedule','equipment','assign','engine','formation'].includes(id))refreshFleetClasses().catch(e=>console.warn(e.message)).finally(()=>{if(view.isConnected&&location.hash===routeHash)renderPage();});
      else renderPage();
  } catch (err) {
    console.error(err);
    view.innerHTML = `<div class="empty card boot-error">
      <div class="icon">${icon('warning')}</div>
      <h4>화면을 표시하지 못했습니다</h4>
      <p>${esc(err.message)}</p>
      <button class="btn btn-primary" id="route-reload">새로고침</button>
    </div>`;
    view.querySelector('#route-reload').onclick = () => location.reload();
  }
  window.scrollTo(0, 0);
}

function openingExecutive(){return parseHash().path==='executive'&&['executive_dashboard','admin'].includes(workspaceProfile()?.role);}
async function boot() {
  const authProgress=document.getElementById('startup-auth-progress');
  let checkingLogin=true;
  try {
    enableFastWorkspaceStart();
    try{await initAccount();}finally{authProgress?.remove();}
    checkingLogin=false;
    if (!isAuthenticated()) { renderLogin($('#view')); return; }
    document.body.classList.remove('auth-mode', 'auth-pending');
    if(supabaseMode()&&parseHash().path==='staff-chat'){
      document.body.classList.add('role-mode');
      const profile=workspaceProfile();
      const {mountStaffChat}=await import('./ui/staff-chat.js');
      const back=()=>{location.hash='#/'+firstPage(profile.role)};
      const request=payload=>workspaceRpc('mm_staff_chat',{p:{...payload,role:profile.role,access:profile.accessRevision}},{timeoutMs:16000});
      window.addEventListener('hashchange',()=>location.reload(),{once:true});
      mountStaffChat($('#view'),{profile,request,back,logout});
      document.body.dataset.ready='1';
      return;
    }
    if(supabaseMode()&&workspaceProfile()?.role==='kgm_closing'){
      document.body.classList.add('role-mode');
      const {mountKgmSale}=await import('./ui/pages/kgm.js');
      const show=()=>{
       const mode=location.hash==='#/kgm?mode=purchases'?'purchases':'sales',target='#/kgm?mode='+mode;
       if(location.hash!==target)history.replaceState(null,'',target);
       document.title=mode==='purchases'?'KGM 매입 마감':'KGM 매출 마감';
       return mountKgmSale($('#view'),logout,mode);
      };
      window.addEventListener('hashchange',show);await show();
      document.body.dataset.ready='1';
      return;
    }
    if(supabaseMode()&&workspaceProfile()?.role==='field_inspector'){
      const canonical='#/m/agent?task=yard';
      document.body.classList.add('role-mode');
      const view=$('#view');
      const {mountAgentYard}=await import('./ui/agent-yard.js');
      const showInspectorRoute=()=>{
        if(parseHash().path==='m/driver'){
          document.title='접근 제한 · 현장검차 담당';
          view.innerHTML='<section class="role-card"><h1>기사 화면 접근 제한</h1><p>현장검차 담당 계정은 상품차량 위치 입력 화면을 이용해 주세요.</p><a class="btn btn-primary" href="'+canonical+'">차량 위치 입력으로 이동</a> <button class="btn" type="button" data-logout>로그아웃</button></section>';
        }else{
          if(location.hash!==canonical)history.replaceState(null,'',canonical);
          if(view.querySelector('.agent-yard'))return;
          document.title='현장검차 담당 · 차량 위치';
          view.innerHTML='<div class="role-card"><div class="row-between"><h1>현장검차 담당</h1><button class="btn" type="button" data-logout>로그아웃</button></div><p>상품차량 QR을 촬영해 배차를 확인하고 위치를 입력하세요.</p></div><section class="agent-yard"></section>';
          mountAgentYard(view.querySelector('.agent-yard'));
        }
        view.querySelector('[data-logout]').onclick=logout;
      };
      window.addEventListener('hashchange',showInspectorRoute);
      showInspectorRoute();
      document.body.dataset.ready='1';
      return;
    }
    const forwardingOnly=supabaseMode()&&workspaceProfile()?.role==='forwarding';
    const executiveHome=supabaseMode()&&(openingExecutive()||workspaceProfile()?.role==='executive_dashboard');
    if(executiveHome&&workspaceProfile()?.role==='executive_dashboard'&&parseHash().path!=='executive')history.replaceState(null,'','#/executive');
    if(forwardingOnly||executiveHome)await selectWorkspaceCache(cacheScope(workspaceProfile(),workspaceSession().nonce));
    else if(!await bootSharedWorkspace($('#view')))return;
    await initData(executiveHome?[]:supabaseMode()&&!forwardingOnly?loadedWorkspaceStores():undefined);
    const forwardingAccess=executiveHome?null:await loadForwardingAccess();
    if(forwardingOnly&&!forwardingAccess)throw Error('포워딩 업무 권한이 중지되었거나 확인되지 않았습니다. 관리자에게 문의하세요.');
    const opening=parseHash();
    const dailyBoard=supabaseMode()&&opening.path==='board'&&['','manage','full'].includes(opening.params.get('view')||'');
    if(!forwardingOnly&&!executiveHome){
      const regions=loadRegionMappings().catch(e=>console.warn(e.message));
      if(!dailyBoard)await regions;
    }
    initShell();
    if(supabaseMode())document.querySelector('.topbar-user')?.insertAdjacentHTML('beforebegin','<a class="sc-launch" href="#/staff-chat">직원 챗봇</a>');
    setRouteHandler(args=>{if(executiveHome&&args.path!=='executive'){location.reload();return;}route(args);});
    renderRoute();
    document.body.dataset.ready = '1';

    // Keep the finance workspace mounted on background sync. Its ledger has
    // its own refresh action, and remounting drops the current tab and edits.
    if(!forwardingOnly&&!executiveHome)startSharedWorkspace(()=>{if(document.querySelector('#view #profit, #view .wm-home, #view .ex-dashboard'))return;const reportNotice=document.querySelector('[data-efficiency-refresh]');if(reportNotice){reportNotice.hidden=false;return;}if(viewMappingDirty())return;if(document.querySelector('.vs-workspace'))window.dispatchEvent(new Event('vehicle-safety-sync'));else if(document.querySelector('.formation-workspace'))window.dispatchEvent(new Event('formation-sync'));else renderRoute();});
  } catch (err) {
    document.body.classList.remove('auth-pending');
    if(checkingLogin)document.body.classList.add('auth-mode');
    console.error(err);
    $('#view').innerHTML = `<div class="empty card boot-error boot-error-spaced">
      <div class="icon">${icon('database')}</div>
      <h4>${esc(checkingLogin?'직원 로그인 상태를 확인하지 못했습니다':readFailureReason(err)||'데이터 저장소를 열 수 없습니다')}</h4>
      <p>${esc(err.message)}<br>잠시 후 다시 조회해 주세요. 반복되면 이 문구와 발생 시각을 관리자에게 알려주세요.</p>
      <button class="btn btn-primary" id="startup-retry">다시 조회</button>
      <a class="btn" href="/recovery/">서버 상태 및 복구</a>
    </div>`;
    $('#startup-retry').onclick=()=>location.reload();
  }
}

function showPersonalBrowser(){
 const button=document.getElementById('personal-browser');
 if(!button)return;
 const on=personalBrowserEnabled(),remember=document.getElementById('remember-browser');
 button.disabled=on;
 button.textContent=on?'개인 PC 30일 유지 중':'개인 PC 30일 유지';
 if(remember){
   remember.hidden=on;
   remember.disabled=deviceLoginEnabled();
   if(!on&&remember.disabled)remember.textContent='이 PC 로그인 유지 중';
 }
 if(on)button.title='유지 기한 '+new Date(workspaceSession().deadline).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' · 직접 사용하면 연장됩니다. 로그아웃하면 해제됩니다.';
}
window.addEventListener('workspace-personal-changed',showPersonalBrowser);
window.addEventListener('workspace-personal-delayed',()=>toast('로그인 연장 확인이 지연됩니다. 연결 후 다시 사용하면 재시도합니다.','error'));
window.addEventListener('workspace-device-expiring',()=>{
 toast('직원 로그인 유지 기간이 10분 이내에 끝납니다. 저장을 확인하고 미전송 작업은 백업하세요.');
});
window.addEventListener('workspace-purge-blocked',()=>{
 document.body.classList.add('auth-pending');
 const message=document.createElement('p');message.setAttribute('role','alert');
 message.textContent='이 PC의 업무 자료를 지우고 있습니다. 다른 관제 탭을 닫으면 완료됩니다.';
 document.body.replaceChildren(message);
});
window.addEventListener('workspace-auth-expired',()=>{
 document.body.classList.add('auth-pending');document.getElementById('modal-root')?.replaceChildren();
 sessionStorage.setItem('mmtc.login.notice','expired');location.reload();
});
window.addEventListener('pageshow',e=>{if(e.persisted&&supabaseMode())location.reload();});
boot();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js?v=staffday',{updateViaCache:'none'}).catch(() => { /* 오프라인 캐시는 부가 기능 */ });
  });
}


window.addEventListener('sheet-sync-complete',()=>{if(location.hash.split('?')[0]==='#/dashboard')renderRoute();});

function viewMappingDirty(){return document.querySelector('#view')?.dataset.regionDirty==='true'||!!document.querySelector('.forwarding-workspace')||!!document.querySelector('.kgm-workspace');}
