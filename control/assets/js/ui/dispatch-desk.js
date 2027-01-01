import {createSummaryPreview,showQueryProgress} from '../core/query-progress.js';
import {tripPanel} from './desk-activity.js';
export {tripPanel};
import {showDayWork,mayReadDayWork} from './day-work.js';
import {esc,nf,addDays,normalizePlate,openModal,dateLabel} from '../core/utils.js';
import {REGIONS,destinationRegion} from '../core/destination-regions.js';
import {loadRegionMappings} from '../core/destination-regions-store.js';
import {boardBrand as transportBrand,boardBrands} from '../core/board-brand.js';
import {pendingReview,loadDispatchReview,separatedOrder} from '../core/dispatch-review.js';
import {indexDispatchDrivers,assignedDriver,carrierAssigned,createDispatchLedger,dispatchOrigin} from '../core/dispatch-metrics.js';
import {needsAttention} from '../core/dispatch-changes.js';
import {workspaceAction,workspaceRpc,workspaceProfile,workspaceSession} from '../core/supabase-session.js';
import {canOpenPage} from '../core/workspace-access.js';
import {workspaceStoresReady,displayedWorkspaceBasis,readServerPeriod,ensureWorkspaceStores,hasPendingSupabase} from '../core/supabase-cloud.js';
import {resolveDashboardLedger} from '../core/dashboard-ledger.js';
import {koreaTime,sheetDayText,watchDispatchClock} from '../core/workspace-freshness.js';
import {state,operatingWorkdate,seoulWorkday} from '../core/data.js';
import {fleetClass,refreshFleetClasses} from '../core/fleet.js';
import {yardIndex,yardMatch} from '../core/product-yard.js';
import {sonaDay,sonaOrder} from '../core/mvms-report.js';
import {retryWorkspaceRead,requireSameRevision} from '../core/workspace-read-recovery.js';

const brands=boardBrands;
const units=rows=>rows.reduce((n,r)=>n+Number(r.count),0);
const href=(page,params={})=>'#/'+page+(Object.keys(params).length?'?'+new URLSearchParams(params):'');
const link=(url,label)=>'<a href="'+esc(url)+'">'+esc(String(label))+'</a>';
const panel=(title,body)=>'<section class="desk-panel"><h3>'+esc(title)+'</h3>'+body+'</section>';
const validDate=d=>/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const dayLink=d=>href('dashboard',{date:d});
// Preserve the server's confirmed-plan overlay. The board counts a transport
// group as long as at least one of its original rows remains in scope.
export function deskScope(raw,ledger,summary,review){
 if(!review)throw Error('원본 대조 결과를 불러오지 못했습니다. 다시 조회하세요.');
 const rows=raw.filter(row=>!separatedOrder(row,review));
 const removed=raw.length-rows.length;
 if(!removed)return {rows,metrics:summary,removed};
 const groups=new Set(rows.map(row=>ledger.byId.get(row.id)?.group).filter(Boolean));
 const keep=row=>groups.has(ledger.byId.get(row.id)?.group);
 const counted=summary.counted.filter(keep),assigned=summary.assigned.filter(keep),pending=summary.pending.filter(keep);
 const totals=ledger.summaryFor(rows);
 return {rows,removed,metrics:{...summary,...totals,counted,assigned,pending,
   units:units(counted),assignedUnits:units(assigned),pendingUnits:units(pending)}};
}

export function deskTrend(trend,date,summary,reviews){
 return trend.map(point=>point.date===date?{...point,units:summary.units}:
   Object.keys(reviews[point.date]?.separate||{}).length?{...point,units:null}:point);
}

