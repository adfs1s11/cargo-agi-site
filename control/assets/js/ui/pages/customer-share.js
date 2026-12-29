import {showQueryProgress,querySkeleton} from '../../core/query-progress.js';
import {customerEndpoint} from '../../core/customer-endpoint.js';
import renderMail from './zeekr-mail.js';
import {matchMany} from '../../core/multi-search.js';
import {$,esc,openModal,confirmBox,toast,todayStr} from '../../core/utils.js';
import {orderCustomer,partyKey} from '../../core/billing-names.js';
import {state} from '../../core/data.js';
import {supabaseMode,workspaceRpc,workspaceProfile,workspaceSession} from '../../core/supabase-session.js';
import {sharedCall,sharedOnlineMode} from '../../core/shared-auth.js';
import {productHistoryBrand} from '../../core/brand-policy.js';
import {pageHead,field} from '../components.js';
import {renderShowrooms} from '../showroom-notices.js';
import {renderDeliverySms} from '../delivery-sms.js';
import renderTruckShare from './truck-share.js';
import renderInquiries from './customer-inquiries.js';
const key=v=>String(v||'').trim(),brandText=g=>g.brands?.length?g.brands.join(' / '):'허용 거래처 전체 브랜드';
// Customer grants retain exact source strings. A display group is never itself a permission.
function customerChooser(catalog,initial){
 const groups=new Map(),selected=new Set(initial.customers||[]);
 for(const r of catalog){
  const name=key(r.customer),registered=key(r.party);
  if(!name)continue;
  const id=registered?'party:'+registered:'review:'+partyKey(name);
  if(!groups.has(id))groups.set(id,{name:registered||orderCustomer(name),registered:!!registered,labels:new Set()});
  groups.get(id).labels.add(name);
 }
 const sorted=[...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,'ko'));
 const known=new Set(catalog.map(r=>key(r.customer)));
 const missing=[...selected].filter(n=>!known.has(n));
 const section=registered=>sorted.filter(g=>g.registered===registered).map(g=>{
   const labels=[...g.labels].sort(),open=labels.some(n=>selected.has(n));
   return '<div data-client class="card card-pad"><label class="check"><input type="checkbox" data-parent> <strong>'+esc(g.name)+'</strong></label>'+
    '<div data-aliases '+(open?'':'hidden')+'><small>허용할 배차 원문</small>'+
    labels.map(name=>'<label class="check"><input type="checkbox" data-label '+(registered?'':'data-review ')+(selected.has(name)?'checked ':'')+'value="'+esc(name)+'"> '+esc(name)+'</label>').join('')+'</div></div>';
 }).join('');
 const review=section(false),reviewOpen=sorted.some(g=>!g.registered&&[...g.labels].some(n=>selected.has(n)));
 return '<section id="cg-customers">'+(missing.length?'<p class="text-red">기존 범위 중 현재 발급할 수 없는 표기가 '+missing.length+'개 있습니다. 허용 대상을 다시 확인하세요.</p>':'')+
 '<p class="small">등록 매출처를 선택한 뒤 공개할 배차 원문을 확인하세요. 날짜·미청구·회송 등은 제외됩니다.</p>'+
 '<div class="form-grid">'+(section(true)||'연결된 매출처가 없습니다.')+'</div>'+
 (review?'<details '+(reviewOpen?'open':'')+'><summary class="btn btn-ghost">미등록 거래처 확인 · '+sorted.filter(g=>!g.registered).length+'곳</summary><p>실제 거래처인 경우에만 선택하세요. 확인은 이번 발급 또는 즐겨찾기 저장에만 사용하며 매출처 등록은 별도입니다.</p><div class="form-grid">'+review+'</div></details>':'')+
 '<label id="cg-review-box" hidden><input type="checkbox" id="cg-review"> 미등록 표기가 실제 거래처이며 선택한 배차를 공유해도 됨을 확인했습니다.</label><p data-scope class="small" role="status"></p></section>';
}
function bindCustomers(el){
 const box=el.querySelector('#cg-customers');
 const values=s=>[...box.querySelectorAll(s)].map(x=>x.value);
 const selected=()=>values('[data-label]:checked'),unregistered=()=>values('[data-review]:checked');
 function sync(){
  for(const group of box.querySelectorAll('[data-client]')){
   const parent=group.querySelector('[data-parent]'),n=group.querySelectorAll('[data-label]:checked').length;
   parent.checked=n>0;parent.indeterminate=n>0&&n<group.querySelectorAll('[data-label]').length;
   group.querySelector('[data-aliases]').hidden=n===0;
  }
  el.querySelector('#cg-review-box').hidden=!unregistered().length;
  box.querySelector('[data-scope]').textContent=selected().length?'공개 대상 배차 표기 · '+selected().join(' / '):'거래처를 선택하세요.';
 }
 sync();
 box.addEventListener('change',e=>{
  if(e.target.matches('[data-parent]')){
   for(const c of e.target.closest('[data-client]').querySelectorAll('[data-label]'))c.checked=e.target.checked;
  }
  if(!e.target.matches('#cg-review'))el.querySelector('#cg-review').checked=false;
  sync();
 });
 async function verify(){
  const labels=unregistered();
  if(!labels.length)return;
  if(!el.querySelector('#cg-review').checked)throw Error('미등록 거래처 확인란을 체크하세요.');
  const result=await workspaceRpc('mm_customer_link_catalog',{p_review:labels});
  if(result?.verified!==true)throw Error('거래처 확인을 다시 진행하세요.');
 }
 return {selected,verify};
}

