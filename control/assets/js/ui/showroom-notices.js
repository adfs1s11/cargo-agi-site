import {showQueryProgress,querySkeleton} from '../core/query-progress.js';
import {matchMany} from '../core/multi-search.js';
import {workspaceRpc,workspaceAction,workspaceProfile,workspaceSession} from '../core/supabase-session.js';
import {BRANDS,esc,todayStr} from '../core/utils.js';
import {canonicalProductBrand} from '../core/brand-policy.js';
import {state} from '../core/data.js';

import {initZeekrWeb} from './zeekr-dispatch.js';
import {openZeekrContactImport} from './zeekr-contact-import.js';
const brands=new Map(BRANDS.map(label=>[canonicalProductBrand(label),label==='쉐보레'?'GM (쉐보레)':label==='KG모빌리티'?'KGM (KG모빌리티)':label]));
const phaseLabels={assigned:'차량 배정',departed:'배송 출발',completed:'배송 완료',pending:'배정 확인'};
const matchKey=value=>String(value||'').trim().replace(/\s+/g,' ').toLowerCase();
// Carry an opaque reference only; never preselect a recipient or an order for sending.
let boardFocus,focusExpiry;
export function showroomLink(id,day,brand){
 const key=crypto.randomUUID();
 boardFocus={key,id,day,brand,session:workspaceSession()?.nonce};
 clearTimeout(focusExpiry);focusExpiry=setTimeout(()=>{boardFocus=null;},120000);
 return '#/customer-share?'+new URLSearchParams({tab:'showrooms',source:'dispatch',day,date:day,brand,focus:key});
}
export function renderShowrooms(view){
 const params=new URLSearchParams(location.hash.split('?')[1]);
 const practice=params.get('practice')==='1';
 view.innerHTML=`<section class="card card-pad sms-work"><h2>${practice?'개인 시험 · 지커 배정 문자':'배송 문자 발송'}</h2>
 <div class="bo-tools" role="group" aria-label="자주 쓰는 브랜드"><button type="button" class="btn" data-make="MBK">벤츠</button><button type="button" class="btn" data-make="ZEEKR">지커</button><button type="button" class="btn" data-make="TESLA">테슬라</button>
 <label>브랜드 선택<select class="select" data-brand>${[...brands].map(([key,label])=>`<option value="${esc(key)}">${esc(label)}</option>`).join('')}</select></label>
 <label>운송일<input class="input" type="date" data-day></label><label data-source-wrap hidden>배차판<select class="select" data-source><option value="dispatch">통합 배차판</option><option value="kgm">KGM 전용 배차판</option></select></label><button class="btn" data-refresh>새로고침</button></div>
 <p class="sms-policy" data-policy></p><section data-center hidden class="notice-center">
 <div class="row-between"><h3>브랜드 배차 마감</h3><a class="btn" data-monitor hidden>배정 문자 대시보드</a><button type="button" class="btn" data-tomorrow>내일 운송분 보기</button></div>
 <div class="notice-overview" data-summary></div>
 <div class="row"><button type="button" class="btn btn-primary" data-seal>배차 마감 완료</button><button type="button" class="btn" data-clear>마감 해제</button><span data-seal-info></span></div>
 <p class="small">선택한 운송일과 브랜드의 전체 배차 기준입니다. 거래처·검색 필터와 매출·매입 마감에는 영향을 주지 않습니다.</p>
 <div class="notice-steps">
  <div><strong>19:00</strong> 1순위 담당자</div><div><strong>19:30</strong> 2순위 담당자</div><div><strong>20:00</strong> 마감·고객 안내 · 미완료 시 관리자 알림</div>
 </div>
 <p data-plan></p>
 <details data-rules><summary class="btn">문자 템플릿 · 담당자 권한 · 예약 설정</summary>
  <p>저장한 설정은 해당 배차판과 브랜드에 계속 적용됩니다. 지정한 배차 직원과 관리자는 마감·해제 및 일괄 발송이 가능합니다.</p>
  <div class="bo-tools"><label>1순위 배차 직원<select data-one class="select"></select></label>
   <label>2순위 배차 직원<select data-two class="select"></select></label>
   <label><span><input type="checkbox" data-enabled> 내일 운송분 자동 알림 및 발송</span></label></div>
   <label><input type="checkbox" data-auto-seal> 기사·수신처 확인 시 자동 마감 후 미발송분 발송</label>
   <p class="small">예약 켜짐과 함께 사용합니다. 배송 전날 20시 미완료 시 관리자에게 알리고 21시까지 10분마다 재확인합니다. 해제한 마감과 마감 후 변경 건은 직접 확인해 주세요.</p>
  <div class="notice-edit"><label>고객용 · 배정 완료<textarea data-assigned class="input" rows="5" maxlength="460"></textarea></label>
   <label>고객용 · 출발 안내<textarea data-departed class="input" rows="5" maxlength="460"></textarea></label>
   <label>사내용 · 미완료 알림<textarea data-alert class="input" rows="5" maxlength="460"></textarea></label></div>
  <fieldset class="sms-driver-set"><legend>고객 문자에 넣을 운송기사 정보</legend>
   <div class="row"><label><input type="checkbox" data-d-name> 기사명</label>
   <label><input type="checkbox" data-d-vehicle> 운송차량 번호</label>
   <label><input type="checkbox" data-d-phone> 기사 휴대폰 번호</label></div>
   <p class="small">배정·출발 문자에 한 번만 표시합니다. 지커 QR 출문에도 적용됩니다. 휴대폰 번호는 고객에게 제공할 수 있는 경우에만 선택하세요. 번호가 일치하지 않으면 ‘확인 필요’로 표시합니다.</p>
  </fieldset>
  <p class="small">고객용 변수　{브랜드} {운송일} {차종} {도착지} {전시장} {차대끝}　·　출발 시 도착 예정일과 오전·오후는 자동 추가됩니다.</p>
  <p class="small">사내용 변수　{브랜드} {운송일} {시각} {전체} {미배정} {사유}　·　{미배정}과 {사유}는 필수입니다.</p>
  <button type="button" class="btn btn-primary" data-save-rule>설정 저장</button> <span>저장 시 기존 마감은 다시 확인해야 합니다.</span>
 </details>
 <details data-log><summary class="btn">마감 · 발송 이력 보기</summary><div data-trace></div></details>
 <p role="status" data-center-info></p>
</section>
<div data-gate-panel hidden></div>
 <details data-client-intro hidden><summary class="btn">전시장에 보낼 서비스 안내문</summary><p>전시장 담당자에게 전달할 문구입니다.</p>
 <textarea class="input" rows="7" aria-label="지커 전시장 문자 서비스 안내문" readonly>[엠앤엠통운] 지커 차량 배송 문자 안내
전시장 담당자님, 안녕하세요. 앞으로 담당 전시장으로 오는 지커 차량의 배송 상황을 등록된 휴대폰 번호로 두 차례 안내드립니다.
① 배정 안내 · 배차가 확정되면 어떤 차량이 전시장에 배정됐는지 알려드립니다.
② 출발 안내 · 운송기사가 출고장 경비실에서 출문 QR을 확인하면 도착 예정일과 오전·오후 시간대를 알려드립니다.
배정 문자 후 출발 문자를 받으시면 인수 준비에 참고해 주세요. 도착 예정 시간은 도로와 현장 상황에 따라 달라질 수 있습니다. 담당자나 수신 번호가 바뀌면 엠앤엠통운 배차 담당자에게 알려주세요.</textarea>
 <button type="button" class="btn" data-copy-intro>안내문 복사</button><span role="status" data-copy-status></span></details>
 <details data-editor><summary class="btn">전시장 담당자 등록·수정</summary>
 <p data-zeekr-excel hidden><a class="btn" href="./templates/zeekr-showroom-contacts.xlsx" download>지커 고객 전달용 양식</a> <button type="button" class="btn" data-import-contacts>담당자 엑셀 등록</button></p>
 <form class="form-grid"><label>배차 도착지<input class="input" name="destination" list="showroom-destinations" required maxlength="250" placeholder="배차판 도착지 또는 주소"><datalist id="showroom-destinations"></datalist></label>
 <label>전시장 이름<input class="input" name="showroom" required maxlength="120" placeholder="예: 강남 전시장"></label>
 <label>담당자 이름<input class="input" name="manager" required maxlength="100"></label>
 <label>문자 수신 휴대폰<input class="input" type="tel" name="phone" required maxlength="24"></label>
 <label><input type="checkbox" name="active" checked> 이 담당자에게 문자 안내</label><button class="btn btn-primary">담당자 저장</button></form>
 <div data-directory></div></details><p role="status" data-feedback></p><h3>운송별 문자 안내</h3><div class="bo-tools"><label>거래처<select class="select" data-client><option value="">전체 거래처</option></select></label>
 <label data-channel-wrap hidden>이 거래처의 안내 방식<select class="select" data-channel><option value="sms">전시장 담당자 문자</option><option value="external">거래처 자체 시스템</option><option value="internal">사내 처리</option></select></label><button class="btn" data-save-channel hidden>안내 방식 저장</button>
 <div class="row" data-phase-tabs role="group" aria-label="배송 단계"></div></div>
 <label>기사·차량번호·도착지·차종·차대번호 검색 <input class="input" type="search" data-search></label>
 <section data-receipts hidden class="sms-receipts">
  <div class="row-between"><h3>문자 발송 결과</h3><div class="row"><button type="button" class="btn" data-stats-assigned>배정 문자</button><button type="button" class="btn" data-stats-departed>출발 문자</button><button type="button" class="btn" data-check-status>결과 새로고침</button></div></div>
  <div class="sms-stats" data-receipt-stats></div>
  <div class="sms-retry-panel" data-retry-panel hidden></div>
  <div class="row"><button type="button" class="btn btn-primary" data-only-unsent>미발송만 선택</button><button type="button" class="btn" data-stats-all>결과 필터 해제</button></div>
  <p class="small" data-stats-note></p>
 </section>
 <div data-delivery-kpi></div><p role="status" data-count></p><div class="row" data-bulk hidden><button type="button" class="btn btn-primary" data-batch-open>선택 문자 미리보기</button><strong data-batch-info role="status"></strong></div><div class="table-wrap" data-orders></div></section>`;
 const el=k=>view.querySelector('[data-'+k+']'),form=view.querySelector('form'),f=form.elements;
 let contacts=[],rows=[],ticket=0,locked=false,loaded=false,editingRevision=0,phaseFilter='all';
 let contactRequest=null,contactsReady=false,matchDestination='';
 el('brand').value=practice?'ZEEKR':brands.has(params.get('brand'))?params.get('brand'):'MBK';
 el('day').value=/^20\d{2}-\d{2}-\d{2}$/.test(params.get('day')||'')?params.get('day'):state.workdate||todayStr();
 const intro=el('client-intro'),introText=intro.querySelector('textarea');
 el('import-contacts').onclick=()=>openZeekrContactImport(()=>{if(view.isConnected)load();});
 el('copy-intro').onclick=async()=>{try{await navigator.clipboard.writeText(introText.value);el('copy-status').textContent='복사했습니다.';}catch{introText.focus();introText.select();el('copy-status').textContent='문구를 선택했습니다. 복사해 주세요.';}};
 function sourceForBrand(){
  const brand=el('brand').value,kgm=brand==='KGM';
  intro.hidden=brand!=='ZEEKR'||practice;intro.open=false;el('copy-status').textContent='';
  el('zeekr-excel').hidden=brand!=='ZEEKR'||practice||!['admin','dispatch'].includes(workspaceProfile()?.role);
  el('source').value=kgm?'kgm':'dispatch';el('source-wrap').hidden=!kgm;
  el('editor').open=false;el('editor').hidden=practice||brand==='TESLA';
  if(practice){el('brand').disabled=true;for(const b of view.querySelectorAll('[data-make]'))b.hidden=true;}
  el('policy').textContent=practice?'개인 시험 배차만 표시합니다. 문자는 이 배차에 연결한 기사 본인의 휴대폰으로 갑니다.':brand==='TESLA'?'테슬라는 자체 시스템으로 안내합니다.':(brands.get(brand)||brand)+' · 전시장 담당자에게 차량 배정과 출발을 안내합니다. 배송 완료는 운송 기록에 표시합니다.';
  for(const button of view.querySelectorAll('[data-make]')){const on=button.dataset.make===brand;button.classList.toggle('btn-primary',on);button.setAttribute('aria-pressed',String(on));}
 }
 function scope(){return {brand:el('brand').value,source:el('source').value,day:el('day').value,stage:'auto',...(practice?{practice:true}:{})};}
 const gateChange=initZeekrWeb(view,{scope,reload:load,feedback:el('feedback'),getRows:()=>{
  const client=el('client').value,term=matchKey(el('search').value);
  return rows.filter(r=>(!client||r.customer===client)&&(phaseFilter==='all'||r.phase===phaseFilter)&&matchMany([r.destination,r.showroom,r.model,r.vinEnd,r.driverLabel,r.truckLabel].map(v=>matchKey(v)).join(' '), term));
 }});
 function edit(dest=''){
  const c=contacts.find(x=>matchKey(x.destination)===matchKey(dest));
  editingRevision=c?.revision||0;f.destination.value=c?.destination||dest;f.showroom.value=c?.showroom||(/전시장|영업소/.test(dest)?dest:'');f.manager.value=c?.manager||'';f.phone.value=c?.phone||'';f.active.checked=c?c.active:true;
 }
 function directory(){
  el('directory').innerHTML=contacts.length?'<h4>등록 담당자</h4>'+contacts.map((c,i)=>`<button class="btn" type="button" data-edit="${i}">${esc(c.showroom)} · ${esc(c.destination)} · ${esc(c.manager)} · 끝 ${esc(c.phone.slice(-4))}${c.active?'':' · 중지'}</button>`).join(' '):'등록된 담당자가 없습니다.';
  el('directory').querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>edit(contacts[Number(b.dataset.edit)].destination));
 }
 let desk=null;
