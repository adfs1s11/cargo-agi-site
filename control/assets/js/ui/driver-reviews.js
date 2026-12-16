import {driverWindow,sameDriverSource} from './driver-review-period.js';
import {openDriverTransport} from './driver-transport.js';
import {directoryDrivers} from '../core/driver-directory.js';
import {state} from '../core/data.js';
import {reviewPeriod,shiftReviewPeriod,REVIEW_FIELDS,REVIEW_LEVELS} from '../core/driver-review.js';
import {sharedCall,sharedOnlineMode} from '../core/shared-auth.js';
import {reviewSourceBasis} from '../core/cloud.js';
import {openModal,esc,nf,todayStr,confirmBox,exportXlsx} from '../core/utils.js';
const statusText={draft:'초안',confirmed:'확정',held:'보류'},val=n=>n==null?'확인 불가':nf(n),basisText='운영 배차·확정 편성 기준 / 배정 실적이며 운송 완료 실적과 구분합니다.';
export function openDriverReviews(driverId=''){
 let period=reviewPeriod('month',todayStr()),reviews=[],report,previous,basis,dirty=false,tab='current',last=null,activeDriver=driverId,roster=state.drivers,request;
 const latest=id=>reviews.filter(r=>r.driverId===id&&r.period.type===period.type&&r.period.from===period.from).sort((a,b)=>b.version-a.version)[0];
 const overdue=r=>r?.manual?.followupState==='진행 중'&&r.manual.followupDate&&r.manual.followupDate<todayStr();
 openModal({title:'기사 실적·정기 평가',sub:'기사 등록정보 연결 · 월간 / 분기 / 연간',size:'wide',body:`<div class="toolbar layout-flex-wrap-wrap-4d69a7"><select class="select" id="dr-type"><option value="month">월간</option><option value="quarter">분기</option><option value="year">연간</option></select><label class="small">기준일 <input class="input" type="date" id="dr-date" value="${period.from}"></label><select class="select" id="dr-driver" aria-label="평가 기사"><option value="">전체 기사 · 평가 현황</option>${directoryDrivers(state.drivers).map(d=>`<option value="${esc(d.id)}" ${d.id===driverId?'selected':''}>${esc(d.name)} · ${esc(d.vehicleNo||'차량 미등록')}</option>`).join('')}</select><button class="btn btn-ghost" id="dr-query">조회</button></div><div class="toolbar layout-flex-wrap-wrap-4d69a7"><button class="btn btn-sm btn-ghost" id="dr-prev">이전 기간</button><b id="dr-period"></b><button class="btn btn-sm btn-ghost" id="dr-next">다음 기간</button><button class="btn btn-sm btn-primary" id="dr-transport">기간별 운송 현황</button><button class="btn btn-sm btn-ghost" id="dr-export">실적 내보내기</button><button class="btn btn-sm btn-ghost" id="dr-history">평가 이력</button></div><p class="small muted">${basisText} 자료 누락을 감점하지 않으며, 장비·구간·운행조건이 다른 기사 간 자동 순위·종합 등급은 만들지 않습니다. 기존 배차엔진의 등급·숙련도도 자동 변경하지 않습니다.</p><span id="dr-info" class="small muted" role="status"></span><button id="dr-reload" class="btn btn-sm btn-ghost" hidden>평가 이력 다시 조회</button><div id="dr-message" class="small" role="status"></div><div id="dr-content" data-ui-layout="layout-margin-top-14px-c53ea1">평가 내역 확인 중…</div>`,foot:'<button class="btn btn-ghost" data-close>닫기</button>',onClose:()=>request?.abort(),onMount(el,close){
  const protectClose=async e=>{if(!dirty||!el.isConnected||el.parentElement.lastElementChild!==el)return;if((e.type==='keydown'&&e.key==='Escape'&&!e.isComposing&&e.keyCode!==229)||(e.type==='click'&&(e.target===el||e.target.closest('[data-close]')))){e.preventDefault();e.stopImmediatePropagation();if(await confirmBox('저장하지 않은 평가 의견이 있습니다. 닫을까요?',{title:'미저장 평가',ok:'닫기'})){dirty=false;close();}}};el.addEventListener('click',protectClose,true);el.addEventListener('keydown',protectClose,true);
  const $=id=>el.querySelector('#'+id),tell=t=>{$('dr-message').textContent=t;},metrics=()=>report.byDriver.get($('dr-driver').value);
  let source,listState='pending',listError='',saving=false;
  const current=c=>c===request&&!c.signal.aborted&&el.isConnected;
  function refreshControls(){
    const viewOnly=!basis||listState!=='ready'||saving;
    $('dr-history').disabled=listState!=='ready'||saving;
    $('dr-export').disabled=!report;
    $('dr-transport').disabled=!report;
    $('dr-info').textContent=listState==='pending'?'기존 평가 이력 확인 중…':listError||
      (report&&!basis?'평가 저장 전 원장 동기화가 필요합니다. 현재는 실적 조회만 가능합니다.':'');
    $('dr-reload').hidden=listState!=='failed';
    el.querySelectorAll('#dr-content input,#dr-content textarea,#dr-content [data-level],#dr-followstate,[data-save]').forEach(x=>x.disabled=viewOnly);
    for(const key of ['dr-driver','dr-query','dr-prev','dr-next','dr-date','dr-type'])$(key).disabled=saving;
  }
  async function readList(){
    listState='pending';listError='';refreshControls();
    try{
      if(!sharedOnlineMode())throw Error();
      const data=await sharedCall('driver.reviews.list');
      if(!Array.isArray(data?.reviews))throw Error();
      reviews=data.reviews;listState='ready';
    }catch{
      listState='failed';listError='평가 이력 조회 불가 · 운송 실적은 확인할 수 있습니다.';
    }
    if(!el.isConnected)return;
    if(report&&!dirty)show();
    refreshControls();
  }
  async function calculate(){
    request?.abort();
    const c=request=new AbortController();
    tab='current';dirty=false;report=previous=basis=source=null;
    $('dr-period').textContent=`${period.label} (${period.from} ~ ${period.to})${period.to>=todayStr()?' · 진행 중':''}`;
    $('dr-content').textContent='선택한 기간의 실적을 조회하고 있습니다…';
    tell('');refreshControls();
    try{
      const result=await driverWindow(period,c.signal,t=>{if(current(c))tell(t);});
      if(!current(c))return;
      const selected=$('dr-driver').value||activeDriver;
      const drivers=directoryDrivers(result.drivers).sort((a,b)=>a.name.localeCompare(b.name,'ko'));
      $('dr-driver').innerHTML='<option value="">전체 기사 · 평가 현황</option>'+drivers.map(d=>`<option value="${esc(d.id)}">${esc([d.name,d.company,d.vehicleNo||'차량 미등록'].filter(Boolean).join(' · '))}</option>`).join('');
      if(selected&&!result.report.byDriver.has(selected)){
        activeDriver='';
        throw Error('명부가 변경되었습니다. 기사를 다시 선택하고 조회하세요.');
      }
      $('dr-driver').value=selected;
      report=result.report;source=result.source;roster=result.drivers;
      try{
        const b=reviewSourceBasis();
        if(!source||sameDriverSource(b,source))basis=b;
      }catch{basis=null;}
      tell('');show();refreshControls();
    }catch(e){
      if(!current(c))return;
      report=null;refreshControls();
      tell(e.message||'실적 조회가 지연됐습니다.');
      $('dr-content').innerHTML='<button class="btn btn-ghost" id="dr-retry">실적 다시 조회</button>';
      $('dr-retry').onclick=calculate;
    }
  }
  function transport(){
    if(report)openDriverTransport($('dr-driver').value,period,{report,drivers:roster});
  }
  async function comparePeriod(){
    const c=request,button=$('dr-compare');
    button.disabled=true;button.textContent='직전 기간 조회 중…';
    try{
      const result=await driverWindow(shiftReviewPeriod(period,-1),c.signal,()=>{});
      if(!current(c))return;
      if(!sameDriverSource(result.source,source))throw Error('원장이 변경되었습니다. 현재 기간을 다시 조회한 뒤 비교하세요.');
      previous=result.report;
      if($('dr-table'))drawTable();
    }catch(e){
      if(current(c))tell(e.message||'직전 기간을 조회하지 못했습니다.');
    }finally{
      if(button.isConnected){button.disabled=false;button.textContent='직전 기간 비교';}
    }
  }
  function drawTable(){
    const m=metrics(),old=previous?.byDriver.get(m.driverId);
    const counts=[['운송 대수',m.units,old?.units,'대'],['운행일',m.days,old?.days,'일'],['기록상 회전',m.trips,old?.trips,'회'],['일 평균',m.avgPerDay,old?.avgPerDay,'대'],['회전당 적재',m.avgPerTrip,old?.avgPerTrip,'대'],['확인 적재율',m.utilization,old?.utilization,'%']];
    $('dr-table').innerHTML=`<table class="data"><thead><tr><th>지표</th><th>${esc(period.label)}</th>${previous?'<th>'+esc(previous.period.label)+'</th><th>증감</th>':''}</tr></thead><tbody>${counts.map(([n,v,p,u])=>`<tr><td>${n}</td><td>${val(v)}${v==null?'':u}</td>${previous?`<td>${val(p)}${p==null?'':u}</td><td>${v==null||p==null?'-':(v-p>0?'+':'')+Math.round((v-p)*100)/100}</td>`:''}</tr>`).join('')}</tbody></table>`;
    $('dr-compare').hidden=!!previous;
  }
  function show(){if(!report)return;dirty=false;last=null;const id=$('dr-driver').value;activeDriver=id;$('dr-history').textContent=tab==='history'?'실적·평가로 돌아가기':'평가 이력';if(tab==='history'){history();return;}if(!id){overview();return;}const m=metrics();last=latest(id);const manual=last?.manual||{};
   $('dr-content').innerHTML=`<h3>${esc(m.name)} · ${esc(m.vehicleNo||'차량 미등록')}</h3><button class="btn btn-sm btn-ghost" id="dr-compare">직전 기간 비교</button><div class="scroll-x" id="dr-table"></div><p class="small">거래처: ${esc(m.customers.join(' / ')||'-')}<br>브랜드: ${esc(m.brands.join(' / ')||'-')}<br>등록 사고·클레임: ${m.incidents}건 · 회전 미확인: ${m.unknownTurns}행 · 상충/자료 보류: ${m.held}행 · 적재 한도 확인 편성: ${m.capacityTrips}회</p><p class="small muted">적재율은 당시 적재 한도가 보관된 확정 편성만 계산합니다. 현재 장비 적재량을 과거 운송에 소급하지 않습니다. 운행일은 실제 배정 기록이 있는 날짜 수이며 출근율이 아닙니다.</p><button class="btn btn-sm btn-ghost" id="dr-orders">집계 대상 배차 검토</button><hr><h3>담당자 정기 평가 ${listState!=='ready'?'· 이력 미확인':last?`· 최근 v${last.version} ${statusText[last.status]}`:'· 미작성'}</h3><p class="small muted">평가자 이름을 직접 입력하세요. 매 저장은 새 이력으로 남습니다.</p><div class="form-grid"><label>평가자<input class="input" id="dr-reviewer" maxlength="100" value="${esc(manual.reviewer||'')}"></label>${Object.entries(REVIEW_FIELDS).map(([k,n])=>`<label>${n}<select class="select" data-level="${k}">${REVIEW_LEVELS.map(v=>`<option ${v===(manual.levels?.[k]||'미평가')?'selected':''}>${v}</option>`).join('')}</select></label>`).join('')}<label class="full">종합 의견<textarea class="textarea" id="dr-comment" maxlength="2000">${esc(manual.comment||'')}</textarea></label><label class="full">개선사항·후속 조치<textarea class="textarea" id="dr-improvement" maxlength="2000">${esc(manual.improvement||'')}</textarea></label><label>후속 확인일<input type="date" class="input" id="dr-followdate" value="${esc(manual.followupDate||'')}"></label><label>후속 상태<select class="select" id="dr-followstate">${['해당 없음','진행 중','완료'].map(s=>`<option ${s===(manual.followupState||'해당 없음')?'selected':''}>${s}</option>`).join('')}</select></label><label class="full">보류 사유<input class="input" id="dr-hold" maxlength="2000" value="${esc(manual.holdReason||'')}"></label><label class="full">확정 평가 이후 개정 사유<input class="input" id="dr-reason" maxlength="2000" value="${esc(manual.revisionReason||'')}"></label></div><label class="check layout-margin-14px-0-526d1d"><input type="checkbox" id="dr-ack">실적·자료 보류·운송 조건과 평가 근거를 검토했습니다.</label><div class="row layout-gap-8px-19678f"><button class="btn btn-ghost" data-save="draft">초안 저장</button><button class="btn btn-ghost" data-save="held">평가 보류 저장</button><button class="btn btn-primary" data-save="confirmed">평가 확정</button></div><p class="small muted">종료되지 않은 기간과 운송 실적이 없는 기간, 상충 자료가 남은 평가는 확정할 수 없습니다. 이미 확정한 내용은 개정 사유와 함께 새 버전으로 저장합니다.</p>`;
   drawTable();$('dr-compare').onclick=comparePeriod;$('dr-orders').onclick=transport;refreshControls();
   $('dr-content').querySelectorAll('input,textarea,select').forEach(e=>e.oninput=()=>dirty=true);$('dr-content').querySelectorAll('[data-save]').forEach(b=>b.onclick=()=>save(b.dataset.save));
  }
  function overview(){const options=[['','전체'],['missing','미작성'],['draft','초안'],['held','보류'],['confirmed','확정'],['follow','후속 확인 지연']];$('dr-content').innerHTML=`<p class="small">유효 운송 ${nf(report.summary.units)}대 · 배정 ${nf(report.summary.assignedUnits)}대 · 배정 대기 ${nf(report.summary.pendingUnits)}대 · 자료 보류 ${nf(report.summary.heldRecords)}행 · 중복 제외 ${nf(report.summary.duplicateRecords)}행</p><label>진행 현황<select class="select" id="dr-filter">${options.map(([v,n])=>`<option value="${v}">${n}</option>`).join('')}</select></label><div class="scroll-x"><table class="data"><thead><tr><th>기사 / 차량</th><th>운송</th><th>운행일</th><th>회전</th><th>확인 필요</th><th>평가 상태</th><th></th></tr></thead><tbody id="dr-rows"></tbody></table></div>`;
   const rows=()=>{$('dr-rows').innerHTML=[...report.byDriver.values()].filter(m=>{const r=latest(m.driverId),f=$('dr-filter').value;return !f||(f==='missing'?!r:f==='follow'?overdue(r):r?.status===f);}).sort((a,b)=>a.name.localeCompare(b.name,'ko')).map(m=>{const r=latest(m.driverId);return `<tr><td>${esc(m.name)}<div class="small muted">${esc(m.vehicleNo)}</div></td><td>${nf(m.units)}대</td><td>${m.days}일</td><td>${m.trips}회</td><td>보류 ${m.held} / 회전 미확인 ${m.unknownTurns}</td><td>${listState!=='ready'?'이력 미확인':r?statusText[r.status]+' v'+r.version:'미작성'}${overdue(r)?'<div class="text-red">후속 확인 지연</div>':''}</td><td><button class="btn btn-sm btn-ghost" data-driver="${esc(m.driverId)}">실적·평가</button></td></tr>`;}).join('')||'<tr><td colspan="7">해당 기사가 없습니다.</td></tr>';$('dr-rows').querySelectorAll('[data-driver]').forEach(b=>b.onclick=()=>{$('dr-driver').value=b.dataset.driver;show();});};$('dr-filter').disabled=listState!=='ready';$('dr-filter').onchange=rows;rows();
  }
  function history(){const id=$('dr-driver').value,list=reviews.filter(r=>!id||r.driverId===id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));$('dr-content').innerHTML=`<h3>보관된 평가 이력 · ${list.length}건</h3><p class="small muted">현재 원본이 바뀌어도 당시 실적과 평가 의견은 유지됩니다.</p><div class="scroll-x"><table class="data"><thead><tr><th>기사</th><th>기간</th><th>버전 / 상태</th><th>평가자</th><th>저장일</th><th></th></tr></thead><tbody>${list.map(r=>`<tr><td>${esc(r.driverName)}</td><td>${esc(r.period.from)} ~ ${esc(r.period.to)}</td><td>v${r.version} ${statusText[r.status]}</td><td>${esc(r.manual.reviewer)}</td><td>${esc(new Date(r.createdAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}))}</td><td><button class="btn btn-sm btn-ghost" data-snapshot="${esc(r.id)}">저장본 보기</button></td></tr>`).join('')||'<tr><td colspan="6">저장된 평가가 없습니다.</td></tr>'}</tbody></table></div><div id="dr-snapshot"></div>`;$('dr-content').querySelectorAll('[data-snapshot]').forEach(b=>b.onclick=()=>{const r=reviews.find(x=>x.id===b.dataset.snapshot);$('dr-snapshot').innerHTML=`<div class="card card-pad layout-margin-top-12px-0ee7f6"><h3>${esc(r.driverName)} · v${r.version} ${statusText[r.status]}</h3><p>${esc(r.period.from)} ~ ${esc(r.period.to)} · 운송 ${nf(r.metrics.units)}대 / ${r.metrics.days}일 / ${r.metrics.trips}회</p><p>${Object.entries(REVIEW_FIELDS).map(([k,n])=>`${n}: ${esc(r.manual.levels[k])}`).join(' · ')}</p>${[['종합 의견',r.manual.comment],['개선사항',r.manual.improvement],['후속 확인',r.manual.followupDate+' '+r.manual.followupState],['보류 사유',r.manual.holdReason],['개정 사유',r.manual.revisionReason]].map(([n,v])=>`<p data-ui-layout="layout-white-space-pre-wrap-092af9"><b>${n}</b><br>${esc(v||'-')}</p>`).join('')}</div>`;});}
  async function save(status){if(saving)return;try{if(!sharedOnlineMode()||!basis||listState!=='ready'||!sameDriverSource(basis,reviewSourceBasis()))throw Error('공용 자료 동기화와 저장 완료 후 다시 조회하세요.');const m=metrics(),{orderIds,driverId,name,vehicleNo,...numbers}=m,manual={reviewer:$('dr-reviewer').value,comment:$('dr-comment').value,improvement:$('dr-improvement').value,followupDate:$('dr-followdate').value,followupState:$('dr-followstate').value,holdReason:$('dr-hold').value,revisionReason:$('dr-reason').value,levels:Object.fromEntries([...el.querySelectorAll('[data-level]')].map(e=>[e.dataset.level,e.value]))};if(status==='confirmed'&&!await confirmBox('현재 실적과 평가를 변경할 수 없는 이력으로 확정할까요?',{title:'정기 평가 확정',ok:'확정'}))return;saving=true;refreshControls();const saved=await sharedCall('driver.reviews.save',{driverId,period,status,manual,metrics:{...numbers,recordCount:orderIds.length},sourceBasis:basis,previousId:last?.id||'',acknowledged:$('dr-ack').checked});reviews.push(saved);tell(`${statusText[status]} v${saved.version} · 공용 원장 저장 완료`);show();}catch(e){tell(e.message);}finally{saving=false;refreshControls();}}
  async function change(fn){if(dirty&&!await confirmBox('저장하지 않은 평가 의견이 있습니다. 버리고 이동할까요?',{title:'기간·기사 변경',ok:'이동'}))return;try{fn();await calculate();}catch(e){tell(e.message);}}
  $('dr-query').onclick=()=>change(()=>{period=reviewPeriod($('dr-type').value,$('dr-date').value);});$('dr-prev').onclick=()=>change(()=>{period=shiftReviewPeriod(period,-1);$('dr-date').value=period.from;});$('dr-next').onclick=()=>change(()=>{period=shiftReviewPeriod(period,1);$('dr-date').value=period.from;});
  $('dr-driver').onchange=async()=>{if(dirty&&!await confirmBox('저장하지 않은 의견을 버리고 기사를 변경할까요?',{title:'기사 변경',ok:'변경'})){$('dr-driver').value=activeDriver;return;}activeDriver=$('dr-driver').value;show();};
  $('dr-history').onclick=async()=>{if(dirty&&!await confirmBox('저장하지 않은 의견을 버리고 이동할까요?',{title:'평가 이력',ok:'이동'}))return;tab=tab==='history'?'current':'history';$('dr-history').textContent=tab==='history'?'실적·평가로 돌아가기':'평가 이력';show();};
  $('dr-export').onclick=()=>{const selected=$('dr-driver').value,rows=[['기간','기사','차량','운송대수','운행일','회전','일평균','회전당적재','확인적재율','회전미확인행','보류행','등록사고클레임','평가상태']];for(const m of report.byDriver.values())if(!selected||m.driverId===selected)rows.push([period.label,m.name,m.vehicleNo,m.units,m.days,m.trips,m.avgPerDay??'',m.avgPerTrip??'',m.utilization??'',m.unknownTurns,m.held,m.incidents,listState!=='ready'?'이력 미확인':statusText[latest(m.driverId)?.status]||'미작성']);exportXlsx({'정기평가실적':rows},`M&M_기사실적_${period.from}_${period.to}.xlsx`);};
  $('dr-transport').onclick=transport;$('dr-reload').onclick=readList;
  calculate();readList();
 }});
}