export default function renderCustomerShare(view){
 const tabs={passenger:'승용차 조회 링크',truck:'상용트럭 조회 링크',showrooms:'배송 문자 발송',zmail:'운송 요청 메일 자동 대조',sms:'안내 방식 설정·문안 검토'};
 const profile=workspaceProfile();
 if(supabaseMode()&&['admin','dispatch','safety'].includes(profile?.role)&&!profile.blockedMenus?.includes('customer-share'))tabs.inquiries='고객 문의함';
 view.innerHTML='<div class="card card-pad layout-margin-bottom-16px-bf4a21"><div class="row" role="group" aria-label="고객 안내 종류" data-ui-layout="layout-gap-12px-b02502">'+Object.entries(tabs).map(([key,label])=>'<button class="btn" data-kind="'+key+'">'+label+'</button>').join('')+'</div></div>'+Object.keys(tabs).map(key=>'<section data-content="'+key+'" hidden></section>').join('');
 const loaded=new Set(),renderers={showrooms:renderShowrooms,zmail:renderMail,truck:renderTruckShare,sms:renderDeliverySms,passenger:renderPassengerShare,inquiries:renderInquiries};
 function select(key){
   const inbox=view.querySelector('[data-content="inquiries"]');
   if(inbox&&key!=='inquiries'){inbox.replaceChildren();loaded.delete('inquiries');}
   for(const button of view.querySelectorAll('[data-kind]')){const active=button.dataset.kind===key;button.setAttribute('aria-pressed',String(active));button.classList.toggle('btn-primary',active);}
   for(const panel of view.querySelectorAll('[data-content]')){panel.hidden=panel.dataset.content!==key;if(!panel.hidden&&!loaded.has(key)){renderers[key](panel);loaded.add(key);}}
 }
 view.querySelectorAll('[data-kind]').forEach(button=>button.onclick=()=>{const key=button.dataset.kind;if([key,new URLSearchParams(location.hash.split('?')[1]).get('tab')].some(v=>['showrooms','zmail'].includes(v)))location.hash='#/customer-share?tab='+key;else select(key);});
 const requested=new URLSearchParams(location.hash.split('?')[1]).get('tab');select(Object.hasOwn(tabs,requested)?requested:'passenger');
}
function renderPassengerShare(view){
 let partyNames={};
 const partyTitle=c=>Object.hasOwn(partyNames,partyKey(c))&&partyNames[partyKey(c)]||orderCustomer(c);
 const partyTitles=list=>[...new Set(list.map(partyTitle))];
 let ownerView=false,accountCounts=null,favorites=[],grants=[],showArchived=false,loadNumber=0;const selected=new Set();const $=s=>view.querySelector(s);
 view.innerHTML=`${pageHead('거래처 배차 안내','즐겨찾기로 고객별 조회 링크를 간편하게 발급합니다.','<button class="btn btn-ghost" id="favorite-new">즐겨찾기 추가</button><button class="btn btn-primary" id="customer-new">고객 조회 링크 발급</button>')}<div class="insight layout-margin-bottom-16px-bf4a21"><div><b>고객 전용 · 읽기 전용</b><p>정확한 거래처 표기와 허용 브랜드·운송일을 서버에서 확인합니다. 같은 고객이 여러 브랜드를 관리하면 해당 거래처와 브랜드를 함께 선택하세요.</p><p>제공: 운송일·브랜드·차종·VIN·출발지·도착지·대수·배정 상태·담당 기사명·전화번호. 단가·정산·기타 기사 개인정보·내부 메모·다른 거래처 자료는 제외합니다.</p><p>즐겨찾기는 직원 공용 발급 설정입니다. 발급한 주소는 직원 로그인 후 발급 내역의 ‘링크 보기·복사’에서 다시 확인할 수 있습니다. 발급할 때 운송일을 다시 확인하세요. 신규 링크는 기본 7일 유지되며, 링크 설정에서 만료일 지정 또는 해제 전까지 유지로 변경할 수 있습니다.</p></div></div><div class="card card-pad layout-margin-bottom-16px-bf4a21"><div class="row-between"><h3>고객 안내 즐겨찾기</h3><button class="btn btn-ghost" id="customer-refresh">새로고침</button></div><div id="customer-favorites" data-ui-layout="layout-margin-top-12px-0ee7f6">확인 중…</div></div><div class="card card-pad"><h3>발급 내역 관리</h3><div class="row layout-gap-12px-b02502"><label>내역 구분 <select class="select" id="grant-mode"><option value="current">발급 내역</option><option value="archived">삭제 내역</option></select></label><label>검색 <input class="input" id="grant-search" type="search" placeholder="고객 표시명·거래처 검색"></label><button class="btn btn-danger" id="grant-delete" disabled>선택 삭제</button><span id="grant-selected" role="status">0건 선택</span></div><p class="small muted">선택 삭제하면 고객 조회가 즉시 차단됩니다. 삭제 내역에서 목록을 복원할 수 있지만, 해제된 링크는 다시 활성화되지 않습니다.</p><div id="customer-grants" data-ui-layout="layout-margin-top-12px-0ee7f6">확인 중…</div></div>`;
 async function load(){
  const n=++loadNumber;
  const list=$('#customer-grants');
  if(n===1)$('#customer-favorites').innerHTML=querySkeleton;
  const tracker=n===1?showQueryProgress(list,'고객 조회 링크와 즐겨찾기 확인 중…'):null;
  try{
  if(!sharedOnlineMode())throw Error('공용 서버 연결 후 사용할 수 있습니다.');
  const [owner,g,f,counts,names]=await Promise.all([
 workspaceProfile()?.role==='admin'?workspaceRpc('mm_customer_owner_view',{},{timeoutMs:5000}).catch(()=>null):null,
sharedCall('customer.grants.list'),sharedCall('customer.favorites.list'),['admin','dispatch','safety'].includes(workspaceProfile()?.role)?workspaceRpc('mm_customer_account_counts').catch(()=>null):null,workspaceRpc('mm_order_party_names',{}, {timeoutMs:4000}).catch(()=>({}))]);if(!view.isConnected||n!==loadNumber)return;partyNames=names||{};ownerView=owner?.allowed===true;accountCounts=counts;grants=g.grants;favorites=f.favorites;selected.clear();
  $('#customer-favorites').innerHTML=favorites.length?`<div data-ui-layout="layout-display-grid-6129d9">${favorites.map(f=>`<article class="card card-pad"><h3>${esc(f.label)}</h3><p class="small">${partyTitles(f.customers).map(esc).join(' / ')}</p><p class="small muted">${esc(brandText(f))} · 유효기간 ${f.expiresDays}일</p><button class="btn btn-primary" data-fissue="${esc(f.id)}">이 설정으로 링크 발급</button> <button class="btn btn-ghost btn-sm" data-fedit="${esc(f.id)}">수정</button> <button class="btn btn-ghost btn-sm" data-farchive="${esc(f.id)}">보관</button></article>`).join('')}</div>`:'즐겨찾기를 추가하면 거래처와 브랜드를 매번 다시 선택하지 않아도 됩니다.';
  renderGrantTable();
  bindGrantActions();
  view.querySelectorAll('[data-fissue]').forEach(b=>b.onclick=()=>create(favorites.find(f=>f.id===b.dataset.fissue)));
  view.querySelectorAll('[data-fedit]').forEach(b=>b.onclick=()=>create(favorites.find(f=>f.id===b.dataset.fedit),true));
  view.querySelectorAll('[data-gfavorite]').forEach(b=>b.onclick=()=>{const g=grants.find(g=>g.id===b.dataset.gfavorite);create({label:g.label,customers:g.customers,brands:g.brands},true);});
  view.querySelectorAll('[data-farchive]').forEach(b=>b.onclick=async()=>{if(!await confirmBox('즐겨찾기를 보관할까요? 발급한 링크에는 영향이 없습니다.',{title:'즐겨찾기 보관',ok:'보관'}))return;const f=favorites.find(f=>f.id===b.dataset.farchive);try{b.disabled=true;await sharedCall('customer.favorites.archive',{id:f.id,updatedAt:f.updatedAt});await load();}catch(e){b.disabled=false;toast(e.message,'warn');}});
  view.querySelectorAll('[data-revoke]').forEach(b=>b.onclick=async()=>{if(!await confirmBox('이 링크의 새 조회를 즉시 차단할까요?',{title:'고객 조회 해제',ok:'해제'}))return;try{b.disabled=true;await sharedCall('customer.grants.revoke',{id:b.dataset.revoke});await load();toast('고객 조회 링크를 해제했습니다.','success');}catch(e){b.disabled=false;toast(e.message,'warn');}});
 }catch(e){if(n!==loadNumber||!view.isConnected)return;for(const id of ['customer-favorites','customer-grants']){const a=$('#'+id);if(a)a.innerHTML=`<p class="small text-red">${esc(e.message)} · 서버 연결을 확인하세요.</p>`;}}finally{tracker?.stop();}}
 function bindGrantActions(){
  view.querySelectorAll('[data-contact-account]').forEach(button=>button.onclick=async()=>{
   button.disabled=true;
   try{const {openCustomerContacts}=await import('./customer-contacts.js');await openCustomerContacts(grants.find(g=>g.id===button.dataset.contactAccount),load);}
   catch(e){toast(e.message,'danger');}finally{button.disabled=false;}
  });
  view.querySelectorAll('[data-linksettings]').forEach(b=>b.onclick=()=>{const g=grants.find(x=>x.id===b.dataset.linksettings);openModal({title:'조회 링크 설정 · 주소 유지',sub:g.label,size:'wide',body:`<p>고객에게 전달한 주소는 바뀌지 않습니다. 허용 거래처·브랜드 범위도 유지됩니다.</p><label>운송일 범위<select class="select" id="ls-mode"><option value="range">기간 지정</option><option value="all" ${g.dateMode==='all'?'selected':''}>전체 기간 · 신규 자료 포함</option></select></label><div class="form-grid"><label>시작일<input class="input" type="date" id="ls-from" value="${esc(g.from)}"></label><label>종료일<input class="input" type="date" id="ls-to" value="${esc(g.to)}"></label></div><label>링크 유지<select class="select" id="ls-expiry"><option value="fixed">만료일 지정</option><option value="manual" ${g.expiryMode==='manual'?'selected':''}>운영자가 해제할 때까지</option></select></label><label>만료일<input class="input" type="date" id="ls-until" value="${esc(g.expiresAt?new Date(g.expiresAt).toLocaleDateString('en-CA',{timeZone:'Asia/Seoul'}):'')}"></label><label class="check"><input type="checkbox" id="ls-confirm">이 거래처의 인증된 고객에게 변경한 운송일 범위를 적용합니다.</label><p id="ls-error" class="text-red small"></p>`,foot:'<button class="btn btn-ghost" data-close>취소</button><button class="btn btn-primary" id="ls-save">주소 유지하고 설정 저장</button>',onMount(el,close){const $=id=>el.querySelector('#'+id),toggle=()=>{$('ls-from').disabled=$('ls-to').disabled=$('ls-mode').value==='all';$('ls-until').disabled=$('ls-expiry').value==='manual';};$('ls-mode').onchange=toggle;$('ls-expiry').onchange=toggle;toggle();$('ls-save').onclick=async e=>{if(!$('ls-confirm').checked){$('ls-error').textContent='변경된 공개 범위를 확인하세요.';return;}e.target.disabled=true;try{await sharedCall('customer.grants.update',{id:g.id,settingsRevision:g.settingsRevision,dateMode:$('ls-mode').value,from:$('ls-from').value,to:$('ls-to').value,expiryMode:$('ls-expiry').value,expiresAt:g.expiresAt&&$('ls-until').value===new Date(g.expiresAt).toLocaleDateString('en-CA',{timeZone:'Asia/Seoul'})?g.expiresAt:($('ls-until').value?$('ls-until').value+'T14:59:59.000Z':'')});close();await load();toast('주소를 유지하고 조회 설정을 변경했습니다.','success');}catch(error){e.target.disabled=false;$('ls-error').textContent=error.message;}};}});});
  view.querySelectorAll('[data-preview-grant]').forEach(b=>b.onclick=()=>{const g=grants.find(x=>x.id===b.dataset.previewGrant);if(g&&ownerView)previewCustomer(g,view)});
  view.querySelectorAll('[data-viewlink]').forEach(button=>button.onclick=()=>{
   const grant=grants.find(g=>g.id===button.dataset.viewlink);
   if(grant)showLink(grant);
  });
  view.querySelectorAll('[data-gfavorite]').forEach(b=>b.onclick=()=>{const g=grants.find(g=>g.id===b.dataset.gfavorite);create({label:g.label,customers:g.customers,brands:g.brands},true);});
  view.querySelectorAll('[data-revoke]').forEach(b=>b.onclick=async()=>{if(!await confirmBox('이 링크의 새 조회를 즉시 차단할까요?',{title:'고객 조회 해제',ok:'해제',danger:true}))return;try{b.disabled=true;await sharedCall('customer.grants.revoke',{id:b.dataset.revoke});await load();toast('고객 조회 링크를 해제했습니다.','success');}catch(e){b.disabled=false;toast(e.message,'warn');}});
 }
 function renderGrantTable(){
  const q=$('#grant-search').value.trim().toLocaleLowerCase(),rows=grants.filter(g=>Boolean(g.archivedAt)===showArchived&&(!q||matchMany([g.label,...g.customers,...partyTitles(g.customers)].join(' ').toLocaleLowerCase(), q)));
  selected.clear();$('#grant-delete').textContent=showArchived?'선택 내역 복원':'선택 삭제';
  $('#customer-grants').innerHTML=rows.length?'<div class="scroll-x"><table class="data"><thead><tr><th><input type="checkbox" id="grant-all" aria-label="표시된 내역 전체 선택"></th><th>직원용 링크 이름 / 거래처</th><th>허용 브랜드</th><th>허용 운송일</th><th>만료</th><th>링크 상태</th><th>사용 가능한 담당자 계정</th><th>관리</th></tr></thead><tbody>'+rows.map(g=>{
   const active=!g.revokedAt&&(g.expiryMode==='manual'||Date.parse(g.expiresAt)>Date.now()),soon=active&&g.expiryMode!=='manual'&&Date.parse(g.expiresAt)-Date.now()<3*86400000;
   return '<tr><td><input type="checkbox" data-grant-select="'+esc(g.id)+'" aria-label="'+esc(g.label)+' 선택"></td><td><b>'+esc(g.label)+'</b><div class="small muted">'+partyTitles(g.customers).map(esc).join('<br>')+'<details><summary>허용 원문</summary>'+g.customers.map(esc).join('<br>')+'</details>'+'</div></td><td>'+esc(brandText(g))+'</td><td>'+(g.dateMode==='all'?'전체 기간':esc(g.from)+' ~ '+esc(g.to))+'</td><td>'+esc(g.expiryMode==='manual'?'해제 전까지 유지':new Date(g.expiresAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}))+'</td><td>'+(g.archivedAt?'삭제·조회 차단':g.revokedAt?'해제':active?(soon?'만료 임박':'기간 유효'):'만료')+(active?'<div class="small muted">로그인 · 문자 인증 필수</div>':'')+'</td><td>'+(accountCounts===null?'미확인':'<span class="badge '+(accountCounts[g.id]?'green':'red')+'">'+Number(accountCounts[g.id]||0)+'명</span>')+'</td><td>'+(showArchived?'발급 기록 보존':(!g.revokedAt?'<button class="btn btn-sm btn-ghost" data-linksettings="'+esc(g.id)+'">링크 설정·기간 수정</button>':'')+'<button class="btn btn-sm btn-ghost" data-gfavorite="'+esc(g.id)+'">즐겨찾기로 저장</button>'+(active?(workspaceProfile()?.role==='admin'?'<button class="btn btn-sm btn-primary" data-contact-account="'+esc(g.id)+'">'+(accountCounts!==null&&!accountCounts[g.id]?'계정 발급':'담당자 계정 관리')+'</button>':'')+(ownerView?'<button class="btn btn-sm btn-primary" data-preview-grant="'+esc(g.id)+'">고객 화면 바로보기</button>':'')+'<button class="btn btn-sm btn-ghost" data-viewlink="'+esc(g.id)+'">링크 보기·복사</button><button class="btn btn-sm btn-danger" data-revoke="'+esc(g.id)+'">조회 해제</button>':''))+'</td></tr>';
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
  const link=new URL('customer/',location.href);
  link.hash=new URLSearchParams({scope:g.id}).toString();
  openModal({title:'고객 조회 링크',sub:g.label,body:
   '<p>'+esc(g.customers.join(' / '))+' · '+esc(brandText(g))+'</p><label>전달할 주소<input readonly class="input" id="cg-link" value="'+esc(link.href)+'"></label>'+
   '<p>고객은 이 거래처에 등록된 아이디와 비밀번호를 입력하고 휴대폰 문자 인증을 마쳐야 배차를 볼 수 있습니다.</p>',
   foot:(ownerView?'<button class="btn btn-primary" id="cg-preview">고객 화면 바로보기</button>':'')+'<button class="btn btn-ghost" data-close>닫기</button><a class="btn btn-ghost" target="_blank" rel="noopener noreferrer" href="'+esc(link.href)+'">고객 로그인 화면 열기</a>'+
    (navigator.share?'<button class="btn btn-ghost" id="cg-share">공유</button>':'')+'<button class="btn btn-primary" id="cg-copy">링크 복사</button>',
   onMount(el){
    const input=el.querySelector('#cg-link');
    function selectLink(){input.focus();input.select();toast('주소를 선택했습니다. 복사해서 전달하세요.','warn');}
    if(ownerView)el.querySelector('#cg-preview').onclick=()=>previewCustomer(g,view);
    el.querySelector('#cg-copy').onclick=async()=>{try{await navigator.clipboard.writeText(link.href);toast('고객 조회 링크를 복사했습니다.','success');}catch{selectLink();}};
    const share=el.querySelector('#cg-share');
    if(share)share.onclick=async()=>{try{await navigator.share({title:'M&M통운 고객 배차 조회',url:link.href});}catch(error){if(error.name!=='AbortError')selectLink();}};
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
   try{catalog=await workspaceRpc('mm_customer_link_catalog');}
   catch(error){toast(error.message,'warn');return;}
   finally{preparingForm=false;status.remove();}
   if(!view.isConnected||view.hidden)return;
  }
  openModal({title:favorite?(initial.id?'즐겨찾기 수정':'고객 안내 즐겨찾기 추가'):'고객 전용 조회 링크 발급',sub:favorite?'거래처·브랜드·유효기간 설정을 공용으로 저장합니다.':'운송일은 고객에게 보여줄 배차 기간입니다. 링크 유효기간은 발급한 시각부터 계산합니다.',size:'wide',body:`<div class="form-grid">${field('직원용 링크 이름',`<input class="input" id="cg-label" maxlength="100" value="${esc(initial.label||'')}" placeholder="예: 고객사 배차 현황">`,{full:true})}<div class="full"><strong>허용 거래처</strong>${customerChooser(catalog,initial)}</div>${field('허용 브랜드','<div id="cg-brands"></div><p class="small muted">고객은 허용된 브랜드 중 전체 또는 개별 브랜드로 조회합니다. 분류가 불명확한 차량은 기타로 표시됩니다.</p>',{full:true})}${favorite?'':field('운송일 시작',`<input class="input" id="cg-from" type="date" value="${state.workdate||todayStr()}">`)+field('운송일 종료',`<input class="input" id="cg-to" type="date" value="${state.workdate||todayStr()}">`)}${field('링크 유효기간',`<select class="select" id="cg-expiry">${[1,7,30].map(d=>`<option value="${d}" ${d===(initial.expiresDays||7)?'selected':''}>${d}일</option>`).join('')}</select>`)}</div>${favorite?'':'<label class="check layout-margin-top-16px-92c18f"><input type="checkbox" id="cg-confirm">선택한 거래처·브랜드·기간과 전달 범위를 확인했습니다.</label>'}<p id="cg-error" class="small text-red"></p>`,foot:`<button class="btn btn-ghost" data-close>취소</button>${favorite?'<button class="btn btn-primary" id="cg-save">즐겨찾기 저장</button>':'<button class="btn btn-ghost" id="cg-save">이 설정을 즐겨찾기로 저장</button><button class="btn btn-primary" id="cg-create" disabled>확인한 범위로 발급</button>'}`,onMount(el,close){
   const {selected,verify}=bindCustomers(el),checks=()=>[...el.querySelectorAll('[data-brand]:checked')].map(e=>e.value);
   function invalidate(){if(!favorite){el.querySelector('#cg-confirm').checked=false;el.querySelector('#cg-create').disabled=true;}}
   function updateBrands(preferred){const set=new Set(selected()),available=[...new Set(catalog.filter(r=>set.has(key(r.customer))).map(productHistoryBrand))].sort();el.querySelector('#cg-brands').innerHTML=available.length?available.map(b=>`<label data-ui-layout="layout-display-inline-flex-bee73a"><input type="checkbox" data-brand value="${esc(b)}" ${!preferred||preferred.includes(b)?'checked':''}>${esc(b)}</label>`).join(''):'<p class="small muted">거래처를 먼저 선택하세요.</p>';}
   updateBrands(initial.brands);el.querySelector('#cg-customers').onchange=e=>{if(e.target.id!=='cg-review')updateBrands();invalidate();};el.querySelector('#cg-brands').onchange=invalidate;
   if(!favorite){
    el.querySelector('#cg-confirm').onchange=e=>el.querySelector('#cg-create').disabled=!e.target.checked;
    for(const id of ['cg-from','cg-to','cg-expiry'])el.querySelector('#'+id).addEventListener('change',invalidate);
   }
   const config=()=>{const p={label:el.querySelector('#cg-label').value.trim(),customers:selected(),brands:checks(),expiresDays:Number(el.querySelector('#cg-expiry').value)};if(p.customers.length>10)throw Error('배차 원문 표기는 한 번에 최대 10개까지 허용됩니다.');if(!p.customers.length||!p.brands.length)throw Error('거래처와 브랜드를 각각 1개 이상 선택하세요.');return p;};
   el.querySelector('#cg-save').onclick=async e=>{e.target.disabled=true;try{const p=config();await verify();if(favorite&&initial.id){p.id=initial.id;p.updatedAt=initial.updatedAt;}await sharedCall('customer.favorites.save',p);await load();toast('고객 안내 즐겨찾기를 저장했습니다.','success');if(favorite)close();}catch(error){el.querySelector('#cg-error').textContent=error.message;}finally{e.target.disabled=false;}};
   if(!favorite)el.querySelector('#cg-create').onclick=async e=>{
    const button=e.currentTarget,message=el.querySelector('#cg-error');
    if(button.disabled||!el.querySelector('#cg-confirm').checked)return;
    button.disabled=true;
    const inputs=[...el.querySelectorAll('input,select,#cg-save')].filter(input=>!input.disabled);
    try{
     const scope=config(),from=el.querySelector('#cg-from').value,to=el.querySelector('#cg-to').value;
     if(scope.customers.length>10)throw Error('배차 원문 표기는 한 링크에 최대 10개까지 선택할 수 있습니다.');
     if(scope.brands.length>30)throw Error('허용 브랜드는 최대 30개까지 선택할 수 있습니다.');
     if(!from||!to||from>to)throw Error('운송일 시작일과 종료일을 확인하세요.');
     button.textContent='발급 중…';inputs.forEach(input=>{input.disabled=true;});
     message.textContent='';
     await verify();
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


// The staff tab keeps the session and performs each read. Never copy staff credentials into a customer URL.
export function previewCustomer(grant,view){
 const nonce=workspaceSession()?.nonce;
 if(!nonce||!view.isConnected||workspaceProfile()?.role!=='admin')return;
 if(!window.BroadcastChannel){toast('새 창을 지원하는 최신 브라우저에서 열어 주세요.','warn');return;}
 const id=crypto.randomUUID(),bus=new BroadcastChannel('customer-preview-'+id);
 const url=new URL('customer/',location.href);url.hash='preview='+id;
 const valid=()=>view.isConnected&&workspaceProfile()?.role==='admin'&&workspaceSession()?.nonce===nonce;
 let stopped=false,last=Date.now(),started=false;
 const stop=()=>{if(stopped)return;stopped=true;clearInterval(timer);bus.postMessage({end:true});bus.close();};
 const timer=setInterval(()=>{
  if(!valid()||Date.now()-last>120000){stop();return;}
  if(!started&&Date.now()-last>15000){toast('새 창이 열리지 않으면 팝업 허용 후 다시 눌러주세요.','warn');stop();return;}
  bus.postMessage({alive:true});
 },3000);
 bus.onmessage=async({data})=>{
  if(!valid()||data?.end)return stop();
  last=Date.now();started=true;
  if(!data?.req)return;
  const req=data.req;
  try{
   const config=await fetch(new URL('shared-access.json',location.href),{cache:'no-store'}).then(r=>r.json());
   if(config.provider!=='supabase')throw Error();
   const endpoint=customerEndpoint(config);
   if(!valid()||stopped)return stop();
   const {ticket}=await workspaceRpc('mm_customer_owner_view',{p_grant:grant.id},{timeoutMs:10000});
   if(!ticket||!valid()||stopped)return stop();
   const plan=data.action==='byd.plan';
   const target=plan?endpoint.replace(/customer-read$/,'customer-byd-release'):endpoint;
   const request=plan?{...data.payload,token:ticket,brand:'BYD'}:{action:'customer.read',payload:{...data.payload,token:ticket}};
   const res=await fetch(target,{method:'POST',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(request),signal:AbortSignal.timeout(45000)});
   const body=await res.json();
   if(stopped||!valid())return stop();
   bus.postMessage({req,status:res.status,body});
  }catch(e){
   if(stopped||!valid()||[401,403].includes(e.status))return stop();
   bus.postMessage({req,status:503,body:{ok:false,error:'관리자 조회 연결을 확인해 주세요.'}});
  }
 };
 window.open(url.href,'_blank','noopener,noreferrer');
}