export function trendChart(rows,date){
 const peak=Math.max(1,...rows.map(r=>Number(r.units)));
 return '<nav class="desk-trend" aria-label="날짜별 운송 대수">'+rows.map(r=>{
  if(r.units===null)return '<a data-link href="'+esc(dayLink(r.date))+'" title="'+esc(r.date)+' · 원본 대조 제외분이 있어 선택일 조회 필요"><span>확인</span><span>'+esc(r.date.slice(-2))+'</span></a>';
  const height=82*r.units/peak,label=r.date+' · '+nf(r.units)+'대';
  return '<a data-link href="'+esc(dayLink(r.date))+'" aria-label="'+esc(label)+'" title="'+esc(label)+'"'+(r.date===date?' aria-current="date"':'')+'><svg viewBox="0 0 24 105" aria-hidden="true"><rect class="'+(r.date===date?'desk-selected':'desk-bar')+'" x="3" y="'+(96-height)+'" width="18" height="'+Math.max(1,height)+'"/></svg><span>'+esc(r.date.slice(-2))+'</span></a>';
 }).join('')+'</nav>';
}
export function matrixHtml(rows,assigned,date,focus){
 const matrix=new Map([...new Set([...brands,...rows.map(transportBrand)]),'합계'].map(b=>[b,{total:0,assigned:0,cells:new Map()}]));
 for(const row of rows){
  const reg=destinationRegion(row),n=Number(row.count),done=assigned.has(row.id);
  for(const key of [transportBrand(row),'합계']){
   const group=matrix.get(key);group.total+=n;if(done)group.assigned+=n;
   const cell=group.cells.get(reg)||{all:0,pending:0};cell.all+=n;if(!done)cell.pending+=n;group.cells.set(reg,cell);
  }
 }
 const tr=([brand,g])=>{
  const args={date,assign:'effective'};if(brand!=='합계')args.brand=brand;
  const brandLabel=brand==='기타'?'기타 브랜드':brand==='MBK'?'벤츠 (MBK)':brand;
  return '<tr><th scope="row">'+link(href('board',args),brandLabel)+'</th><td>'+nf(g.total)+'</td><td>'+(g.total?Math.round(100*g.assigned/g.total)+'%':'—')+'</td>'+REGIONS.map(region=>{
   const cell=g.cells.get(region),v=cell?.[focus?'pending':'all']||0;
   return '<td>'+ (v?link(href('board',{...args,region,assign:focus?'pendingAll':'effective'}),nf(v)):'0')+'</td>';
  }).join('')+'<td>'+link(href('board',{...args,assign:'pendingAll'}),nf(g.total-g.assigned))+'</td></tr>';
 };
 return '<div class="desk-scroll"><table class="dash-table"><thead><tr>'+['브랜드','총 운송','배정률',...REGIONS,'미확정'].map(x=>'<th scope="col">'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+[...matrix].map(tr).join('')+'</tbody></table></div>';
}
// Work from the same canonical, de-duplicated rows as the dashboard totals.
function siteCounts(metrics, reviews, groupBy){
 const groups=new Map();
 const add=(row,status)=>{
  const name=groupBy(row),n=Number(row.count);
  if(!groups.has(name))groups.set(name,{name,total:0,assigned:0,wait:0,review:0,unchecked:0});
  const g=groups.get(name);g.total+=n;g[status]+=n;
 };
 for(const row of metrics.assigned)add(row,'assigned');
 for(const row of metrics.pending)add(row,reviews==null?'unchecked':pendingReview(row,reviews)?'review':'wait');
 return [...groups.values()].sort((a,b)=>b.wait-a.wait||b.unchecked-a.unchecked||b.review-a.review||b.total-a.total||a.name.localeCompare(b.name,'ko'));
}
function siteList(groups,date,openBoard){
 if(!groups.length)return '<p>선택한 날짜에 유효 운송이 없습니다.</p>';
 const section=(items)=>'<ul>'+items.map(g=>{
  const heading=openBoard?link(href('board',{date,origin:g.name,assign:'effective'}),g.name):esc(g.name);
  const fields=['배정 '+nf(g.assigned)+'대'];
  if(g.unchecked)fields.push('미확정 '+nf(g.unchecked)+'대 · 세부 대조 필요');
  else {fields.push('기사 섭외 대기 '+nf(g.wait)+'대');if(g.review)fields.push('별도 확인 '+nf(g.review)+'대');}
  return '<li class="desk-count-row desk-site-row"><span>'+heading+'</span><b>'+fields.map(esc).join(' · ')+'</b></li>';
 }).join('')+'</ul>';
 const open=groups.filter(g=>g.total!==g.assigned),completed=groups.filter(g=>g.total===g.assigned);
 return (open.length?section(open):'<p>배정 대기·별도 확인 차량이 없습니다.</p>')+
  (completed.length?'<details><summary>전량 배정 완료 · '+nf(completed.length)+'개 '+(openBoard?'거점':'위치')+' · '+nf(completed.reduce((sum,g)=>sum+g.assigned,0))+'대</summary>'+section(completed)+'</details>':'');
}
function card(title,value,detail,url){
 return '<a class="desk-kpi" href="'+esc(url)+'"><span>'+esc(title)+'</span><strong>'+esc(value)+'</strong><small>'+esc(detail)+'</small></a>';
}

const deskPreview=createSummaryPreview();
export async function renderDispatchDesk(view,attachSheets){
 const params=new URLSearchParams(location.hash.split('?')[1]),requested=params.get('date'),today=seoulWorkday();
 const date=validDate(requested)?requested:params.get('follow')==='today'?today:operatingWorkdate();
 const followsToday=!validDate(requested)&&date===today;
 const board=(params={})=>href('board',{...(followsToday?{follow:'today'}:{date}),...params});
 const role=workspaceProfile()?.role,nonce=workspaceSession()?.nonce,token=Symbol();view.deskToken=token;
 const {id,accessRevision}=workspaceProfile()||{};
 const alive=()=>view.isConnected&&view.deskToken===token&&workspaceSession()?.nonce===nonce&&workspaceProfile()?.id===id&&workspaceProfile()?.role===role&&workspaceProfile()?.accessRevision===accessRevision;
 const go=d=>{if(validDate(d))location.hash=dayLink(d);};
 view.innerHTML='<div class="dispatch-desk"><section class="desk-head"><nav class="desk-dates" aria-label="운송일">'+link(dayLink(addDays(date,-1)),'← 전날')+'<label>운송일 <input type="date" data-day value="'+esc(date)+'"></label>'+link(dayLink(addDays(date,1)),'다음날 →')+link(href('dashboard',{follow:'today'}),'오늘')+'<label>자료 있는 날 <select data-days><option>최근 14일</option></select></label><button class="btn" data-refresh>다시 조회</button><small data-clock role="status">조회 중…</small></nav><nav class="desk-actions">'+link(board(),'배차판 열기')+link(href('formation',{date,tab:'packing'}),'배차 편성 · 묶음')+link(href('fleet',{date}),'가용 차량 · 기사')+'<button class="btn" id="dashboard-source-refresh">구글시트 즉시 대조</button></nav><nav class="desk-depts" aria-label="다른 부서 현황"></nav></section><div data-body role="region" aria-label="수입차 배차 현황"><p role="status">선택일 배차와 최근 추이를 확인하고 있습니다.</p></div><section class="desk-panel"><h3>구글시트 자동 연동</h3><p data-sync>금일·익일 갱신 기록 확인 중…</p><details id="dashboard-sources"><summary>갱신 기록 · 연결 설정</summary></details></section></div>';
 const allowed=page=>canOpenPage(role,page);
 const strip=document.createElement('section');strip.className='mm-priority';
 strip.setAttribute('aria-label','지금 확인할 업무');
 const tile=(key,title,url,hint)=>'<a href="'+esc(url)+'" data-priority="'+key+'"><span>'+title+' ›</span><strong>확인 중…</strong><small>'+hint+'</small></a>';
 strip.innerHTML=(allowed('board')?tile('assign','기사 섭외 필요',board({assign:'unassigned'}),'대조 후 미배정')+tile('hold','미출고',board({assign:'notshipped'}),'시트 대조 후 원장 행'):'')+
  (allowed('incidents')?tile('incident','사고·클레임','#/incidents','전체 미종결'):'')+
  (allowed('notice-monitor')?(role==='admin'
    ?tile('notice','고객 안내 대기',href('notice-monitor',{day:date,brand:'ZEEKR',source:'dispatch'}),'지커 · 배정 미발송')
    :'<button type="button" data-priority="receipts"><span>문자 처리 중 ›</span><strong>확인 중…</strong><small>접수·전송 중</small></button>'):'');
 const summary=document.createElement('div');summary.className='mm-urgent';
 summary.innerHTML='<button type="button" data-urgent="trips">도착 예정 경과 확인 중…</button><button type="button" data-urgent="sms">문자 결과 확인 중…</button>';
 view.querySelector('.desk-head').append(strip,summary);
 const update=(key,text,hint)=>{
  const a=strip.querySelector('[data-priority="'+key+'"]');if(!alive()||!a?.isConnected)return;
  a.querySelector('strong').textContent=text;if(hint)a.querySelector('small').textContent=hint;
 };
 if(allowed('incidents')){
  if(workspaceStoresReady(['incidents']))update('incident',nf(state.incidents.filter(i=>!['history','closed'].includes(i.status)).length)+'건','불러온 전체 · 미종결');
  else update('incident','내역 열기','목록에서 미종결 확인');
 }
 if(role==='admin'&&allowed('notice-monitor')){
  workspaceAction('showroom.notice',{mode:'monitor',day:date,source:'dispatch',brand:'ZEEKR',stage:'assigned'}).then(r=>{
   if(!Number.isInteger(r?.pending)||r.brand!=='ZEEKR'||r.source!=='dispatch'||(r.day&&r.day!==date))throw Error();
   update('notice',nf(r.pending)+'대',r.paused?'지커 · 자동 발송 중지':'지커 · 배정 미발송');
  }).catch(()=>update('notice','조회 지연','지커 · 열어서 다시 조회'));
 }
 if(role==='admin'&&allowed('ops-dashboard')){
  const link=document.createElement('a');link.href='#/ops-dashboard';link.textContent='자동화 점검 확인 중…';summary.append(link);
  workspaceRpc('mm_ops_dashboard',{}, {timeoutMs:12000}).then(d=>{
   if(!alive()||!link.isConnected)return;
   if(!Array.isArray(d?.items)||!d.monitor)throw Error();
   const pending=d.items.filter(x=>x.opened);
   link.textContent='자동화 미해결 '+nf(pending.length)+'건 · '+(d.monitor.scan?koreaTime(d.monitor.scan):'점검 시각 확인 필요')+' ›';
   if(pending.length){link.className='mm-check';link.textContent+=' '+pending.slice(0,3).map(r=>r.summary).join(' · ');}
  }).catch(()=>{if(alive()&&link.isConnected)link.textContent='자동화 조회 지연 · 다시 확인 ›';});
 }
 if(['admin','dispatch','safety'].includes(role))tripPanel(view.querySelector('.desk-head'),date,alive);
 if(mayReadDayWork()){
  const tasks=document.createElement('section');view.querySelector('.desk-head').after(tasks);showDayWork(tasks,date);
 }
 view.querySelector('[data-day]').onchange=e=>go(e.target.value);
 view.querySelector('[data-days]').onchange=e=>go(e.target.value);
 const refreshButton=view.querySelector('[data-refresh]');
 refreshButton.disabled=true;
 refreshButton.onclick=()=>renderDispatchDesk(view,attachSheets);
 let lastPoll=Date.now(),pending=false;
 if(followsToday)watchDispatchClock(refreshButton,()=>{
  if(!alive())return;
  const midnight=seoulWorkday()!==today;
  if(!midnight&&!pending){
   if(Date.now()-lastPoll>=55000&&!view.querySelector('#dashboard-sources[open]')){
    lastPoll=Date.now();view.querySelector('#dashboard-sources [data-check]')?.click();
   }
   return;
  }
  if(hasPendingSupabase()||view.querySelector('#dashboard-sources[open],input:focus,select:focus,textarea:focus')||document.querySelector('[aria-modal="true"],dialog[open]')){
   if(midnight)refreshButton.textContent='날짜 변경 · 오늘 다시 조회';
   return;
  }
  if(!refreshButton.disabled)return renderDispatchDesk(view,attachSheets);
 });
 const label=document.querySelector('#workdate-label');
 if(label)label.textContent=dateLabel(date);
 let extras=null;
 const departments=()=>{view.querySelector('.desk-depts').innerHTML=[['commercial-trucks','상용트럭',extras?'진행 '+nf(extras.trucks)+' · 입항·하역 대기 '+nf(extras.arrivals):''],['kgm','KGM',extras?'당일 '+nf(extras.kgm)+' · 미배차 '+nf(extras.pending):''],['forwarding','포워딩',extras?.forwarding!=null?'진행 '+nf(extras.forwarding):'']].filter(([p])=>allowed(p)).map(([p,l,v])=>link(href(p,p==='kgm'?{date}:{}),l+' · '+(v||'현황 열기'))).join('');};
 departments();
 const statusHost=view.querySelector('#dashboard-sources');
 let displayedChange;
 statusHost.addEventListener('sheet-status-read',event=>{
  if(!alive())return;
  const data=event.detail;
  if(!data){view.querySelector('[data-sync]').textContent='갱신 이력 조회 지연 · 연결 설정에서 다시 확인하세요.';return;}
  const days=data.days||[];
  view.querySelector('[data-sync]').textContent=(data.enabled?'자동 갱신 사용':'자동 갱신 중지')+' · '+days.map(sheetDayText).join(' / ');
  const selected=days.find(day=>day.day===date);
  if(!selected)return;
  const changed=selected.applied_at||null;
  if(displayedChange!==undefined&&changed!==displayedChange){
   pending=true;
   view.querySelector('[data-refresh]').textContent='새 배차 반영됨 · 다시 조회';
  }
  displayedChange=changed;
 });
 void attachSheets(date);




 const host=view.querySelector('[data-body]');
 const preview=deskPreview({session:nonce,profile:workspaceProfile(),date,basis:displayedWorkspaceBasis()});
 const tracker=showQueryProgress(preview.mount(host),'선택일 배차와 최근 추이를 확인하고 있습니다.');
 const referenceData=Promise.all([
   loadDispatchReview(addDays(date,-13),date).catch(()=>null),
   loadRegionMappings().then(()=>true,()=>false),
   refreshFleetClasses().then(()=>true,()=>false)
 ]);
 let latestSummary;
 try{
  const {d,raw,m:original}=await retryWorkspaceRead(async()=>{
   const [period,response]=await Promise.all([readServerPeriod(date,date,stage=>{
    if(alive())tracker.stage(stage.retry?'일부 자료를 다시 불러오는 중 · '+(stage.message||'조회 지연'):date+' 배차 '+nf(stage.loaded)+'행 확인 · 서버 집계 대조 중…');
   },['dispatch']),latestSummary||workspaceAction('dashboard.summary',{date,view:'full'})]);
   if(!alive())throw Error('다른 화면으로 이동했습니다.');
   const d=response;
   latestSummary=d.revision===period.revision?d:null;
   const raw=period.records.dispatch;
   requireSameRevision(d.revision,period.revision);
   const m=resolveDashboardLedger(raw,{assignments:state.assignments,drivers:state.drivers},d,{date,revision:period.revision});
   return {d,raw,m};
  },msg=>{if(alive())tracker.stage(msg);});
  if(!alive())return;
  tracker.stage('배차판 원본 대조 제외분 확인 중…');
  const [review,mapped,classesReady]=await referenceData;
  if(!alive())return;
  const ledger=createDispatchLedger(raw,{assignments:state.assignments,drivers:state.drivers});
  const {metrics:m,rows:scope,removed}=deskScope(raw,ledger,original,review);
  tracker.stop();preview.remember(d.revision,m);
  const selector=view.querySelector('[data-days]');selector.innerHTML='<option value="">최근 14일</option>'+d.trend.filter(x=>x.rawRecords||x.units).slice().reverse().map(x=>'<option value="'+esc(x.date)+'">'+esc(x.date)+'</option>').join('');
  view.querySelector('[data-clock]').textContent='조회 '+koreaTime(new Date().toISOString());
  const assigned=new Set(m.assigned.map(r=>r.id));
  const company=units(m.assigned.filter(carrierAssigned)),other=review?units(m.pending.filter(r=>pendingReview(r,review))):null;
  update('assign',other==null?'확인 필요':nf(m.pendingUnits-other)+'대');
  update('hold',nf(scope.filter(r=>r.status==='notshipped').length)+'행');
  const staff=new Map(),ab={A:new Set(),B:new Set()},tesla=new Set();
  for(const r of m.counted){
   const n=Number(r.count);
   if(!assigned.has(r.id))continue;
   const plate=normalizePlate(r.vehicleNo),tier=fleetClass({vehicleNo:plate},[],state.settings?.fleet||{}).code;if(ab[tier])ab[tier].add(plate);
   if(transportBrand(r)==='TESLA'&&plate)tesla.add(plate);
   if(!assignedDriver(r)||carrierAssigned(r))continue;
   const key=r.driverId||r.driver,driver=staff.get(key)||{name:r.driver,n:0};driver.n+=n;staff.set(key,driver);
  }
  const attention=scope.filter(r=>needsAttention(r,ledger.byId.get(r.id))).length;
  const rate=m.units?Math.round(100*m.assignedUnits/m.units)+'%':'—';
  const number=(v,u)=>v==null?'확인 필요':nf(v)+u;
  const queue=(label,url,n)=>'<li>'+link(url,label+(n==null?'':' · '+n))+'</li>';
  host.innerHTML=(removed?'<p class="small">'+link(board({assign:'sourceMissing'}),'원본 대조 제외 '+nf(removed)+'행')+' · 배차판과 동일하게 유효 운송과 배차율에서 제외했습니다.</p>':'')+'<div class="desk-kpis">'+[
   card('유효 운송 · 배차율',nf(m.units)+'대 · '+rate,'배정 '+nf(m.assignedUnits)+'대 · 제외 '+nf(m.excludedRecords)+'행',board({assign:'effective'})),
   card('기사 섭외 필요',number(other==null?null:m.pendingUnits-other,'대'),'원본 대조 후 섭외할 운송',board({assign:'unassigned'})),
   card('업체 의뢰',number(company,'대'),'의뢰 확정 · 실기사 대기',board({assign:'carrier'})),
   card('별도 확인',number(other,'대'),'배정 미확정 중 추가 확인',board({assign:'followup'})),
   card('투입 기사 · 가용 차량',nf(staff.size)+'명','가용·대기 차량 조회',href('fleet',{date})),
   '<button type="button" class="desk-kpi" data-vin-status disabled><span>기사 앱 차량 미확인</span><strong>조회 중</strong><small>실기사 배정 건의 VIN 확인 기록</small></button>',
   card('변경·취소·중복 검토',nf(attention)+'행','여러 사유가 겹친 행은 한 번 집계',board({assign:'attention'}))
  ].join('')+'</div><div class="desk-core">'+panel('브랜드 × 도착 권역','<div class="desk-switch"><button data-focus="0" aria-pressed="true">전체</button><button data-focus="1" aria-pressed="false">미확정만 강조</button></div><div data-matrix></div>')+'<div>'+panel('출발 거점별 배정 현황',siteList(siteCounts(m,review,dispatchOrigin),date,true))+panel('지금 처리할 배차 예외','<ol>'+queue('실기사 대기 · 업체 및 대기 표시',board({assign:'waitingDriver'}),number(review?company+units(m.pending.filter(r=>pendingReview(r,review)==='waiting')):null,'대'))+queue('기사 앱 수신 기록 없음',board({assign:'noReceipt'}))+queue('앱 연결 확인',board({assign:'noLink'}))+queue('상품차량 위치 미등록',board({assign:'noLocation'}))+queue('별도 확인',board({assign:'followup'}),number(other,'대'))+queue('변경·취소·중복 검토',board({assign:'attention'}),attention+'행')+queue('고객 안내 · 전시장 공유','#/customer-share')+'</ol>')+'</div></div><div class="desk-bottom">'+panel('최근 14일 배차 추이',trendChart(deskTrend(d.trend,date,m,review),date))+panel('기사별 배정 · 안전 확인','<p>고정 장비 용차A '+number(classesReady?ab.A.size:null,'대')+' · 용차B '+number(classesReady?ab.B.size:null,'대')+'</p><ul>'+[...staff.values()].sort((a,b)=>b.n-a.n).slice(0,3).map(v=>'<li class="desk-count-row"><span>'+esc(v.name)+'</span><b>'+v.n+'대</b></li>').join('')+'</ul><p data-safety></p>')+'</div>';
  const sitePanel=host.querySelector('.desk-core>div .desk-panel');
  const places=document.createElement('details');
  places.innerHTML='<summary>상품차량 위치별 배정 현황</summary><div role="status"></div>';
  sitePanel.append(places);
  places.addEventListener('toggle',async()=>{
   if(!places.open||places.dataset.loaded)return;
   places.dataset.loaded='loading';const content=places.querySelector('div');content.textContent='선택일 위치 조회 중…';
   try{
    const [yard,report]=await Promise.all([
      workspaceRpc('mm_staff_yard',{p_day:date}),
      m.counted.some(sonaOrder)?workspaceRpc('mm_sona_sheet_view',{p_day:date},{timeoutMs:12000}).catch(()=>null):{}
    ]);
    if(!alive())return;
    const positions=yardIndex(yard);
    const {byId,stale}=sonaDay(date,m.counted,report,positions);
    const groups=siteCounts(m,review,row=>{
     const position=byId.get(row.id)?.position||yardMatch(positions,row)?.position||'위치 미등록';
     return dispatchOrigin(row)+' · '+position;
    });
    content.innerHTML=(!report||stale?'<p>SONA 최신 위치 확인 지연 · 닫았다 다시 열어주세요.</p>':'')+siteList(groups,date,false);
    if(!report||stale)delete places.dataset.loaded;else places.dataset.loaded='yes';
   }catch{if(alive()){delete places.dataset.loaded;content.textContent='위치 조회 실패 · 닫았다 다시 열어주세요.';}}
  });
  const draw=focus=>{host.querySelector('[data-matrix]').innerHTML=mapped?matrixHtml(m.counted,assigned,date,focus):'도착 권역 전환표를 확인하지 못했습니다. 다시 조회해 주세요.';
   host.querySelectorAll('[data-focus]').forEach(b=>b.setAttribute('aria-pressed',String((b.dataset.focus==='1')===focus)));};
  draw(false);host.querySelector('.desk-switch').onclick=e=>{if(e.target.matches('[data-focus]'))draw(e.target.dataset.focus==='1');};
  const sheetPanel=view.querySelector('[data-sync]').parentElement;
  host.querySelector('.desk-bottom').append(sheetPanel);
  const people=m.assigned.filter(r=>assignedDriver(r)&&!carrierAssigned(r));
  const hasEquipment=workspaceProfile()?.stores?.includes('equipment');
  const countsAllowed=['admin','dispatch','safety'].includes(workspaceProfile()?.role);
  if(!countsAllowed)return;
  const early=workspaceRpc('mm_dispatch_desk_counts',{p_day:date,p_assigned:[],p_tesla:[...tesla]},{timeoutMs:12000}).then(value=>{
   if(alive()){extras=value;departments();}return value;
  }).catch(()=>null);
  const mastersReady=hasEquipment&&await ensureWorkspaceStores(['equipment']).then(()=>true,()=>false);
  if(!alive())return;
  const identify=mastersReady?indexDispatchDrivers(state.drivers,state.equipment):()=>null;
  const resolved=people.map(r=>({id:r.id,driver:r.driverId||(date>=seoulWorkday()?identify(r):null)}));
  const [x,confirmed]=await Promise.all([early,mastersReady&&resolved.some(r=>r.driver)?workspaceRpc('mm_dispatch_confirmation_count',{p_day:date,p_assigned:resolved},{timeoutMs:9000}).catch(()=>null):Promise.resolve(0)]);
  if(!alive())return;
  if(x){extras=x;departments();}
  const linked=resolved.filter(r=>r.driver);
  const unconfirmed=mastersReady&&confirmed!==null?linked.length-confirmed:null;
  const checkButton=host.querySelector('[data-vin-status]');
  checkButton.querySelector('small').textContent=mastersReady?'기사 ID 연결 '+linked.length+'건 · 미식별 '+(people.length-linked.length)+'건':'기사·차량 명부 확인 필요';
  checkButton.querySelector('strong').textContent=number(unconfirmed,'건');
  checkButton.disabled=!mastersReady;
  checkButton.onclick=()=>{
    const ids=new Set(linked.map(r=>r.id)),lifetime=new AbortController();
    openModal({title:'기사 앱 차량 확인',sub:date,size:'wide',onClose:()=>lifetime.abort(),
      body:'<label>조회 구분 <select class="select"><option value="unchecked">기사 연결 · 차량 미확인</option><option value="unknown">기사 미식별</option></select></label><p role="status"></p><div data-vehicles></div>',
      onMount(el,close){
        const mode=el.querySelector('select'),status=el.querySelector('[role=status]'),list=el.querySelector('[data-vehicles]');
        let checked=null,sequence=0;
        async function draw(){
          const ticket=++sequence;list.replaceChildren();status.textContent='확인 이력 조회 중';
          try{
            if(mode.value==='unchecked'&&!checked)checked=new Set(await workspaceRpc('mm_dispatch_confirmed_ids',{p_day:date,p_assigned:linked},{timeoutMs:9000}));
            if(!el.isConnected||ticket!==sequence)return;
            const rows=people.filter(r=>mode.value==='unknown'?!ids.has(r.id):ids.has(r.id)&&!checked.has(r.id));
            status.textContent=mode.selectedOptions[0].textContent+' '+nf(rows.length)+'건';
            list.innerHTML='<div class="scroll-x"><table class="data"><thead><tr><th>차대번호</th><th>차종</th><th>기사</th><th>도착지</th></tr></thead><tbody>'+rows.map(r=>'<tr>'+[r.vin,r.model,r.driver,r.destination].map(v=>'<td>'+esc(v||'—')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
          }catch(e){if(!el.isConnected||ticket!==sequence)return;status.textContent=e.message+' ';const retry=document.createElement('button');retry.className='btn';retry.textContent='다시 조회';retry.onclick=draw;status.append(retry);}
        }
        window.addEventListener('hashchange',close,{once:true,signal:lifetime.signal});
        mode.onchange=draw;void draw();
      }});
  };
  const safetyText='테슬라 차량번호 확인 '+tesla.size+'대 · 당일 셀프점검 양호 미확인 '+number(x?tesla.size-x.inspected:null,'대');
  host.querySelector('[data-safety]').innerHTML=allowed('safety')?link('#/safety',safetyText):esc(safetyText);
 }catch(error){
  if(!alive())return;
  for(const key of ['assign','hold'])update(key,'확인 필요','다시 조회해 주세요');
  preview.clear();
  host.innerHTML='<section class="desk-panel" role="alert"><h3>선택일 배차 상세를 확인하고 있습니다</h3><p>'+esc(error.message||'서버 연결 확인 필요')+'</p>'+
   link(board(),'같은 날 배차판 열기')+'</section>';
  view.querySelector('[data-clock]').textContent='상세 조회 실패 · 다시 조회 가능';
 }finally{tracker.stop();if(alive())refreshButton.disabled=false;}
}
