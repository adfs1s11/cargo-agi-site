import {showQueryProgress} from '../../core/query-progress.js';
import {$,esc,openModal,confirmBox,toast,todayStr} from '../../core/utils.js';
import {state} from '../../core/data.js';
import {supabaseMode,workspaceRpc,workspaceProfile} from '../../core/supabase-session.js';
import {sharedCall,sharedOnlineMode} from '../../core/shared-auth.js';
import {customerEndpoint} from '../../core/customer-endpoint.js';
import {productHistoryBrand} from '../../core/brand-policy.js';
import {pageHead,field} from '../components.js';
import {renderShowrooms} from '../showroom-notices.js';
import {renderDeliverySms} from '../delivery-sms.js';
import renderTruckShare from './truck-share.js';
const key=v=>String(v||'').trim(),brandText=g=>g.brands?.length?g.brands.join(' / '):'허용 거래처 전체 브랜드';
export default function renderCustomerShare(view){
 const tabs={passenger:'승용차 조회 링크',truck:'상용트럭 조회 링크',showrooms:'배송 문자 발송',sms:'안내 방식 설정·문안 검토'};
 view.innerHTML='<div class="card card-pad layout-margin-bottom-16px-bf4a21"><div class="row" role="group" aria-label="고객 안내 종류" data-ui-layout="layout-gap-12px-b02502">'+Object.entries(tabs).map(([key,label])=>'<button class="btn" data-kind="'+key+'">'+label+'</button>').join('')+'</div></div>'+Object.keys(tabs).map(key=>'<section data-content="'+key+'" hidden></section>').join('');
 const loaded=new Set(),renderers={showrooms:renderShowrooms,truck:renderTruckShare,sms:renderDeliverySms,passenger:renderPassengerShare};
 function select(key){
   for(const button of view.querySelectorAll('[data-kind]')){const active=button.dataset.kind===key;button.setAttribute('aria-pressed',String(active));button.classList.toggle('btn-primary',active);}
   for(const panel of view.querySelectorAll('[data-content]')){panel.hidden=panel.dataset.content!==key;if(!panel.hidden&&!loaded.has(key)){renderers[key](panel);loaded.add(key);}}
 }
 view.querySelectorAll('[data-kind]').forEach(button=>button.onclick=()=>{const key=button.dataset.kind;if(key==='showrooms'||new URLSearchParams(location.hash.split('?')[1]).get('tab')==='showrooms')location.hash='#/customer-share?tab='+key;else select(key);});
 const requested=new URLSearchParams(location.hash.split('?')[1]).get('tab');select(Object.hasOwn(tabs,requested)?requested:'passenger');
}
function renderPassengerShare(view){
 let favorites=[],grants=[],showArchived=false,loadNumber=0;const selected=new Set();const $=s=>view.querySelector(s);
 view.innerHTML=`${pageHead('거래처 배차 안내','즐겨찾기로 고객별 조회 링크를 간편하게 발급합니다.','<button class="btn btn-ghost" id="favorite-new">즐겨찾기 추가</button><button class="btn btn-primary" id="customer-new">고객 조회 링크 발급</button>')}<div class="insight layout-margin-bottom-16px-bf4a21"><div><b>고객 전용 · 읽기 전용</b><p>정확한 거래처 표기와 허용 브랜드·운송일을 서버에서 확인합니다. 같은 고객이 여러 브랜드를 관리하면 해당 거래처와 브랜드를 함께 선택하세요.</p><p>제공: 운송일·브랜드·차종·VIN·출발지·도착지·대수·배정 상태·담당 기사명·전화번호. 단가·정산·기타 기사 개인정보·내부 메모·다른 거래처 자료는 제외합니다.</p><p>즐겨찾기는 직원 공용 발급 설정입니다. 발급한 주소는 직원 로그인 후 발급 내역의 ‘링크 보기·복사’에서 다시 확인할 수 있습니다. 발급할 때 운송일을 다시 확인하세요. 신규 링크는 기본 7일 유지되며, 링크 설정에서 만료일 지정 또는 해제 전까지 유지로 변경할 수 있습니다.</p></div></div><div class="card card-pad layout-margin-bottom-16px-bf4a21"><div class="row-between"><h3>고객 안내 즐겨찾기</h3><button class="btn btn-ghost" id="customer-refresh">새로고침</button></div><div id="customer-favorites" data-ui-layout="layout-margin-top-12px-0ee7f6">확인 중…</div></div><div class="card card-pad"><h3>발급 내역 관리</h3><div class="row layout-gap-12px-b02502"><label>내역 구분 <select class="select" id="grant-mode"><option value="current">발급 내역</option><option value="archived">삭제 내역</option></select></label><label>검색 <input class="input" id="grant-search" type="search" placeholder="고객 표시명·거래처 검색"></label><button class="btn btn-danger" id="grant-delete" disabled>선택 삭제</button><span id="grant-selected" role="status">0건 선택</span></div><p class="small muted">선택 삭제하면 고객 조회가 즉시 차단됩니다. 삭제 내역에서 목록을 복원할 수 있지만, 해제된 링크는 다시 활성화되지 않습니다.</p><div id="customer-grants" data-ui-layout="layout-margin-top-12px-0ee7f6">확인 중…</div></div>`;
 async function load(){const n=++loadNumber;try{
  if(!sharedOnlineMode())throw Error('공용 서버 연결 후 사용할 수 있습니다.');
  const [g,f]=await Promise.all([sharedCall('customer.grants.list'),sharedCall('customer.favorites.list')]);if(!view.isConnected||n!==loadNumber)return;grants=g.grants;favorites=f.favorites;selected.clear();
  $('#customer-favorites').innerHTML=favorites.length?`<div data-ui-layout="layout-display-grid-6129d9">${favorites.map(f=>`<article class="card card-pad"><h3>${esc(f.label)}</h3><p class="small">${f.customers.map(esc).join(' / ')}</p><p class="small muted">${esc(brandText(f))} · 유효기간 ${f.expiresDays}일</p><button class="btn btn-primary" data-fissue="${esc(f.id)}">이 설정으로 링크 발급</button> <button class="btn btn-ghost btn-sm" data-fedit="${esc(f.id)}">수정</button> <button class="btn btn-ghost btn-sm" data-farchive="${esc(f.id)}">보관</button></article>`).join('')}</div>`:'즐겨찾기를 추가하면 거래처와 브랜드를 매번 다시 선택하지 않아도 됩니다.';
  renderGrantTable();
  bindGrantActions();
  view.querySelectorAll('[data-fissue]').forEach(b=>b.onclick=()=>create(favorites.find(f=>f.id===b.dataset.fissue)));
  view.querySelectorAll('[data-fedit]').forEach(b=>b.onclick=()=>create(favorites.find(f=>f.id===b.dataset.fedit),true));
  view.querySelectorAll('[data-gfavorite]').forEach(b=>b.onclick=()=>{const g=grants.find(g=>g.id===b.dataset.gfavorite);create({label:g.label,customers:g.customers,brands:g.brands},true);});
  view.querySelectorAll('[data-farchive]').forEach(b=>b.onclick=async()=>{if(!await confirmBox('즐겨찾기를 보관할까요? 발급한 링크에는 영향이 없습니다.',{title:'즐겨찾기 보관',ok:'보관'}))return;const f=favorites.find(f=>f.id===b.dataset.farchive);try{b.disabled=true;await sharedCall('customer.favorites.archive',{id:f.id,updatedAt:f.updatedAt});await load();}catch(e){b.disabled=false;toast(e.message,'warn');}});
  view.querySelectorAll('[data-revoke]').forEach(b=>b.onclick=async()=>{if(!await confirmBox('이 링크의 새 조회를 즉시 차단할까요?',{title:'고객 조회 해제',ok:'해제'}))return;try{b.disabled=true;await sharedCall('customer.grants.revoke',{id:b.dataset.revoke});await load();toast('고객 조회 링크를 해제했습니다.','success');}catch(e){b.disabled=false;toast(e.message,'warn');}});
 }catch(e){for(const id of ['customer-favorites','customer-grants']){const a=$('#'+id);if(a)a.innerHTML=`<p class="small text-red">${esc(e.message)} · 서버 연결을 확인하세요.</p>`;}}}
 function bindGrantActions(){
  view.querySelectorAll('[data-contact-account]').forEach(button=>button.onclick=async()=>{
   button.disabled=true;
   try{const {openCustomerContacts}=await import('./customer-contacts.js');await openCustomerContacts(grants.find(g=>g.id===button.dataset.contactAccount));}
   catch(e){toast(e.message,'danger');}finally{button.disabled=false;}
  });
  view.querySelectorAll('[data-linksettings]').forEach(b=>b.onclick=()=>{const g=grants.find(x=>x.id===b.dataset.linksettings);openModal({title:'조회 링크 설정 · 주소 유지',sub:g.label,size:'wide',body:`<p>고객에게 전달한 주소는 바뀌지 않습니다. 허용 거래처·브랜드 범위도 유지됩니다.</p><label>운송일 범위<select class="select" id="ls-mode"><option value="range">기간 지정</option><option value="all" ${g.dateMode==='all'?'selected':''}>전체 기간 · 신규 자료 포함</option></select></label><div class="form-grid"><label>시작일<input class="input" type="date" id="ls-from" value="${esc(g.from)}"></label><label>종료일<input class="input" type="date" id="ls-to" value="${esc(g.to)}"></label></div><label>링크 유지<select class="select" id="ls-expiry"><option value="fixed">만료일 지정</option><option value="manual" ${g.expiryMode==='manual'?'selected':''}>운영자가 해제할 때까지</option></select></label><label>만료일<input class="input" type="date" id="ls-until" value="${esc(g.expiresAt?new Date(g.expiresAt).toLocaleDateString('en-CA',{timeZone:'Asia/Seoul'}):'')}"></label><label class="check"><input type="checkbox" id="ls-confirm">기존 링크 소지자에게 변경한 기간의 자료가 제공됨을 확인했습니다.</label><p id="ls-error" class="text-red small"></p>`,foot:'<button class="btn btn-ghost" data-close>취소</button><button class="btn btn-primary" id="ls-save">주소 유지하고 설정 저장</button>',onMount(el,close){const $=id=>el.querySelector('#'+id),toggle=()=>{$('ls-from').disabled=$('ls-to').disabled=$('ls-mode').value==='all';$('ls-until').disabled=$('ls-expiry').value==='manual';};$('ls-mode').onchange=toggle;$('ls-expiry').onchange=toggle;toggle();$('ls-save').onclick=async e=>{if(!$('ls-confirm').checked){$('ls-error').textContent='변경된 공개 범위를 확인하세요.';return;}e.target.disabled=true;try{await sharedCall('customer.grants.update',{id:g.id,settingsRevision:g.settingsRevision,dateMode:$('ls-mode').value,from:$('ls-from').value,to:$('ls-to').value,expiryMode:$('ls-expiry').value,expiresAt:g.expiresAt&&$('ls-until').value===new Date(g.expiresAt).toLocaleDateString('en-CA',{timeZone:'Asia/Seoul'})?g.expiresAt:($('ls-until').value?$('ls-until').value+'T14:59:59.000Z':'')});close();await load();toast('주소를 유지하고 조회 설정을 변경했습니다.','success');}catch(error){e.target.disabled=false;$('ls-error').textContent=error.message;}};}});});
  view.querySelectorAll('[data-viewlink]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{const g=await sharedCall('customer.grants.link',{id:b.dataset.viewlink});if(g.needsRecovery){openModal({title:'기존 조회 링크 다시 표시',sub:g.label,body:'<p>이전에 한 번만 표시한 주소는 원문을 복원할 수 없습니다.</p><p>같은 거래처·브랜드·운송일·만료일로 다시 확인 가능한 주소를 만듭니다. 고객에게 이미 전달한 기존 주소도 계속 사용할 수 있으며, 조회 해제 시 두 주소가 함께 차단됩니다.</p><p id="cl-error" class="small text-red"></p>',foot:'<button class="btn btn-ghost" data-close>취소</button><button class="btn btn-primary" id="cl-restore">조회 주소 생성</button>',onMount(el,close){el.querySelector('#cl-restore').onclick=async e=>{e.target.disabled=true;try{const r=await sharedCall('customer.grants.restoreLink',{id:g.id});close();showLink(r);await load();}catch(error){e.target.disabled=false;el.querySelector('#cl-error').textContent=error.message;}};}});}else showLink(g);}catch(e){toast(e.message,'warn');}finally{b.disabled=false;}});

  view.querySelectorAll('[data-gfavorite]').forEach(b=>b.onclick=()=>{const g=grants.find(g=>g.id===b.dataset.gfavorite);create({label:g.label,customers:g.customers,brands:g.brands},true);});
  view.querySelectorAll('[data-revoke]').forEach(b=>b.onclick=async()=>{if(!await confirmBox('이 링크의 새 조회를 즉시 차단할까요?',{title:'고객 조회 해제',ok:'해제',danger:true}))return;try{b.disabled=true;await sharedCall('customer.grants.revoke',{id:b.dataset.revoke});await load();toast('고객 조회 링크를 해제했습니다.','success');}catch(e){b.disabled=false;toast(e.message,'warn');}});
 }
 function renderGrantTable(){
  const q=$('#grant-search').value.trim().toLocaleLowerCase(),rows=grants.filter(g=>Boolean(g.archivedAt)===showArchived&&(!q||[g.label,...g.customers].join(' ').toLocaleLowerCase().includes(q)));
  selected.clear();$('#grant-delete').textContent=showArchived?'선택 내역 복원':'선택 삭제';
  $('#customer-grants').innerHTML=rows.length?'<div class="scroll-x"><table class="data"><thead><tr><th><input type="checkbox" id="grant-all" aria-label="표시된 내역 전체 선택"></th><th>직원용 링크 이름 / 거래처</th><th>허용 브랜드</th><th>허용 운송일</th><th>만료</th><th>링크 상태</th><th>관리</th></tr></thead><tbody>'+rows.map(g=>{
   const active=!g.revokedAt&&(g.expiryMode==='manual'||Date.parse(g.expiresAt)>Date.now()),soon=active&&g.expiryMode!=='manual'&&Date.parse(g.expiresAt)-Date.now()<3*86400000;
   return '<tr><td><input type="checkbox" data-grant-select="'+esc(g.id)+'" aria-label="'+esc(g.label)+' 선택"></td><td><b>'+esc(g.label)+'</b><div class="small muted">'+g.customers.map(esc).join('<br>')+'</div></td><td>'+esc(brandText(g))+'</td><td>'+(g.dateMode==='all'?'전체 기간':esc(g.from)+' ~ '+esc(g.to))+'</td><td>'+esc(g.expiryMode==='manual'?'해제 전까지 유지':new Date(g.expiresAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}))+'</td><td>'+(g.archivedAt?'삭제·조회 차단':g.revokedAt?'해제':active?(soon?'만료 임박':'기간 유효'):'만료')+(active?'<div class="small muted">공유 전 접속 확인 필요</div>':'')+'</td><td>'+(showArchived?'발급 기록 보존':(!g.revokedAt?'<button class="btn btn-sm btn-ghost" data-linksettings="'+esc(g.id)+'">링크 설정·기간 수정</button>':'')+'<button class="btn btn-sm btn-ghost" data-gfavorite="'+esc(g.id)+'">즐겨찾기로 저장</button>'+(active?(workspaceProfile()?.role==='admin'?'<button class="btn btn-sm btn-primary" data-contact-account="'+esc(g.id)+'">담당자 계정 관리</button>':'')+'<button class="btn btn-sm btn-ghost" data-viewlink="'+esc(g.id)+'">링크 보기·복사</button><button class="btn btn-sm btn-danger" data-revoke="'+esc(g.id)+'">조회 해제</button>':''))+'</td></tr>';
  }).join('')+'</tbody></table></div>':'<p>조건에 맞는 발급 내역이 없습니다.</p>';
  const sync=()=>{const count=selected.size;$('#grant-selected').textContent=count+'건 선택';$('#grant-delete').disabled=count===0;const all=$('#grant-all');if(all){all.checked=count===rows.length&&count>0;all.indeterminate=count>0&&count<rows.length;}};
  view.querySelectorAll('[data-grant-select]').forEach(c=>c.onchange=()=>{if(c.checked)selected.add(c.dataset.grantSelect);else selected.delete(c.dataset.grantSelect);sync();});
  if($('#grant-all'))$('#grant-all').onchange=e=>{view.querySelectorAll('[data-grant-select]').forEach(c=>{c.checked=e.target.checked;if(c.checked)selected.add(c.dataset.grantSelect);else selected.delete(c.dataset.grantSelect);});sync();};sync();
 }
 $('#grant-search').oninput=()=>{renderGrantTable();bindGrantActions();};
 $('#grant-mode').onchange=e=>{showArchived=e.target.value==='archived';renderGrantTable();bindGrantActions();};
 $('#grant-delete').onclick=async e=>{
  const ids=[...selected],restore=showArchived;if(!ids.length)return;if(ids.length>100){toast('한 번에 100건까지 선택하세요.','warn');return;}
  const names=grants.filter(g=>selected.has(g.id)).map(g=>g.label+' ('+(g.dateMode==='all'?'전체 기간':g.from+' ~ '+g.to)+')').join(' / ');
  if(!await confirmBox(names+' — '+(restore?'선택한 발급 기록을 목록으로 복원합니다. 고객 조회는 계속 차단됩니다.':'선택한 링크의 고객 조회가 즉시 차단되고 삭제 내역으로 이동합니다. 이미 고객에게 공유한 링크도 사용할 수 없게 됩니다.'),{title:restore?'선택 내역 복원':'선택 '+ids.length+'건 삭제',ok:restore?'목록 복원':'삭제 및 조회 차단',danger:!restore}))return;
  e.target.disabled=true;try{await sharedCall('customer.grants.revoke',{ids,...(restore?{restoreArchive:true}:{archive:true})});await load();toast(restore?'발급 기록을 복원했습니다. 조회 해제 상태는 유지됩니다.':'선택 내역을 삭제하고 고객 조회를 차단했습니다.','success');}catch(error){toast(error.message+' · 새로고침 후 처리 상태를 확인하세요.','warn');e.target.disabled=false;}
 };
 function showLink(g){
  const link=new URL('customer/',location.href);link.hash='key='+encodeURIComponent(g.token);
  openModal({title:'고객 전용 조회 링크 · 공유 전 확인',sub:g.label,size:'wide',body:'<p>'+esc(g.customers.join(' / '))+' · '+esc(brandText(g))+'</p><p>운송일 '+(g.dateMode==='all'?'전체 기간':esc(g.from)+' ~ '+esc(g.to))+' · 만료 '+esc(g.expiryMode==='manual'?'해제 전까지 유지':new Date(g.expiresAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}))+'</p><p id="cg-health" role="status">링크 발급 완료 · 고객 첫 화면의 배차를 확인하고 있습니다…</p><textarea class="textarea" readonly hidden rows="4" id="cg-link" aria-label="고객 전용 조회 링크"></textarea><p class="small muted">접속 확인은 확인 시점의 결과입니다. 이후 만료·조회 해제·네트워크 상태에 따라 달라질 수 있습니다.</p>',foot:'<button class="btn btn-ghost" data-close>닫기</button><button class="btn btn-ghost" id="cg-check">접속 다시 확인</button><a class="btn btn-ghost" id="cg-open" target="_blank" rel="noopener noreferrer" hidden>고객 화면 열기</a><button class="btn btn-primary" id="cg-copy" disabled>확인 후 링크 복사</button>',onMount(el){
   const copy=el.querySelector('#cg-copy'),check=el.querySelector('#cg-check'),message=el.querySelector('#cg-health'),input=el.querySelector('#cg-link'),open=el.querySelector('#cg-open');let checkedAt=0;
   async function verify(){copy.disabled=check.disabled=true;open.hidden=input.hidden=true;open.style.display=input.style.display='none';open.removeAttribute('href');input.value='';message.className='small';const progress=showQueryProgress(message,'발급된 링크 · 접속 설정 확인 중…');const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),55000);
    try{const configResponse=await fetch(new URL('shared-access.json',location.href),{cache:'no-store',signal:controller.signal});if(!configResponse.ok)throw Error('조회 연결 설정을 확인하지 못했습니다.');const endpoint=customerEndpoint(await configResponse.json());progress.stage('고객 첫 화면 · 서버 응답 대기 중…');const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action:'customer.read',payload:{token:g.token,limit:1,offset:0}}),cache:'no-store',referrerPolicy:'no-referrer',signal:controller.signal});progress.stage('고객 조회 응답을 확인하는 중…');const result=await response.json();if(!response.ok||!result.ok)throw Error(response.status===429?'조회 요청이 많습니다. 잠시 후 다시 확인하세요.':result.error||'고객 조회가 정상 응답하지 않았습니다.');if(!result.data||!Array.isArray(result.data.rows)||!Number.isFinite(result.data.total))throw Error('조회 응답을 검증하지 못했습니다.');if(!el.isConnected)return;checkedAt=Date.now();message.className='small text-green';message.textContent='접속 확인 완료 · 첫 화면 '+result.data.from+' ~ '+result.data.to+' · '+result.data.total.toLocaleString('ko-KR')+'행 · '+new Date(checkedAt).toLocaleTimeString('ko-KR')+(result.data.total===0?' · 첫 화면 기간에는 배차가 없습니다. 고객 화면에서 다른 운송일을 선택할 수 있습니다.':'');input.value=link.href;input.hidden=open.hidden=false;open.style.display=input.style.display='';open.href=link.href;copy.disabled=false;
    }catch(error){if(el.isConnected){message.className='small text-red';message.textContent=(error.name==='AbortError'?'고객 조회 응답이 지연됩니다.':error.message)+' 링크는 발급되어 있습니다. 이 창의 ‘접속 다시 확인’ 또는 발급 내역의 ‘링크 보기·복사’를 이용하세요.';}}finally{progress.stop();clearTimeout(timer);check.disabled=false;}
   }
   check.onclick=verify;copy.onclick=async()=>{if(Date.now()-checkedAt>60000){await verify();if(copy.disabled)return;}try{await navigator.clipboard.writeText(link.href);toast('접속 확인한 고객 링크를 복사했습니다.','success');}catch{input.select();toast('선택한 주소를 복사하세요.','warn');}};verify();
  }});
 }
 let preparingForm=false;
 async function create(initial={},favorite=false){
  if(preparingForm)return;
  let catalog=state.dispatch;
  if(supabaseMode()){
   preparingForm=true;
   const status=document.createElement('p');
   status.setAttribute('role','status');
   status.textContent='발급 범위 선택에 필요한 과거 거래처와 브랜드를 확인하고 있습니다…';
   view.prepend(status);
   try{catalog=await workspaceRpc('tms_dispatch_party_catalog');}
   catch(error){toast(error.message,'warn');return;}
   finally{preparingForm=false;status.remove();}
   if(!view.isConnected||view.hidden)return;
  }
  const customers=[...new Set([...catalog.map(r=>key(r.customer)).filter(Boolean),...(initial.customers||[])])].sort((a,b)=>a.localeCompare(b,'ko'));
  openModal({title:favorite?(initial.id?'즐겨찾기 수정':'고객 안내 즐겨찾기 추가'):'고객 전용 조회 링크 발급',sub:favorite?'거래처·브랜드·유효기간 설정을 공용으로 저장합니다.':'운송일은 고객에게 보여줄 배차 기간입니다. 링크 유효기간은 발급한 시각부터 계산합니다.',size:'wide',body:`<div class="form-grid">${field('직원용 링크 이름',`<input class="input" id="cg-label" maxlength="100" value="${esc(initial.label||'')}" placeholder="예: 고객사 배차 현황">`,{full:true})}${field('허용 거래처 표기',`<select class="select" id="cg-customers" multiple size="6" data-ui-layout="layout-height-150px-767250">${customers.map(c=>`<option value="${esc(c)}" ${(initial.customers||[]).includes(c)?'selected':''}>${esc(c)}</option>`).join('')}</select><p class="small muted">같은 고객사의 여러 표기는 복수 선택하세요. 브랜드만으로 다른 거래처까지 묶지 않습니다.</p>`,{full:true})}${field('허용 브랜드','<div id="cg-brands"></div><p class="small muted">고객은 허용된 브랜드 중 전체 또는 개별 브랜드로 조회합니다. 분류가 불명확한 차량은 기타로 표시됩니다.</p>',{full:true})}${favorite?'':field('운송일 시작',`<input class="input" id="cg-from" type="date" value="${state.workdate||todayStr()}">`)+field('운송일 종료',`<input class="input" id="cg-to" type="date" value="${state.workdate||todayStr()}">`)}${field('링크 유효기간',`<select class="select" id="cg-expiry">${[1,7,30].map(d=>`<option value="${d}" ${d===(initial.expiresDays||7)?'selected':''}>${d}일</option>`).join('')}</select>`)}</div>${favorite?'':'<label class="check layout-margin-top-16px-92c18f"><input type="checkbox" id="cg-confirm">선택한 거래처·브랜드·기간과 전달 범위를 확인했습니다.</label>'}<p id="cg-error" class="small text-red"></p>`,foot:`<button class="btn btn-ghost" data-close>취소</button>${favorite?'<button class="btn btn-primary" id="cg-save">즐겨찾기 저장</button>':'<button class="btn btn-ghost" id="cg-save">이 설정을 즐겨찾기로 저장</button><button class="btn btn-primary" id="cg-create" disabled>확인한 범위로 발급</button>'}`,onMount(el,close){
   const selected=()=>[...el.querySelector('#cg-customers').selectedOptions].map(o=>o.value),checks=()=>[...el.querySelectorAll('[data-brand]:checked')].map(e=>e.value);
   function invalidate(){if(!favorite){el.querySelector('#cg-confirm').checked=false;el.querySelector('#cg-create').disabled=true;}}
   function updateBrands(preferred){const set=new Set(selected()),available=[...new Set(catalog.filter(r=>set.has(key(r.customer))).map(productHistoryBrand))].sort();el.querySelector('#cg-brands').innerHTML=available.length?available.map(b=>`<label data-ui-layout="layout-display-inline-flex-bee73a"><input type="checkbox" data-brand value="${esc(b)}" ${!preferred||preferred.includes(b)?'checked':''}>${esc(b)}</label>`).join(''):'<p class="small muted">거래처를 먼저 선택하세요.</p>';}
   updateBrands(initial.brands);el.querySelector('#cg-customers').onchange=()=>{updateBrands();invalidate();};el.querySelector('#cg-brands').onchange=invalidate;
   if(!favorite){
    el.querySelector('#cg-confirm').onchange=e=>el.querySelector('#cg-create').disabled=!e.target.checked;
    for(const id of ['cg-from','cg-to','cg-expiry'])el.querySelector('#'+id).addEventListener('change',invalidate);
   }
   const config=()=>{const p={label:el.querySelector('#cg-label').value.trim(),customers:selected(),brands:checks(),expiresDays:Number(el.querySelector('#cg-expiry').value)};if(!p.customers.length||!p.brands.length)throw Error('거래처와 브랜드를 각각 1개 이상 선택하세요.');return p;};
   el.querySelector('#cg-save').onclick=async e=>{e.target.disabled=true;try{const p=config();if(favorite&&initial.id){p.id=initial.id;p.updatedAt=initial.updatedAt;}await sharedCall('customer.favorites.save',p);await load();toast('고객 안내 즐겨찾기를 저장했습니다.','success');if(favorite)close();}catch(error){el.querySelector('#cg-error').textContent=error.message;}finally{e.target.disabled=false;}};
   if(!favorite)el.querySelector('#cg-create').onclick=async e=>{
    const button=e.currentTarget,message=el.querySelector('#cg-error');
    if(button.disabled||!el.querySelector('#cg-confirm').checked)return;
    button.disabled=true;
    const inputs=[...el.querySelectorAll('input,select,#cg-save')].filter(input=>!input.disabled);
    try{
     const scope=config(),from=el.querySelector('#cg-from').value,to=el.querySelector('#cg-to').value;
     if(scope.customers.length>10)throw Error('허용 거래처는 한 링크에 최대 10개까지 선택할 수 있습니다.');
     if(scope.brands.length>30)throw Error('허용 브랜드는 최대 30개까지 선택할 수 있습니다.');
     if(!from||!to||from>to)throw Error('운송일 시작일과 종료일을 확인하세요.');
     button.textContent='발급 중…';inputs.forEach(input=>{input.disabled=true;});
     message.textContent='';
     const result=await sharedCall('customer.grants.create',{...scope,from,to});
     close();showLink(result);void load();
    }catch(error){
     inputs.forEach(input=>{input.disabled=false;});
     button.textContent='확인한 범위로 발급';
     button.disabled=!el.querySelector('#cg-confirm').checked;
     message.textContent=error.message;
    }
   };
  }});
 }
 $('#customer-new').onclick=()=>create();$('#favorite-new').onclick=()=>create({},true);$('#customer-refresh').onclick=load;load();
}

