import {actualOptions,selectedYear} from './actual-journal.js';
import {annualPanel,renderComparison} from './annual-panel.js';
import {monthlyView,quarters} from './annual-plan.js';
import {expenseView} from './profit-expense.js';
import {brandView} from './profit-brand.js';
import {state} from '../../core/data.js';
import {workspaceProfile,workspaceRpc,supabaseMode,readFinanceSheet} from '../../core/supabase-session.js';
import {canOpenPage} from '../../core/workspace-access.js';
import {calculateSettlement,loadSettlementData} from '../../core/settlement.js';
import {esc,todayStr} from '../../core/utils.js';
import {units,labels} from './profit-form.js';
import {sheet,months,groups,detail,totals,rates,importSheet,sum} from './profit-model.js';
import {report} from './profit-export.js';
import {meetingDeck,meetingPreview,meetingOptions,simulationDeck} from './meeting-report.js';
import {meetingWorkbook,readComparison} from './simulation-meeting.js';

const modes={actual:'실적',plan:'사업계획',forecast:'예상 실적'};
const fmt=(v,r)=>v==null?'—':rates.includes(r)?(100*v).toFixed(1)+'%':(Math.round(v)||0).toLocaleString('ko-KR');
const option=(s,i)=>`<option value="${i}">${esc(s)}</option>`;
const options=list=>list.map(option).join('');
const workUnits=units.map((s,i)=>groups[i]?'':option(s,i)).join('');
export default function profit(view,{tab,params}={}){
 const online=supabaseMode(),user=workspaceProfile();
 const allowed=()=>online&&user?.id&&workspaceProfile()?.id===user.id&&canOpenPage(workspaceProfile()?.role,'profit');
 if(!allowed())throw Error('손익 조회 권한이 없습니다.');
 const key='mm.profit.v1.'+(user?.id||'offline');
 let raw=localStorage.getItem(key),book=JSON.parse(raw||'{}');
 let y=online?selectedYear(params):Number((state.workdate||todayStr()).slice(0,4)),u=37,q=0,mode='actual';
 view.innerHTML=`<section id="profit">
 <div class="pf-tools pf-nav"><button id="pf-main" aria-pressed="true">월별 손익표</button><button id="pf-compare" aria-pressed="false">계획 대비 실적${user.financeOwner?' · 업로드':''}</button><button id="pf-meet" aria-pressed="false">회의자료 미리보기</button><button id="pf-sim" aria-pressed="false">사업계획 · 브랜드 시뮬레이션</button><button id="pf-cost" aria-pressed="false">판관비·영업이익</button>
 <span></span><button id="pf-mask" aria-pressed="false">화면 가리기</button><button id="pf-focus" aria-pressed="false">설정 숨기기</button><button id="pf-print" class="primary">보고서 인쇄</button></div>
 <div id="pf-private" hidden>손익 및 사업계획 화면을 가렸습니다.</div>
 <div id="pf-ledger">
 <div class="pf-tools pf-settings" id="mt-sources" hidden>
 <label>회의자료 기준 <select id="mt-source"><option value="book">등록 계획 · 실적</option><option value="live" disabled>2027년 현재 시뮬레이션</option><option value="saved" disabled>2027년 비교표 엑셀</option></select></label>
 <label hidden>일진 표시 부서 <select id="mt-iljin" aria-label="일진 회의자료 표시 부서"><option value="-1">연결 안 함</option>${workUnits}</select></label>
 <button id="mt-open" type="button">2027년 비교표 엑셀 열기</button><input id="mt-file" hidden type="file" accept=".xlsx">
 <span id="mt-info" role="status"></span></div>
 <header class="pf-tools pf-settings">
 <select aria-label="연도" id="year">${Array.from({length:31},(_,i)=>'<option>'+(2020+i)+'</option>').join('')}</select>
 <select aria-label="부문" id="unit">${options(units)}</select>
 <label hidden>백만원 기준 <select id="mt-method" aria-label="회의자료 계산 기준"><option value="table">표시액으로 이익 계산</option><option value="source">원 단위 이익 반올림</option></select></label>
 <select id="mt-unit" aria-label="회의자료 부서" hidden>${meetingOptions}</select>
 <span id="mt-registered"><label hidden>사업계획 <select aria-label="사업계획 선택" id="pf-plan-choice"></select></label>
 <label hidden><span id="pf-actual-year"></span> <select aria-label="손익 실적 기준" id="pf-actual-choice"></select></label></span>
 <select aria-label="자료" id="mode">${Object.entries(modes).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')}</select>
 <select aria-label="기간" id="quarter">${options(['연간','1분기','2분기','3분기','4분기'])}</select>
 <label><input type="checkbox" id="pf-short"> 주요 항목만</label><label><input type="checkbox" id="pf-zero"> 0원·공란 숨기기</label>
 <label id="pf-q-toggle"><input id="pf-quarters" type="checkbox"> 분기 합계 보기</label>
 <label id="pf-est-toggle"><input id="pf-estimate" type="checkbox"> 미집계월 추정 · 직전 2개월 평균</label>
 <label id="pf-trend" hidden>추이 항목 <select id="pf-metric"><option value="5">매출액</option><option value="16">매출원가</option><option value="34">매출총이익</option><option value="36">일반관리비</option><option value="37">인건비</option><option value="64">영업이익</option><option value="65">영업이익률</option><option value="68">세전순이익</option></select></label>
 <button id="journal-open" type="button">부서 실적·전표 업로드</button><button id="google-read">구글시트 새로고침</button><button id="excel">연간 엑셀</button><button id="slides">회의자료 PPTX</button></header>
 <div class="pf-settings" id="pf-annual" hidden></div>
 <div class="pf-settings pf-admin">
 <details><summary>원장 관리 · 회의자료 설정</summary>
 <p>구글시트 실적은 읽기 전용입니다. 브라우저 원장의 파란 칸은 이 기기에 자동 저장됩니다. 집계 부문은 세부 부문에서 입력하세요.</p>
 <div class="pf-tools"><button id="local-view">브라우저 원장 보기·수정</button><label>일진 실적 연결(PPT·비교표) <select id="iljin"><option value="-1">연결 안 함</option>${options(units)}</select></label></div>
 <p>손익 원장 가져오기 · 38개 시트에서 선택 기간의 세부 부문을 현재 연도와 자료 구분에 덮어씁니다.</p><input id="file" type="file" accept=".xlsx"></details>
 <details ${user.financeOwner?'':'hidden'}><summary>배차·마감 대조 및 반영</summary><p>운송사업부 전체 기준입니다. 배차 추정은 양쪽 정산이 가능한 건만 포함합니다. 마감과 배차는 합산하지 않습니다.</p>
 <button id="load">선택 기간 조회</button><div id="source"></div></details>
 <button hidden id="reset">선택 기간 전체 반영액 해제 · 세부 합계 복원</button></div>
 <p id="pf-status" role="status"></p>
 <div id="pf-meeting" hidden></div><div id="pf-comparison" hidden></div><div id="pf-statement"><div class="pf-head"><div><b>M&amp;M통운㈜　/　운송사업부</b><h3></h3></div><div class="pf-meta"><strong id="pf-unit"></strong><div id="pf-origin"></div></div></div>
 <div id="pf-kpi" class="pf-kpis"></div>
 <div class="pf-line"><span id="ledger-info" aria-live="polite"></span><span id="pf-legend"></span></div>
 <div class="grid"></div>
 <details id="pf-deltas" hidden><summary></summary><div></div></details>
 </div></div><div id="pf-brand" hidden></div><div id="pf-expense" hidden></div></section>`;
 const root=view.querySelector('#profit'),get=s=>root.querySelector(s),msg=t=>get('#pf-status').textContent=t;
 get('#year').value=y;get('#unit').value=u;
 if(tab==='meeting'&&/^[1-4]$/.test(params?.get('quarter'))){
  q=+params.get('quarter');get('#quarter').value=q;
 }
 let ledger=null,ticket=0;
 let journals={},requested=0,serial=0,loading=false,failed=false,local=false;
 const actualChoice=get('#pf-actual-choice'),preferences={[y]:params?.get('basis')};
 let sources={},basisYear;
 function chooseBasis(){
  const next=[y,y-1].find(n=>sources[n]?.multiple&&!(n===y&&local));
  actualChoice.parentElement.hidden=!next;
  if(next===basisYear)return;
  basisYear=next;
  if(!next)return;
  get('#pf-actual-year').textContent=next+'년 '+(next===y?'실적':'전년 실적');
  sources[next].select(actualChoice,preferences[next]);
 }
 actualChoice.onchange=()=>{
  if(!allowed()||!sources[basisYear])return;
  const parsed=sources[basisYear].read(actualChoice.value);
  preferences[basisYear]=parsed.basis;journals[basisYear]=parsed;
 };
 const uploaded=()=>!local&&journals[y];
 const cloudActual=()=>mode==='actual'&&(y===2026?!!ledger:!local&&(loading||failed||!!uploaded()));
 const actualSource=()=>y===2026?sourceInfo:uploaded()?uploaded().sourceLabel:local?'브라우저 원장':loading?'서버 실적 조회 중…':failed?'서버 실적 조회 실패':'미등록 · 브라우저 원장';
 async function readJournals(){
  const current=++serial,years=[y,y-1].filter(v=>v>=2020&&v!==2026);
  requested=y;loading=true;failed=false;local=false;journals={};sources={};basisYear=null;actualChoice.parentElement.hidden=true;
  try{
   const result=await workspaceRpc('mm_journal_actuals',{p_years:years,p_detail:false});
   if(current!==serial||!allowed()||!root.isConnected)return;
   for(const year of years){
    sources[year]=actualOptions(result,year);
    const parsed=sources[year].read(preferences[year]);
    if(parsed)journals[year]=parsed;
   }
  }catch(e){if(current===serial){failed=true;msg('전표 실적 조회 실패 · '+e.message);}}
  finally{if(current===serial&&allowed()&&root.isConnected){loading=false;generation++;draw();}}
 }
 get('#journal-open').hidden=!canOpenPage(user.role,'division-results');
 get('#journal-open').textContent=user.financeOwner?'부서 실적·전표 업로드':'부서별 실적';
 get('#journal-open').onclick=()=>{location.hash='#/division-results?year='+y+(uploaded()?'&basis='+uploaded().basis:'');};
 let sourceInfo='';
 const info=txt=>{sourceInfo=txt;get('#ledger-info').textContent=txt;};
 const period=()=>q?months.slice(q*3-3,q*3):months;
 const title=()=>`M&M통운㈜ ${y}년 월별 손익실적표(${units[u]}) · ${mode==='plan'?annual.label():modes[mode]}`+(uploaded()&&mode==='actual'?' · '+uploaded().sourceLabel:'');
 const sim=brandView(get('#pf-brand'),{account:user.id,rpc:workspaceRpc,allowed,actual:ms=>sheet(book,2026,'actual',37,ms),cloud:()=>!!ledger,ledger:()=>book[2026]?.actual,division:()=>readFinanceSheet('division'),refresh:()=>readLedger(false),notice:()=>sourceInfo});
 const budget=expenseView(get('#pf-expense'),{allowed,rpc:workspaceRpc,owner:user.financeOwner===true,ledger:id=>!ledger&&sourceInfo.includes('조회 중')?null:months.map(m=>sheet(book,2026,'actual',id,[m])),origin:()=>ledger?'2026 구글시트':'2026 브라우저 원장',brand:sim.bridge,applyExpense:rule=>{sim.applyExpense(rule);show('brand');}});
 let comparison=tab==='compare',meeting=false,generation=0,deck=null;
 const renderMeeting=meetingPreview(get('#pf-meeting'));
 const masked=()=>root.classList.contains('pf-masked');
 const mtSource=get('#mt-source'),mtInfo=get('#mt-info');
 const mtMethod=get('#mt-method'),rounding={book:'table',simulation:'source'};
 mtMethod.onchange=()=>{rounding[meetingPlan()?'simulation':'book']=mtMethod.value;};
 let livePlan=null,savedPlan=null,importVersion=0;
 const mtIljin=get('#mt-iljin');
 // A preview change never rewrites job allocations, the registered plan or the other snapshot.
 mtIljin.onchange=()=>{
  const plan=meetingPlan();
  if(!plan||!allowed()||masked())return;
  plan.displayIljin=+mtIljin.value;generation++;draw();
 };
 const meetingPlan=()=>!meeting?null:mtSource.value==='live'?livePlan:mtSource.value==='saved'?savedPlan:null;
 const setQuarter=value=>{q=value;get('#quarter').value=String(q);};
 mtSource.onchange=()=>{
  generation++;importVersion++;msg('');setQuarter(0);draw();
 };
 get('#mt-open').onclick=()=>{if(allowed()&&!masked()&&meeting)get('#mt-file').click();};
 get('#mt-file').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';
  if(!file||!allowed()||masked()||!meeting)return;
  const request=++importVersion;
  try{
   if(!/\.xlsx$/i.test(file.name)||file.size>5*1024*1024)throw Error('5MB 이하의 연간 비교표 엑셀을 선택하세요.');
   const bytes=await file.arrayBuffer();
   if(request!==importVersion||!root.isConnected||!allowed()||masked()||!meeting)return;
   const X=globalThis.XLSX;
   const plan=readComparison(X.read(bytes,{type:'array',cellHTML:false,bookVBA:false,sheets:['매출·손익 기준표','월별 및 분기별','부서별 월 손익']}),X);
   savedPlan=plan;mtSource.querySelector('[value=saved]').disabled=false;
   mtSource.value='saved';get('#mt-unit').value='-1';setQuarter(0);generation++;msg('');draw();
  }catch(err){msg('비교표 열기 실패 · '+err.message+' 기존 화면은 유지됩니다.');}
 };
 const annual=annualPanel(get('#pf-annual'),{
  rpc:workspaceRpc,allowed,owner:user.financeOwner===true,alive:()=>!masked(),choice:get('#pf-plan-choice'),
  changed(year){
   generation++;
   if(year){y=year;get('#year').value=y;q=0;get('#quarter').value='0';}
   draw();
  }
 });
 const usePlan=()=>mode==='plan'&&(annual.active()||annual.blocked());
 function reportView(){
  const source={...book};
  for(const year of [y,y-1]){
   if(year<2020||year===2026||year===y&&local)continue;
   if(journals[year]||failed||loading)source[year]={...book[year],actual:journals[year]?.ledger||{},journal:!!journals[year]&&!journals[year].statement,statement:!!journals[year]?.statement,statementSource:journals[year]?.sourceLabel};
  }
  const v=monthlyView(source,y,get('#pf-estimate').checked&&mode==='actual');
  const plan=annual.data(+get('#iljin').value);
  v.book[y].planLabel=annual.label();
  if(plan)v.book[y].plan=plan;
  else if(annual.blocked())delete v.book[y].plan;
  return v;
 }
 function show(page){
  importVersion++;
  const fromBrand=!get('#pf-brand').hidden,fromExpense=!get('#pf-expense').hidden;
  if(page==='meeting'&&allowed()&&!masked()){
   livePlan=sim.meeting();
   mtSource.querySelector('[value=live]').disabled=!livePlan;
   if(fromBrand||fromExpense&&livePlan){
    mtSource.value=livePlan?'live':'book';
    if(livePlan){
     const p=+get('#br-period').value;
     setQuarter(p<=4?p:Math.ceil((p-4)/3));get('#mt-unit').value='-1';
    }
   }else if(!meetingPlan()&&mtSource.value==='live'&&!livePlan)mtSource.value='book';
   msg('');
  }
  if(page==='compare'||page==='ledger'||page==='meeting'){
   meeting=page==='meeting';
   if(meeting&&mode==='plan'){mode='actual';get('#mode').value=mode;}
   comparison=page==='compare';
   if(comparison){mode='actual';get('#mode').value=mode;}
   page='ledger';generation++;draw();
  }
  for(const [button,panel] of [['main','ledger'],['sim','brand'],['cost','expense']]){
   get('#pf-'+panel).hidden=page!==panel;
   get('#pf-'+button).setAttribute('aria-pressed',String(page===panel));
  }
  get('#pf-compare').setAttribute('aria-pressed',String(page==='ledger'&&comparison));
  get('#pf-main').setAttribute('aria-pressed',String(page==='ledger'&&!comparison&&!meeting));
  get('#pf-meet').setAttribute('aria-pressed',String(page==='ledger'&&meeting));
  root.classList.toggle('mt-active',page==='ledger'&&meeting);
  get('#pf-print').textContent=page==='ledger'&&meeting?'회의자료 인쇄 / PDF':'보고서 인쇄';
  if(page==='brand')sim.open(fromExpense?budget.selection():null);
  if(page==='expense')budget.open(fromBrand);
 }
 get('#br-meeting').onclick=get('#pf-meet').onclick=()=>{if(allowed()&&!masked())show('meeting');};
 get('#pf-compare').onclick=()=>show('compare');
 get('#pf-main').onclick=()=>show('ledger');get('#pf-sim').onclick=()=>show('brand');
 get('#br-op').onclick=get('#pf-cost').onclick=()=>show('expense');
 get('#pf-focus').onclick=e=>{
  const on=root.classList.toggle('pf-focus');
  e.currentTarget.setAttribute('aria-pressed',String(on));e.currentTarget.textContent=on?'설정 보이기':'설정 숨기기';
 };
 get('#pf-mask').onclick=e=>{
  if(!allowed())return;
  const masked=root.classList.toggle('pf-masked');
  get('#pf-private').hidden=!masked;
  e.currentTarget.setAttribute('aria-pressed',String(masked));
  e.currentTarget.textContent=masked?'화면 다시 보기':'화면 가리기';
  for(const btn of root.querySelectorAll('.pf-nav button:not(#pf-mask)'))btn.disabled=masked;
 };
 get('#pf-print').onclick=()=>{if(allowed()&&!masked()&&(!root.classList.contains('mt-active')||deck))window.print();};
 function save(edit){
  if(usePlan()){msg("등록 계획은 업로드 메뉴에서 변경하세요.");draw();return;}
  if(cloudActual()){msg('서버 실적은 읽기 전용입니다.');return;}
  ticket++;get('#google-read').disabled=false;
  if(!ledger)info('브라우저 원장');
  try{
   if(!allowed()||localStorage.getItem(key)!==raw)throw Error('권한 또는 저장 내용이 변경됐습니다. 새로고침하세요.');
   const next=JSON.parse(raw||'{}');
   edit((next[y]??={})[mode]??={});
   const json=JSON.stringify(next);localStorage.setItem(key,json);raw=json;book=next;if(ledger)(book[2026]??={}).actual=ledger;sim.update();budget.refresh();msg('이 브라우저에 저장됨');
  }catch(e){msg('저장 실패 · '+e.message);}
  draw();
 }
 function draw(){
  const planned=meetingPlan();
  mtMethod.value=rounding[planned?'simulation':'book'];
  get('#mt-sources').hidden=!meeting;
  get('#pf-meeting').hidden=!meeting;
  get('#mt-registered').hidden=!!planned;
  mtIljin.parentElement.hidden=!planned||!!(planned.legacy&&q);
  get('#year').hidden=!!planned;
  get('#google-read').hidden=!!planned;
  get('.pf-admin').hidden=!!planned;
  get('#excel').textContent=planned?'회의자료 엑셀':'연간 엑셀';
  mtInfo.textContent=planned?(planned.legacy?'기존 비교표 · 부서별 연간, 사업부 전체 분기만 제공':'2027년 시뮬레이션 · 등록 계획과 별도'):'시뮬레이션 탭에서 2027년 계획을 열거나 연간 비교표를 선택하세요.';
  if(planned){
   for(const id of ['pf-annual','unit','mode','journal-open','pf-comparison','pf-statement','pf-trend','pf-q-toggle','pf-est-toggle'])get('#'+id).hidden=true;
   for(const id of ['pf-short','pf-zero'])get('#'+id).parentElement.hidden=true;
   get('#mt-method').parentElement.hidden=false;
   get('#mt-unit').hidden=false;
   if(planned.legacy&&q&&+get('#mt-unit').value!==37)get('#mt-unit').value='37';
   get('#mt-unit').disabled=!!planned.legacy&&!!q;
   mtIljin.value=String(planned.displayIljin??planned.iljin??-1);
   deck=simulationDeck(planned,q,+get('#mt-unit').value,get('#mt-method').value,+mtIljin.value);
   get('#excel').hidden=false;get('#excel').disabled=false;
   get('#slides').disabled=false;get('#slides').classList.add('primary');
   get('#slides').textContent='PPTX 다운로드 · '+deck.pages.length+'장';
   get('#slides').title='화면의 2027년 사업계획 시뮬레이션을 저장합니다.';
   renderMeeting(deck,planned.origin+' · 2027년 사업계획 · 반영된 판관비 기준');
   return;
  }
  get('#mt-unit').disabled=false;
  if(requested!==y)readJournals();
  chooseBasis();
  get('#google-read').textContent=y===2026?'구글시트 새로고침':'실적 새로고침';
  get('#year').disabled=annual.busy();get('#iljin').disabled=annual.busy();
  get('#pf-annual').hidden=!comparison&&mode!=='plan'&&!annual.blocked();
  get('#mt-method').parentElement.hidden=!meeting;
  get('#mt-unit').hidden=!meeting;get('#unit').hidden=meeting;
  get('#mode').querySelector('[value=plan]').hidden=meeting;
  get('#journal-open').hidden=meeting||!canOpenPage(user.role,'division-results');
  get('#pf-comparison').hidden=!comparison;get('#pf-statement').hidden=comparison||meeting;
  get('#pf-trend').hidden=!comparison;
  for(const k of ['#pf-short','#pf-zero'])get(k).parentElement.hidden=comparison||meeting;
  get('#mode').hidden=comparison;
  get('#pf-q-toggle').hidden=meeting||comparison||!!q;
  get('#pf-est-toggle').hidden=mode!=='actual';
  get('#file').disabled=cloudActual()||usePlan()||comparison;
  get('#excel').hidden=comparison||meeting;
  get('#excel').disabled=mode==='actual'&&y!==2026&&!local&&(loading||failed)||mode==='plan'&&annual.blocked();
  get('#slides').disabled=loading||failed||annual.blocked()||get('#google-read').disabled&&y===2026;
  deck=null;
  get('#slides').classList.toggle('primary',meeting);
  if(meeting){
   const status=failed?'전표 실적 조회 실패 · 실적 새로고침 후 다시 확인하세요.':annual.blocked()?annual.label():'손익 자료를 불러오고 있습니다…';
   if(!get('#slides').disabled){
    const v=reportView();
    deck=meetingDeck(v.book,y,mode,q,+get('#iljin').value,v.projected,+get('#mt-unit').value,get('#mt-method').value);
   }
   get('#slides').textContent='PPTX 다운로드'+(deck?' · '+deck.pages.length+'장':'');
   get('#slides').title='미리보기와 같은 부서 및 기간을 저장합니다.';
   const note=[annual.label(),mode==='forecast'?'예상 실적':actualSource(),deck?.pages.flat().some(t=>t.key===40)&&get('#iljin').value==='-1'?'일진 실적 미연결':''].filter(Boolean).join(' · ');
   renderMeeting(deck,deck?note:status);
   return;
  }
  get('#slides').title=annual.blocked()?'등록 계획을 먼저 확인하세요.':'선택 연도의 계획 대비 실적 또는 예상 실적';
  const v=reportView(),p=period(),est=v.projected.filter(m=>p.includes(m));
  const rollup=!q&&get('#pf-quarters').checked;
  const spans=rollup?quarters:p.map(m=>[m]);
  const cols=[sheet(v.book,y,mode,u,p),...spans.map(ms=>sheet(v.book,y,mode,u,ms))];
  const planLabel=annual.label();
  get('#slides').textContent='회의자료 PPTX'+(annual.active()?' · '+annual.label():'');

  if(comparison){
   get('#reset').hidden=true;
   const source=actualSource()+' · '+planLabel;
   renderComparison(get('#pf-comparison'),v.book,y,u,p,v.projected,source,get('#pf-metric').value);
   return;
  }
  get('#pf-comparison').replaceChildren();
  const apply=get('#source button');if(apply)apply.disabled=cloudActual();

  get('#reset').hidden=usePlan()||cloudActual()||u!==37||!p.some(m=>[10,22].some(r=>book[y]?.[mode]?.[[37,m,r]]!=null));
  get('#reset').onclick=()=>save(a=>{for(const m of p)for(const r of [10,22])delete a[[37,m,r]];});
  get('#ledger-info').textContent=(mode==='plan'?planLabel:mode==='actual'?actualSource():'브라우저 저장 · 입력분 합산')+(est.length?'　/　'+est.join('·')+'월 추정 포함 · 직전 2개월 평균':'');
  const a=cols[0],source=mode==='plan'?planLabel:mode==='actual'&&y!==2026?actualSource():cloudActual()?'구글시트':'브라우저 원장';
  const summary=get('#pf-short').checked,hideZero=get('#pf-zero').checked;
  get('#pf-statement h3').textContent=y+'년 '+(q?q+'분기 ':'')+({actual:rollup?'분기별 손익실적표':'월별 손익실적표',plan:'사업계획 손익표',forecast:'예상 손익표'})[mode]+(est.length?' · 추정 포함':'');
  get('#pf-unit').textContent=units[u];
  get('#pf-origin').textContent=source+' · 공급가 기준 · 단위 원';
  get('#pf-legend').textContent=[summary?'주요 항목':'전체 항목',hideZero?'0원·공란 제외':'— 미입력'].join('  /  ');
  get('#pf-kpi').innerHTML=[[5,'매출액'],[34,'매출총이익'],[64,'영업이익'],[65,'영업이익률']].map(([r,name])=>`<div>${name}<strong class="${a[r]<0?'pf-minus':''}">${fmt(a[r],r)}</strong></div>`).join('');
  const adjustments=Object.entries(v.book[y]?.[mode]||{}).flatMap(([k,v])=>{
   const [type,m,id,r]=k.split(',');
   return type==='delta'&&+id===u&&p.includes(+m)&&Number.isFinite(v)&&Math.round(v)!==0?[[+m,r,v]]:[];
  }).sort((a,b)=>a[0]-b[0]);
  get('#pf-deltas').hidden=!adjustments.length;
  get('#pf-deltas summary').textContent=(uploaded()&&mode==='actual'?'지사 공통 전표 ':'원본 분류 조정 ')+adjustments.length+'건 반영　·　순증감 '+fmt(sum(adjustments.map(x=>x[2])))+'원';
  get('#pf-deltas div').innerHTML='<table><thead><tr><th>월</th><th>항목</th><th>반영액 (원)</th></tr></thead><tbody>'+adjustments.map(([m,r,v])=>`<tr><th>${m}월</th><td>${esc(labels[r].trim())}</td><td>${v>0?'+':''}${fmt(v)}</td></tr>`).join('')+'</tbody></table>';

  get('.grid').innerHTML='<table><thead><tr><th>항목</th><th>누계</th>'+spans.map((ms,i)=>'<th>'+ (rollup?(i+1)+'분기':ms[0]+'월')+(ms.some(m=>est.includes(m))?' 추정 포함':rollup&&mode==='actual'&&ms.some(m=>sheet(v.book,y,mode,u,[m])[5]==null)?' 일부':'')+'</th>').join('')+'</tr></thead><tbody>'+
   labels.slice(5).map((label,i)=>{
    const r=i+5;
    if(summary&&!totals.includes(r)&&![10,22,37].includes(r)||hideZero&&!cols.slice(1).some(a=>a[r]!=null&&a[r]!==0))return '';
    return '<tr class="'+(totals.includes(r)?'total':'')+'"><th>'+esc(label)+'</th>'+cols.map((a,j)=>{
     const m=spans[j-1]?.[0],k=[u,m,r],estCol=j&&spans[j-1].some(n=>est.includes(n));
     return (estCol?'<td class="ap-est">':'<td>')+(j&&!rollup&&!estCol&&!cloudActual()&&!usePlan()&&!groups[u]&&detail.includes(r)?`<input aria-label="${p[j-1]}월 ${esc(label)}" data-key="${k}" value="${a[r]??''}"><span class="pf-print-num">${fmt(a[r],r)}</span>`:(j&&!rollup&&!usePlan()&&!cloudActual()&&u===37&&book[y]?.[mode]?.[[37,p[j-1],r]]!=null?'● ':'')+fmt(a[r],r))+'</td>';
    }).join('')+'</tr>';
   }).join('')+'</tbody></table>';
 }
 get('.grid').onchange=e=>{
  const k=e.target.dataset.key,v=e.target.value.replaceAll(',','').trim();
  if(!k)return;
  if(v&&!/^-?\d+$/.test(v)||v&&!Number.isSafeInteger(Number(v))){msg('원 단위 정수를 입력하세요.');draw();return;}
  save(a=>{if(v)a[k]=Number(v);else delete a[k];});
 };
 get('#iljin').onchange=()=>{generation++;draw();};
 get('header').onchange=()=>{
  const oldYear=y;
  y=+get('#year').value;u=+get('#unit').value;q=+get('#quarter').value;mode=get('#mode').value;
  generation++;get('#source').replaceChildren();msg('');if(oldYear!==y)annual.load(y);else draw();
 };
 function switchBook(source,notice){
  generation++;ledger=source;
  book=JSON.parse(raw||'{}');
  if(ledger)(book[2026]??={}).actual=ledger;
  get('#source').replaceChildren();
  msg('');info(notice);draw();sim.update();budget.refresh();
 }
 async function readLedger(selectYear){
  if(!online||!allowed()||annual.busy())return;
  const version=++ticket;
  get('#google-read').disabled=true;info('구글시트 조회 중…');sim.update();draw();
  try{
   const r=await readFinanceSheet('ledger');
   if(version!==ticket||!root.isConnected||!allowed())return;
   if(!r?.data||!Object.keys(r.data).length)throw Error('손익원장26을 확인하세요.');
   if(selectYear&&y!==2026&&!annual.busy()){y=2026;mode='actual';get('#year').value=y;get('#mode').value=mode;annual.load(y);}
   sim.source(r.brandPlan);
   switchBook(r.data,'구글시트 · '+r.notice+' · '+new Date(r.readAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}));
  }catch(e){
   if(version===ticket&&root.isConnected){info('조회 실패 · '+e.message+(ledger?' · 이전 구글시트 조회본 유지':' · 브라우저 원장 표시'));sim.fail();budget.refresh();}
  }finally{if(version===ticket){get('#google-read').disabled=false;draw();}}
 }
 get('#google-read').onclick=()=>{readJournals();draw();if(y===2026)readLedger(true);};
 get('#local-view').onclick=()=>{if(y!==2026){local=true;generation++;draw();return;}ticket++;get('#google-read').disabled=false;switchBook(null,'브라우저 원장 · 기존 입력 자료');};
 get('#file').onchange=async e=>{
  const file=e.target.files[0],ticket=generation;e.target.value='';if(!file)return;
  try{
   const bytes=await file.arrayBuffer();if(ticket!==generation||!root.isConnected)return;
   const wb=globalThis.XLSX.read(bytes,{type:'array'}),p=period(),data=importSheet(wb,p[0],p.at(-1));
   if(!Object.keys(data).length)throw Error('입력할 금액이 없습니다.');
   if(confirm(file.name+' → '+y+'년 '+modes[mode]+' '+p[0]+'~'+p.at(-1)+'월 전 부문을 교체할까요?'))save(a=>{
    for(const k of Object.keys(a))if(p.includes(+k.split(',')[1]))delete a[k];
    Object.assign(a,data);
   });
  }catch(err){msg(err.message);}
 };
 for(const [id,ext] of [['excel','xlsx'],['slides','pptx']])get('#'+id).onclick=async()=>{
  try{
   const ticket=generation;
   const planned=meetingPlan();
   if(planned){
    if(!allowed()||masked()||!deck||!root.isConnected||get('#pf-ledger').hidden)return;
    const output=deck,name='2027년 '+(q?q+'분기':'연간')+' 사업계획 시뮬레이션 회의자료 · '+output.scope;
    if(ext==='xlsx'){
     const X=globalThis.XLSX;
     X.writeFile(meetingWorkbook(planned,output,q,X),name+'.xlsx',{compression:true});
    }else{
     const bytes=await report('pptx',null,2027,'plan',u,q,name,-1,[],output);
     if(!allowed()||masked()||ticket!==generation||!root.isConnected||get('#pf-ledger').hidden||deck!==output)return;
     const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.presentationml.presentation'}));
     a.download=name+'.pptx';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    }
    return;
   }
   if(!allowed()||masked()||annual.blocked()&&(ext==='pptx'||mode==='plan')||meeting&&!deck)return;
   const out=ext==='pptx'&&mode==='plan'?'actual':mode;
   const v=reportView(),est=v.projected.filter(m=>ext==='xlsx'||!q||m<=q*3);
   const basis=est.length?' · '+est.join('·')+'월 추정(직전 2개월 평균)':'';
   if(ext==='pptx'&&!meeting&&!confirm('전 부문 '+(q?q+'분기':'연간')+' '+annual.label()+' 대비 '+modes[out]+basis+' 비교표를 생성합니다. 미입력은 — 로 표시합니다. 보세운송-일진 실적은 '+get('#iljin').selectedOptions[0].textContent+' 기준입니다. 계속할까요?'))return;
   const output=ext==='pptx'?(meeting?deck:meetingDeck(v.book,y,out,q,+get('#iljin').value,est,-1,get('#mt-method').value)):null;
   const bytes=await report(ext,v.book,y,out,u,q,title()+basis,+get('#iljin').value,est,output);
   if(!allowed()||masked()||ticket!==generation||!root.isConnected)return;
   const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([bytes]));
   a.download=(meeting?deck.scope+' ':'')+(ext==='xlsx'?title():y+'년 '+(q?q+'분기':'연간')+' '+annual.label()+' 대비 '+modes[out]+'회의'+(output.method==='table'?' · 표시액 계산':' · 원금액 반올림')+(basisYear?' · '+basisYear+' '+journals[basisYear].sourceLabel:''))+basis+'.'+ext;
   a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }catch(e){msg(e.message);}
 };
 annual.load(y);
 if(online)readLedger(false);
 if(tab==='brand'||tab==='expense'||tab==='meeting'||comparison)show(tab);
 get('#load').onclick=async()=>{
  if(!allowed()||!user.financeOwner)return;
  const ticket=++generation,box=get('#source');box.textContent='조회 중…';
  try{
   const data=await loadSettlementData(),rows=[];
   for(const m of period()){
    if(!root.isConnected||generation!==ticket||!allowed())return;
    const month=y+'-'+String(m).padStart(2,'0');
    const entries=calculateSettlement(state.dispatch.filter(d=>d.date?.startsWith(month)),data.rates,data.settlements,state.assignments,state.products);
    const good=entries.filter(e=>!e.quantityIssue&&!e.issues.length);
    const closed=data.closings.find(c=>c.month===month&&c.status==='closed');
    const history=online?await workspaceRpc('tms_billing_history',{p_from:month+'-01',p_to:new Date(Date.UTC(y,m,0)).toISOString().slice(0,10)}):null;
    const pair=['sale','purchase'].map(side=>online?sum(history.filter(h=>h.side===side).map(h=>{
     if(h.amount==null||!Number.isFinite(+h.amount))throw Error('마감 공급가 확인 필요');
     return +h.amount;
    })):sum((closed?.entries||[]).map(e=>e[side]?.amount)));
    rows.push({m,pair,guess:['sale','purchase'].map(side=>sum(good.map(e=>e[side].amount))),held:entries.length-good.length});
   }
   if(ticket!==generation||!root.isConnected||!allowed())return;
   box.innerHTML='<div class="scroll-x"><table><tr><th>월</th><th>마감 매출</th><th>마감 매입</th><th>배차 매출</th><th>배차 매입</th><th>제외 건수</th></tr>'+rows.map(x=>'<tr><th>'+x.m+'월</th>'+[...x.pair,...x.guess,x.held].map(v=>'<td>'+fmt(v)+'</td>').join('')+'</tr>').join('')+'</table></div>'+
    (cloudActual()?'서버 실적은 대조만 가능합니다.':u===37&&mode!=='plan'?'<button>전체 '+(mode==='actual'?'마감':'배차')+' 금액을 '+modes[mode]+'에 반영</button>':'운송사업부 계의 실적 또는 예상 실적에서 반영 가능합니다.');
   if(box.querySelector('button'))box.querySelector('button').onclick=()=>{
    if(!confirm('조회된 전체 금액으로 운송료 수입과 판매직접운송비 총계를 대체합니다. 세부 부문 합계보다 우선하며, 공란은 유지합니다. 계속할까요?'))return;
    save(a=>rows.forEach(x=>(mode==='actual'?x.pair:x.guess).forEach((v,i)=>{if(v!=null)a[[37,x.m,i?22:10]]=v;})));
   };
  }catch(e){if(ticket===generation)box.textContent='조회 실패 · '+e.message;}
 };
}