function customersAllowed(){
  return desk&&loaded&&!practice&&scope().brand!=='TESLA';
 }
 function eligible(r){
  return customersAllowed()&&desk.canSend&&!r.reason&&!r.external&&r.last4&&r.status==='ready'&&['assigned','departed'].includes(r.phase);
 }
 function renderDesk(){
  el('center').hidden=!customersAllowed();
  if(!customersAllowed())return;
  const {brand,day}=scope(),info=el('center-info');
  const brandName=brands.get(brand)||brand;
  const total=rows.length;
  const tag=desk.sealed?'마감 완료':desk.changed?'재확인 필요':'미마감';
  el('summary').innerHTML=[[brandName+' · '+day,tag,!desk.sealed],['전체 운송',total+'건'],['기사 미배정',desk.missing+'건',desk.missing],['수신처·배차 확인',desk.issues+'건',desk.issues],['배정 문자 미발송',desk.pending+'대',desk.pending]].map(([name,val,warn])=>'<div class="'+(warn?'needs-review':'')+'">'+esc(name)+'<strong>'+esc(val)+'</strong></div>').join('');
  el('seal').disabled=!desk.canSend||!desk.closedOK||desk.sealed;
  el('clear').disabled=!desk.canSend||!desk.sealed;
  el('seal-info').textContent=!desk.canSend?'마감·일괄 발송은 관리자와 지정된 배차 담당자만 가능합니다.':desk.sealed?(desk.automatic?'시스템 자동 마감':'확인자 '+desk.closedBy)+' · '+kst(desk.closedAt):!total?'운송 없음':desk.missing||desk.issues?'기사와 수신처를 확인하세요.':desk.changed?'배차·문안 또는 담당자가 변경됐습니다. 다시 마감하세요.':'기사 배정과 수신처를 확인한 후 마감하세요.';
  el('plan').textContent=desk.paused?'이 운송일의 예약 발송을 중지했습니다.':desk.autoSeal&&desk.enabled?'자동 마감 사용 중 · 전날 20시부터 21시까지 10분 간격으로 미완료 건을 확인합니다. 수동 해제·마감 후 변경 시 직접 재마감하세요.':desk.enabled?'수동 마감 후 예약 발송 · 운송 전날 20시까지 마감하세요.':'예약 꺼짐 · 관리자 설정 후 자동 알림과 발송이 시작됩니다.';
  if(brand==='ZEEKR'&&desk.enabled&&desk.autoSeal&&!desk.paused)el('plan').textContent+=' 지커는 21시에 미배정이 남아도 배정과 요청서 수신처가 확인된 미발송 차량만 먼저 안내합니다.';
  const staff=id=>desk.staffNames?.[id]||(id?'재지정 필요':'미지정');
  if(desk.version)el('plan').textContent+='　1순위 '+staff(desk.one)+' · 2순위 '+staff(desk.two)+' · 관리자 '+staff(desk.owner);
  el('monitor').hidden=!desk.admin;
  if(desk.admin)el('monitor').href='#/notice-monitor?brand='+encodeURIComponent(brand)+'&source='+encodeURIComponent(scope().source)+'&day='+encodeURIComponent(day);
  el('rules').hidden=!desk.admin;el('rules').open=false;
  if(desk.admin){
   for(const name of ['one','two']){
    const select=el(name);select.replaceChildren(new Option('미지정',''));
    for(const u of desk.users||[])select.add(new Option([u.name,u.org].filter(Boolean).join(' · '),u.id));
    select.value=desk[name]||'';
   }
   el('enabled').checked=desk.enabled;
   el('auto-seal').checked=!!desk.autoSeal;
   el('auto-seal').disabled=!desk.enabled;
   el('enabled').onchange=()=>{el('auto-seal').disabled=!el('enabled').checked;};
   for(const key of ['name','vehicle','phone'])el('d-'+key).checked=desk.templates.driver?.[key]??(key!=='phone');
   for(const key of ['assigned','departed','alert'])el(key).value=desk.templates[key];
  }
  const label={autoSeal:'자동 마감',holdDay:'운송일 중지',resumeDay:'중지 해제',delivered:'전달 완료',delivery_failed:'전달 실패',save:'설정 저장',seal:'마감',clear:'마감 해제',alert:'내부 알림',customer:'고객 문자',ready:'발송 준비',empty:'오더 없음',accepted:'발송사 접수',failed:'발송 거절',sending:'접수 확인 중',uncertain:'접수 불명확',held:'보류',queued:'실행 대기',running:'확인 중',more:'다음 묶음 대기',done:'처리 완료',error:'확인 필요'};
  const time=v=>v?String(v).slice(0,2)+':'+String(v).slice(-2):'수동';
  el('trace').innerHTML=desk.runs.map(r=>'<p>'+time(r.slot)+' · '+esc(label[r.state]||r.state)+' · '+esc(r.info||'')+'</p>').join('')+
    (desk.events.length?'<div class="table-wrap"><table class="data"><thead><tr><th>최근 80건</th><th>담당자</th><th>구분</th><th>대상·상태</th><th>문안</th></tr></thead><tbody>'+desk.events.map(e=>'<tr><td>'+esc(kst(e.created))+'</td><td>'+esc(e.operator||'')+'</td><td>'+time(e.slot)+' · '+esc(label[e.event])+'</td><td>'+esc(e.caption)+' '+esc(label[e.outcome]||'')+'</td><td>'+(e.message?'<details><summary>내용</summary><pre>'+esc(e.message)+'</pre></details>':'—')+'</td></tr>').join('')+'</tbody></table></div>':'<p>기록된 마감·발송 내역이 없습니다.</p>');
  info.textContent='';
 }
 function kst(date){return new Date(date).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});}
 el('tomorrow').onclick=()=>{if(locked)return;el('day').value=new Date(Date.now()+33*3600e3).toISOString().slice(0,10);load();};
 async function changeDesk(mode){
  if(!customersAllowed()||locked)return;
  const ctx=scope(),request={...ctx,mode,stamp:desk.stamp,version:desk.version};
  let text=(brands.get(ctx.brand)||ctx.brand)+' · '+ctx.day+' 전체 '+rows.length+'건을 '+(mode==='seal'?'배차 마감할까요?':'마감 해제할까요?');
  if(mode==='save'){
   request.enabled=el('enabled').checked;request.autoSeal=request.enabled&&el('auto-seal').checked;request.one=el('one').value;request.two=el('two').value;
   request.templates=Object.fromEntries(['assigned','departed','alert'].map(k=>[k,el(k).value]));
   request.templates.driver=Object.fromEntries(['name','vehicle','phone'].map(k=>[k,el('d-'+k).checked]));
   if((request.enabled&&(!request.one||!request.two))||(request.one&&request.one===request.two)){
    el('center-info').textContent='예약 사용 시 1순위와 2순위에 서로 다른 두 명을 지정하세요.';return;
   }
   text=(brands.get(ctx.brand)||ctx.brand)+' 설정을 저장할까요? 기존 마감은 재확인이 필요합니다.\n'+(request.autoSeal?'배송 전날 19시와 19시 30분에 확인합니다. 20시부터 21시까지 10분마다 미완료 상태를 재확인하고, 조건이 충족되면 배차를 자동 마감하고 미발송 전시장에 실제 유료 문자를 보냅니다.':request.enabled?'매일 내일 운송분을 19시부터 확인합니다. 20시 마감 완료 시 전시장 담당자에게 실제 유료 문자가 발송됩니다. 미완료 시 저장한 관리자에게 알립니다.':'자동 발송과 예약 알림을 끕니다.')+(ctx.brand==='ZEEKR'&&request.enabled&&request.autoSeal?'\n지커는 21시에 미배정이 남아도 기사와 수신처가 확인된 차량의 안내 문자를 발송합니다.':'')+(request.templates.driver.phone?'\n고객 문자에 운송기사 휴대폰 번호를 표시합니다.':'');
  }
  if(!confirm(text))return;
  const t=ticket;locked=true;
  try{
   await workspaceAction('showroom.notice',request);
   if(t===ticket){await load();el('center-info').textContent=mode==='save'?'설정을 저장했습니다.':mode==='seal'?'배차 마감을 기록했습니다.':'마감을 해제했습니다.';}
  }catch(e){if(t===ticket)el('center-info').textContent=e.message;}
  finally{locked=false;}
 }
 for(const name of ['seal','clear','save-rule'])el(name).onclick=()=>changeDesk(name==='save-rule'?'save':name);
 let currentRows=[];
 function exclusion(r){
  if(r.external||r.channel==='internal'||scope().brand==='TESLA')return '외부 방식·사내 처리';
  if(!r.last4&&['assigned','departed'].includes(r.phase))return '담당자 미등록';
  if(!['assigned','departed'].includes(r.phase))return '발송 단계 아님';
  if(r.reason||r.status!=='ready'||(desk?.version&&!desk.canSend)||(receiptFilter!=='all'&&receiptStage!==r.phase))return '기접수·권한 또는 발송 조건 미충족';
  return '';
 }
 function scopeNote(selected){
  const excluded=currentRows.filter(r=>!selected.includes(r)),counts=new Map();
  for(const r of excluded){
   const reason=exclusion(r)||'미선택';counts.set(reason,1+(counts.get(reason)||0));
  }
  return '<p class="mm-confirm">현재 목록 '+currentRows.length+'대 중 대상 '+selected.length+'대 · 제외 '+excluded.length+'대'+
    (excluded.length?' ('+[...counts].map(([k,v])=>k+' '+v+'대').join(', ')+')':'')+'</p>';
 }
 function batchPreview(selected){
  if(locked||!selected.length||!desk?.canSend)return;
  const t=ticket,ctx=scope(),stamp=desk.stamp,stage=selected[0].phase;
  if(selected.some(r=>r.phase!==stage)){el('batch-info').textContent='배정과 출발은 단계별로 나누어 선택하세요.';return;}
  const dialog=document.createElement('dialog');dialog.className='kgm-dialog sms-compose';
  dialog.innerHTML='<h3>'+esc(brands.get(ctx.brand)||ctx.brand)+' · '+(stage==='assigned'?'배정 완료':'배송 출발')+' '+selected.length+'대</h3>'+scopeNote(selected)+'<p>같은 기사·차량이 같은 거래처의 같은 전시장으로 배송하는 건을 묶습니다. 회전·도착 예정이 다르거나 기사 식별이 어렵거나 문안이 길면 나누어 표시합니다.</p><strong data-total></strong>'+
   (!desk.sealed?'<p class="text-danger">미마감 상태입니다. 발송 버튼을 누르면 선택한 운송만 실제 발송됩니다.</p>':'')+
   (stage==='departed'?'<label>공통 도착 예정일 <input type="date" class="input" min="'+esc(ctx.day)+'"></label> <select class="select" aria-label="도착 시간대"><option value="">시간대 선택</option><option>오전</option><option>오후</option></select>':'')+
   '<div class="sms-batch-list"></div><p role="status"></p><button type="button" class="btn" data-cancel>닫기</button> <button type="button" class="btn btn-primary" data-go>확인 후 '+selected.length+'건 발송</button>';
  const go=dialog.querySelector('[data-go]'),back=dialog.querySelector('[data-cancel]'),list=dialog.querySelector('.sms-batch-list'),progress=dialog.querySelector('[role=status]');
  const date=dialog.querySelector('input'),period=dialog.querySelector('select');
  let eta=null,items=[],running=false;
  const picks=selected.map(({id,orderRevision,contactRevision})=>({id,orderRevision,contactRevision}));
  const sourceRows=new Map(selected.map(r=>[r.id,r])),total=dialog.querySelector('[data-total]');
  let serial=0;
  async function previewBatch(){
   const current=++serial;
   items=[];list.replaceChildren();total.textContent='';go.disabled=true;go.textContent='미리보기 확인 후 발송';
   if(date){
    eta={day:date.value,period:period.value};
    if(!eta.day||!eta.period||!date.validity.valid){progress.textContent='도착 예정일과 시간대를 선택하세요. 다른 시간대 차량은 따로 선택하세요.';return;}
   }
   progress.textContent='차량별 배차와 수신처를 대조하고 있습니다.';
   try{
    const result=await workspaceAction('showroom.notice',{...ctx,stage,mode:'preview',stamp,items:picks,eta});
    if(current!==serial||t!==ticket||!dialog.isConnected)return;
    const ids=result.bundles.flatMap(g=>g.items.map(r=>r.id));
    if(ids.length!==selected.length||new Set(ids).size!==ids.length||ids.some(id=>!sourceRows.has(id)))throw Error('선택 차량이 바뀌었습니다. 다시 확인하세요.');
    items=result.bundles;
    list.innerHTML=items.map((g,i)=>{
     const r=sourceRows.get(g.items[0].id);
     return '<article><strong>'+(i+1)+'. '+esc(r.manager)+' · 끝 '+esc(r.last4)+' · '+esc(r.destination)+' · '+g.items.length+'대</strong><pre>'+esc(g.draft)+'</pre></article>';
    }).join('');
    total.textContent=selected.length+'대 → 문자 '+items.length+'건'+(selected.length>items.length?' · '+(selected.length-items.length)+'건 절감':'');
    progress.textContent='수신처와 차량 목록을 확인하세요. 실제 발송 전입니다.';
    go.textContent='확인 후 문자 '+items.length+'건 발송';go.disabled=false;
   }catch(e){if(current===serial)progress.textContent=e.message||'미리보기를 다시 열어 주세요.';}
  }
  if(date){
   const days=new Set(selected.map(r=>r.arrivalDate||ctx.day));
   if(days.size!==1){el('batch-info').textContent='도착 예정일이 같은 차량끼리 선택하세요.';return;}
   date.value=[...days][0];date.oninput=period.onchange=previewBatch;}
  view.append(dialog);dialog.showModal();previewBatch();back.onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();dialog.oncancel=e=>{if(running)e.preventDefault();};
  go.onclick=async()=>{
   if(locked||running||t!==ticket||go.disabled)return;
   running=locked=true;go.disabled=back.disabled=true;
   if(date)date.disabled=period.disabled=true;
   const results={accepted:0,failed:0,uncertain:0,check:0,skipped:0};
   let units=0,processed=0;
   const cards=[...list.querySelectorAll('article')];
   try{
    for(let i=0;i<items.length;i+=2){
     if(!dialog.isConnected||t!==ticket)break;
     const chunk=items.slice(i,i+2);
     progress.textContent='발송 중 '+(i+1)+' / '+items.length;
     let states=[];
     try{
      const answer=await workspaceAction('showroom.notice',{...ctx,stage,mode:'batch',eta,stamp,items:chunk});
      states=answer?.states||[];
     }catch{/* A lost response must not trigger a retry. Check the server ledger after all other groups. */}
     chunk.forEach((g,n)=>{
      const status=Object.hasOwn(results,states[n])?states[n]:'check';
      results[status]++;processed++;
      if(status==='accepted')units+=g.items.length;
      const tag=document.createElement('div');tag.className='sms-outcome';tag.dataset.result=status;
      tag.textContent=labels[status]||({skipped:'배차·문안 변경 또는 기존 이력 확인',check:'결과 재조회 필요'}[status]);
      cards[i+n].append(tag);
     });
    }
   }finally{
    running=locked=false;go.hidden=true;back.disabled=false;
    progress.textContent='접수 '+results.accepted+'건('+units+'대) · 실패 '+results.failed+'건 · 접수 불명확 '+results.uncertain+'건 · 재확인 '+results.check+'건 · 건너뜀 '+(results.skipped+items.length-processed)+'건';
    receiptStage=stage;receiptFilter='all';
    if(view.isConnected&&t===ticket){await load();el('feedback').textContent=progress.textContent;}
   }
  };
 }

 const labels={ready:'미발송',accepted:'접수 · 전달 대기',delivered:'전달 완료',failed:'발송 실패',delivery_failed:'전달 실패',uncertain:'접수 불명확',sending:'접수 확인 중',queued:'출문 대기'};
 let receiptStage='assigned',receiptFilter='all';
 const receiptOf=(r,kind)=>r.results?.[kind]||{state:r.phase===kind?r.status:'ready'};
 const category=s=>s==='delivery_failed'?'failed':['queued','sending'].includes(s)?'accepted':s;
 function resultBadge(r){
  return ['assigned','departed'].map(stage=>{
   const x=receiptOf(r,stage);
   if(!x.state||x.state==='ready'&&(r.phase!==stage||r.external))return '';
   return '<div class="sms-outcome" data-result="'+esc(category(x.state))+'">'+(stage==='assigned'?'배정':'출발')+' · '+esc(labels[x.state]||'확인 필요')+'</div>'+
    (x.code||x.checked?'<small>'+esc([x.checked?kst(x.checked):'',x.code?'코드 '+x.code:'',x.issue?'조회 재확인 필요':''].filter(Boolean).join(' · '))+'</small>':'');
  }).join('');
 }
 function showRetries(list){
  const host=el('retry-panel'),stage=receiptStage;
  const visible=new Set(list.map(r=>r.id)),index=new Map(rows.map(r=>[r.id,r]));
  const groups=(desk.retryGroups||[]).filter(g=>g.stage===stage&&g.ids.some(id=>visible.has(id)));
  host.hidden=!groups.length||!desk.canSend||!['all','uncertain','failed'].includes(receiptFilter);
  host.replaceChildren();
  if(host.hidden)return;
  host.innerHTML='<h4>결과 확인 · 재발송</h4><p>선택한 차량이 포함된 문자 전체를 표시합니다. 같은 기사·전시장에 보낸 묶음은 한 번만 재발송합니다.</p>';
  for(const g of groups){
   if(receiptFilter!=='all'&&receiptFilter!==category(g.state))continue;
   const items=g.ids.map(id=>index.get(id)).filter(Boolean),r=items[0];
   const card=document.createElement('article');
   const title=g.hint==='balance'?'잔액 부족 · 미발송 확인':labels[g.state]||'결과 확인';
   card.innerHTML='<div><strong>'+esc(title)+' · 문자 1건 / '+g.ids.length+'대</strong><br>'+esc([r.showroom||r.destination,r.manager,'끝 '+r.last4,r.driverLabel,r.truckLabel].filter(Boolean).join(' · '))+
    '<br><small>'+esc(kst(g.at))+' · '+esc(items.map(v=>v.vinEnd).join(', '))+'</small></div>'+
    (g.stop?'<strong>'+esc(g.stop)+'</strong>':'<button type="button" class="btn btn-primary">결과 확인 및 재발송</button>');
   if(!g.stop)card.querySelector('button').onclick=()=>openRetry(g);
   host.append(card);
  }
  if(!host.querySelector('article'))host.hidden=true;
 }
 function openRetry(g){
  if(locked||!desk?.canSend||g.stop)return;
  const t=ticket,ctx={...scope(),stage:g.stage,event:g.event,stamp:desk.stamp};
  const dialog=document.createElement('dialog');dialog.className='kgm-dialog sms-compose sms-repeat';
  dialog.innerHTML='<h3>재발송 전 확인 · '+(g.stage==='assigned'?'차량 배정':'배송 출발')+'</h3>'+
   '<p>'+esc(kst(g.at))+' 요청 · '+g.ids.length+'대 / 문자 1건</p>'+
   '<a href="https://console.solapi.com/message-log/detail" target="_blank" rel="noopener noreferrer">솔라피 건별 내역 열기 ↗</a>'+
   (g.needsId?'<label>원본 메시지 ID<input class="input" maxlength="100" placeholder="M으로 시작하는 메시지 ID"></label><label><input type="checkbox" data-proof> 그룹 상태가 사용자요청대기이고, 잔액 부족으로 발송되지 않았음을 확인했습니다.</label><button type="button" class="btn" data-lookup>솔라피 결과 조회</button>':'')+
   '<p role="status"></p><section hidden><strong></strong><pre></pre><label><input type="checkbox" data-approved> 위 문자 전체가 미발송이고 따로 다시 보내지 않았습니다. 솔라피에서 기존 요청을 다시 실행하지 않겠습니다.</label></section>'+
   '<button type="button" class="btn" data-dismiss>닫기</button> <button type="button" class="btn btn-primary" data-repeat hidden disabled>문자 1건 재발송</button>';
  const get=s=>dialog.querySelector(s),note=get('[role=status]'),panel=get('section'),agree=get('[data-approved]'),go=get('[data-repeat]'),back=get('[data-dismiss]'),mid=get('input.input'),proof=get('[data-proof]'),lookup=get('[data-lookup]');
  let preview=null,request=null,busy=false,serial=0;
  function reset(){serial++;preview=null;go.hidden=go.disabled=panel.hidden=true;agree.checked=false;note.textContent='';}
  async function check(){
   reset();const seq=serial;
   request={...ctx,messageId:mid?.value.trim(),balanceConfirmed:!!proof?.checked};
   note.textContent='솔라피 결과와 현재 배차를 확인하고 있습니다…';
   try{
    const result=await workspaceAction('showroom.notice',{...request,mode:'retryPreview'});
    if(seq!==serial||t!==ticket||!dialog.isConnected)return;
    if(!result.draft||result.count!==g.ids.length||!result.proof)throw Error('발송 목록을 새로고침하세요.');
    preview=result;
    note.textContent=({balance:'잔액 부족 · 사용자요청대기',failed:'전달 실패',rejected:'발송 거절'})[result.proof]+' · 현재 잔액과 수신처를 확인하세요.';
    get('section strong').textContent=result.manager+' · 끝 '+result.last4;
    get('pre').textContent=result.draft;panel.hidden=go.hidden=false;
   }catch(e){if(seq===serial)note.textContent=e.message||'조회 실패 · 재발송 보류';}
  }
  view.append(dialog);dialog.showModal();
  dialog.onclose=()=>dialog.remove();dialog.oncancel=e=>{if(busy)e.preventDefault();};back.onclick=()=>dialog.close();
  if(mid){mid.oninput=proof.onchange=reset;lookup.onclick=check;}else check();
  agree.onchange=()=>{go.disabled=!agree.checked||!preview||busy;};
  go.onclick=async()=>{
   if(!preview||!agree.checked||busy||locked||go.disabled||t!==ticket||!dialog.isConnected)return;
   busy=locked=true;serial++;back.disabled=go.disabled=agree.disabled=true;
   if(mid)mid.disabled=proof.disabled=lookup.disabled=true;
   note.textContent='최종 상태 확인 및 재발송 중…';
   try{
    const result=await workspaceAction('showroom.notice',{...request,mode:'retrySend',draft:preview.draft,proof:preview.proof,confirmed:true});
    note.textContent='재발송 결과 · '+(labels[result.state]||'결과 확인 필요');
   }catch(e){note.textContent=(e.message||'결과 확인 필요')+' · 다시 누르기 전에 발송 이력을 확인하세요.';}
   finally{
    go.hidden=true;preview=null;busy=locked=false;back.disabled=false;
    if(view.isConnected&&t===ticket)await load();
   }
  };
 }

 function resultList(list){
  const section=el('receipts');section.hidden=!customersAllowed();
  if(section.hidden)return list;
  showRetries(list);
  const counters=new Map(['ready','accepted','delivered','failed','uncertain'].map(k=>[k,{count:0,ids:new Set()}]));
  let latest='',issues=0;
  const chosen=[];
  for(const row of list){
   const x=receiptOf(row,receiptStage),kind=category(x.state);
   if(!counters.has(kind)||kind==='ready'&&(row.phase!==receiptStage||row.external))continue;
   const counter=counters.get(kind);counter.count++;counter.ids.add(x.group||row.id);
   if(x.checked&&x.checked>latest)latest=x.checked;
   if(x.issue)issues++;
   if(kind===receiptFilter)chosen.push(row);
  }
  el('receipt-stats').innerHTML=Array.from(counters,([key,item])=>
   '<button type="button" data-receipt="'+key+'" aria-pressed="'+(receiptFilter===key)+'">'+esc(key==='accepted'?'접수·처리 중':key==='failed'?'실패':labels[key])+
   '<strong>'+(key==='ready'?item.count+'대':item.ids.size+'건 · '+item.count+'대')+'</strong></button>').join('');
  el('receipt-stats').querySelectorAll('button').forEach(b=>b.onclick=()=>{receiptFilter=receiptFilter===b.dataset.receipt?'all':b.dataset.receipt;draw();});
  for(const stage of ['assigned','departed']){
   const b=el('stats-'+stage);b.classList.toggle('btn-primary',stage===receiptStage);
   b.onclick=()=>{receiptStage=stage;receiptFilter='all';draw();};
  }
  el('stats-all').onclick=()=>{receiptFilter='all';draw();};
  el('stats-note').textContent=(latest?'최근 대조 '+kst(latest)+' · ':'')+(issues?'조회 지연 '+issues+'대 · ':'')+'접수번호가 있으면 서버가 자동 대조합니다. 전달 완료는 통신사 결과이며 읽음 여부는 알 수 없습니다. 미발송이 확인된 문자만 별도 검토 후 재발송할 수 있습니다.';
  el('only-unsent').hidden=!desk.canSend;
  el('only-unsent').disabled=!list.some(r=>r.phase===receiptStage&&eligible(r));
  el('only-unsent').textContent=(receiptStage==='assigned'?'배정':'출발')+' 미발송만 선택';
  el('only-unsent').onclick=()=>{
   if(locked)return;
   receiptFilter='ready';draw();
   const all=el('all-eligible');
   if(all){all.checked=true;all.onchange();}
  };
  return receiptFilter==='all'?list:chosen;
 }
 function draw(){
  const term=matchKey(el('search').value),client=el('client').value;
  const matches=rows.filter(r=>(!client||r.customer===client)&&matchMany([r.destination,r.showroom,r.model,r.vinEnd,r.driverLabel,r.truckLabel].map(v=>matchKey(v)).join(' '), term));
  const clientRows=client?rows.filter(r=>r.customer===client):[];
  const canSet=!practice&&workspaceProfile()?.role==='admin'&&clientRows.length>0&&el('brand').value!=='TESLA'&&!clientRows.some(r=>r.ruleConflict)&&new Set(clientRows.map(r=>r.ruleBrand)).size===1;
  el('channel-wrap').hidden=!canSet;el('save-channel').hidden=!canSet;
  if(canSet)el('channel').value=clientRows[0].channel;
  const target=!practice&&boardFocus&&boardFocus.key===params.get('focus')&&boardFocus.session===workspaceSession()?.nonce&&
   boardFocus.day===el('day').value&&boardFocus.brand===el('brand').value?boardFocus.id:null;
  const stages={all:'전체',...phaseLabels};
  el('phase-tabs').innerHTML=Object.entries(stages).map(([key,label])=>'<button class="btn '+(phaseFilter===key?'btn-primary':'')+'" data-phase="'+key+'" aria-pressed="'+(phaseFilter===key)+'">'+label+' '+matches.filter(r=>key==='all'||r.phase===key).length+'</button>').join(' ');
  el('phase-tabs').querySelectorAll('button').forEach(b=>b.onclick=()=>{phaseFilter=b.dataset.phase;receiptFilter='all';if(['assigned','departed'].includes(phaseFilter))receiptStage=phaseFilter;draw();});
  const filtered=resultList(matches.filter(r=>phaseFilter==='all'||phaseFilter===r.phase));
  currentRows=filtered;
  const available=filtered.filter(r=>!exclusion(r)).length;
  const missing=filtered.filter(r=>exclusion(r)==='담당자 미등록').length;
  const external=filtered.filter(r=>exclusion(r)==='외부 방식·사내 처리').length;
  const channelNotes={TESLA:'테슬라 자체 프로그램',KGM:'KGM 루티',MBK:'MBK 조회 사이트',ZEEKR:'지커 Cargo-AGI'};
  const normal=channelNotes[scope().brand];
  el('delivery-kpi').innerHTML=loaded?'<section class="mm-delivery">'+
    [['발송 가능',available],['담당자 미등록',missing],['외부 방식·사내 처리 제외',external]].map(([title,n])=>'<div>'+title+'<strong>'+n+'대</strong></div>').join('')+
    '</section><p class="mm-caption">현재 필터 · '+(normal?'기본 안내 방식은 '+normal+'입니다. 개별 건은 등록된 안내 방식을 따릅니다. ':'')+'발송 가능은 배정·출발 단계에서 담당자, 전송 상태, 발송 권한을 모두 확인한 건입니다. 나머지 '+(filtered.length-available-missing-external)+'대는 단계·권한·접수 상태를 확인하세요. 외부 안내는 실패로 집계하지 않습니다.</p>':'';
  el('count').textContent=loaded?'조회 '+filtered.length+'건 · 문자 발송 가능 '+available+'건':'';
  const bulk=customersAllowed()&&desk.canSend&&['all','ready'].includes(receiptFilter);
  el('bulk').hidden=!bulk;
  const head=bulk?'<th><label><input type="checkbox" data-all-eligible> 전체 선택</label></th>':'';
  el('orders').innerHTML=filtered.length?'<table class="data"><thead><tr>'+head+'<th>배송 단계</th><th>거래처 · 전시장</th><th>상품차량 / 운송기사</th><th>수신 담당자</th><th>문자 안내</th></tr></thead><tbody>'+filtered.map(r=>{
   const idx=r.screenIndex,attach=!r.external&&!r.last4&&r.phase!=='completed'&&r.phase!=='pending';
   const receiver=r.external?(r.channel==='internal'?'사내 처리':'자체 안내'):r.last4?esc(r.manager)+' · 끝 '+esc(r.last4):attach?'<button class="btn" data-match="'+idx+'">담당자 연결</button>':'—';
   const action=receiptFilter!=='all'&&receiptStage!==r.phase?'':desk?.version&&!desk.canSend&&!r.reason?'지정 담당자만 발송':r.status==='queued'?'출문 문자 접수 대기':r.reason?esc(r.reason):'<button class="btn btn-primary" data-preview="'+idx+'">'+(r.phase==='departed'?'출발 문자 작성':'배정 문자 작성')+'</button>';
   const pick=bulk?'<td>'+(eligible(r)?'<input type="checkbox" data-pick="'+idx+'" aria-label="'+esc(r.destination+' '+r.vinEnd)+' 문자 선택">':'—')+'</td>':'';
   return (target&&r.id===target?'<tr class="notice-from-board">':'<tr>')+pick+'<td>'+(target&&r.id===target?'<strong class="badge blue">배차판에서 본 차량</strong> ':'')+'<strong class="sms-phase" data-state="'+esc(r.phase)+'">'+esc(phaseLabels[r.phase]||'확인 필요')+'</strong>'+(r.arrivalWindow?'<br>도착 예정 '+esc(r.arrivalWindow):'')+'</td><td>'+esc(r.customer)+'<br>'+esc([r.showroom,r.destination].filter(Boolean).join(' · '))+'</td><td>'+esc(r.model)+' · '+esc(r.vinEnd)+'<br><strong>'+esc([r.driverLabel,r.truckLabel].filter(Boolean).join(' · ')||'기사 확인 필요')+'</strong></td><td>'+receiver+'</td><td>'+resultBadge(r)+action+'</td></tr>';
  }).join('')+'</tbody></table>':loaded?'선택한 조건의 운송이 없습니다.':'';
  if(target&&loaded){
   const row=el('orders').querySelector('.notice-from-board');
   el('count').textContent+=row?' · 배차판에서 본 차량을 강조했습니다.':' · 현재 결과에 배차판에서 본 차량이 없습니다.';
   if(row)row.parentElement.prepend(row);
  }
  if(bulk){
   const checks=[...el('orders').querySelectorAll('[data-pick]')],all=el('all-eligible');
   const selected=()=>checks.filter(c=>c.checked).map(c=>rows[+c.dataset.pick]);
   const refresh=()=>{
    const n=selected().length;
    el('batch-info').textContent='현재 목록 발송 가능 '+checks.length+'건 중 '+n+'건 선택 · 같은 기사·전시장 묶음은 미리보기에서 확인하세요.';
    el('batch-open').disabled=!n;
    if(all){all.disabled=!checks.length;all.checked=n>0&&n===checks.length;all.indeterminate=n>0&&n<checks.length;}
   };
   for(const c of checks)c.onchange=refresh;
   if(all)all.onchange=()=>{checks.forEach(c=>c.checked=all.checked);refresh();};
   el('batch-open').onclick=()=>batchPreview(selected());refresh();
  }
  el('orders').querySelectorAll('[data-match]').forEach(b=>b.onclick=()=>{matchDestination=rows[+b.dataset.match].destination;el('editor').open=true;if(contactsReady){edit(matchDestination);f.showroom.focus();}else loadContacts();});
  el('orders').querySelectorAll('[data-preview]').forEach(b=>b.onclick=()=>preview(rows[+b.dataset.preview]));
 }
 function destinations(){
  view.querySelector('datalist').innerHTML=[...new Set([...contacts,...rows].map(r=>r.destination).filter(Boolean))].sort().map(v=>'<option value="'+esc(v)+'"></option>').join('');
 }
 function enableEditor(enabled){for(const control of form.elements)control.disabled=!enabled;}
 function loadContacts(){
  if(!el('editor').open||el('editor').hidden||contactRequest||contactsReady)return;
  const t=ticket;
  el('directory').textContent='담당자 명부를 조회하고 있습니다…';
  contactRequest=workspaceRpc('mm_showroom_contacts',{p_brand:el('brand').value}).then(result=>{
   if(t!==ticket||!view.isConnected)return;
   contacts=result;contactsReady=true;directory();destinations();enableEditor(true);edit(matchDestination);
   if(matchDestination&&el('editor').open)f.showroom.focus();
  }).catch(error=>{
   if(t!==ticket||!view.isConnected)return;
   el('directory').textContent='담당자 조회 · '+error.message+' ';
   const retry=document.createElement('button');retry.className='btn';retry.textContent='명부 다시 조회';retry.onclick=loadContacts;el('directory').append(retry);
  }).finally(()=>{if(t===ticket)contactRequest=null;});
 }
 el('editor').ontoggle=loadContacts;
 async function load(){
  const t=++ticket,query=scope();desk=null;receiptFilter='all';el('center').hidden=true;gateChange();loaded=false;rows=[];contacts=[];contactsReady=false;contactRequest=null;matchDestination='';edit();draw();enableEditor(false);el('directory').replaceChildren();destinations();loadContacts();el('orders').innerHTML=querySkeleton;
  const tracker=showQueryProgress(el('feedback'),query.day+' 배송 안내 대상 조회 중…');
  try{
   const orders=await workspaceAction('showroom.notice',{...query,mode:'list'});
   if(t!==ticket||!view.isConnected)return;
   desk=orders.center;rows=orders.records.filter(r=>String(r.id).startsWith('zt-')===practice).map((row,screenIndex)=>({...row,screenIndex}));loaded=true;
  }catch(error){
   if(t===ticket&&view.isConnected){
    el('orders').replaceChildren();
    el('feedback').textContent='배차 조회 · '+error.message+' · 새로고침을 눌러 다시 조회하세요.';
   }
   return;
  }finally{tracker.stop();}
  const oldClient=el('client').value,clients=[...new Set(rows.map(r=>r.customer).filter(Boolean))].sort();
  el('client').innerHTML='<option value="">전체 거래처</option>'+clients.map(c=>'<option value="'+esc(c)+'">'+esc(c)+'</option>').join('');
  if(clients.includes(oldClient))el('client').value=oldClient;
  destinations();el('feedback').textContent='';renderDesk();draw();
 }
 function preview(row){
  if(locked)return;
  const query={...scope(),stage:row.phase},dialog=document.createElement('dialog');dialog.className='kgm-dialog sms-compose';
  dialog.innerHTML='<h3>전시장 문자 발송 확인</h3>'+scopeNote([row])+'<p>'+esc(row.showroom)+' · '+esc(row.manager)+' · 끝 '+esc(row.last4)+'</p><pre aria-live="polite"></pre><button class="btn" data-cancel>닫기</button> <button class="btn btn-primary" data-send>회사 문자 1건 발송</button>';
  const departed=row.phase==='departed',sendButton=dialog.querySelector('[data-send]');
  let eta=null,draft=row.draft;
  if(departed){
   const field=document.createElement('fieldset');field.innerHTML='<legend>도착 예정</legend><label>예정일 <input class="input" type="date" required></label> <button class="btn" data-period="오전">오전 도착</button> <button class="btn" data-period="오후">오후 도착</button>';
   dialog.querySelector('pre').before(field);const date=field.querySelector('input');date.min=query.day;date.value=/^20\d{2}-\d{2}-\d{2}$/.test(row.arrivalDate)&&row.arrivalDate>=query.day?row.arrivalDate:query.day;
   let period='';const update=()=>{eta={day:date.value,period};sendButton.disabled=!period||!date.value||!date.validity.valid;draft=row.draft+(sendButton.disabled?'':'\n도착 예정: '+date.value+' '+period);dialog.querySelector('pre').textContent=draft;
    field.querySelectorAll('button').forEach(b=>{b.setAttribute('aria-pressed',String(period===b.dataset.period));b.classList.toggle('btn-primary',period===b.dataset.period);});};
   field.querySelectorAll('button').forEach(b=>b.onclick=()=>{period=b.dataset.period;update();});date.oninput=update;update();
  }
  dialog.querySelector('pre').textContent=draft;view.append(dialog);dialog.showModal();dialog.onclose=()=>dialog.remove();
  dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
  dialog.querySelector('[data-send]').onclick=async()=>{
   if(locked)return;locked=true;dialog.close();el('feedback').textContent='발송 요청 중…';let msg='';
   try{const result=await workspaceAction('showroom.notice',{...query,mode:'send',id:row.id,draft,eta,orderRevision:row.orderRevision,contactRevision:row.contactRevision,request:crypto.randomUUID()});
    msg=({accepted:'발송사가 접수했습니다.',failed:'발송사가 요청을 거절했습니다. 회사 발신 설정과 수신처를 확인하세요.',uncertain:'발송 결과 확인 중입니다. 중복 발송은 보류합니다.'})[result.state]||'발송 결과를 확인하세요.';
   }catch(e){msg=e.message;}finally{locked=false;await load();el('feedback').textContent=[msg,el('feedback').textContent].filter(Boolean).join(' · ');}
  };
 }
 form.onsubmit=async e=>{e.preventDefault();if(locked||!contactsReady)return;locked=true;const brand=el('brand').value,button=form.querySelector('button');button.disabled=true;
  const data={destination:f.destination.value.trim(),showroom:f.showroom.value.trim(),manager:f.manager.value.trim(),phone:f.phone.value,active:f.active.checked,revision:editingRevision};
  try{await workspaceRpc('mm_showroom_contacts',{p_brand:brand,p_contact:data});await load();el('feedback').textContent=['담당자를 저장했습니다.',el('feedback').textContent].filter(Boolean).join(' ');}
  catch(err){el('feedback').textContent=err.message;button.disabled=false;}finally{locked=false;}
 };
 f.destination.onchange=()=>edit(f.destination.value.trim());
 el('brand').onchange=()=>{phaseFilter='all';el('client').value='';sourceForBrand();load();};
 view.querySelectorAll('[data-make]').forEach(b=>b.onclick=()=>{el('brand').value=b.dataset.make;el('brand').onchange();});
 el('save-channel').onclick=async()=>{
  if(locked||el('save-channel').hidden)return;
  const customer=el('client').value,row=rows.find(r=>r.customer===customer);if(!row)return;
  const button=el('save-channel');locked=true;button.disabled=true;
  try{await workspaceRpc('mm_transport_channels',{p_customer:customer,p_brand:row.ruleBrand,p_channel:el('channel').value});await load();el('feedback').textContent=['거래처 안내 방식을 저장했습니다.',el('feedback').textContent].filter(Boolean).join(' ');}
  catch(err){el('feedback').textContent=err.message;}finally{locked=false;button.disabled=false;}
 };
 el('client').onchange=draw;
 for(const k of ['source','day'])el(k).onchange=load;
 el('check-status').onclick=()=>{if(!locked)load();};
 el('search').oninput=draw;el('refresh').onclick=load;sourceForBrand();if(el('brand').value==='KGM'&&params.get('source')==='dispatch')el('source').value='dispatch';load();
}

