import {canOpenPage} from '../../core/workspace-access.js';
import {workspaceProfile,supabaseMode} from '../../core/supabase-session.js';
import {issueDashboard,protectedTruck,grantRows,scopeLabel} from './truck-accounts.js';
import {sharedCall} from '../../core/shared-auth.js';
import {openModal,toast,confirmBox} from '../../core/utils.js';
import {esc,dashboard,table,filterRows,stageOptions,printReport,brands,brandLabel,arrivalControls,arrivalFilter} from '../../../../truck-customer/view.js';

export default function renderTruckShare(view) {
 if(!document.querySelector('link[data-truck-style]')){const link=document.createElement('link');link.rel='stylesheet';link.href=new URL('../../../../truck-customer/view.css',import.meta.url).href;link.dataset.truckStyle='1';document.head.append(link);}
 const permitted=brands.filter(brand=>!supabaseMode()||canOpenPage(workspaceProfile()?.role,brand==='Volvo'?'commercial-volvo':'commercial-trucks'));
 if(!permitted.length){view.textContent='상용트럭 조회 권한이 없습니다.';return;}
 let rows=[],grants=[],busy=false,loaded=false;
 view.classList.add('truck-report');
 view.innerHTML=`<h2>상용트럭 고객 안내</h2>
 <div class="truck-section"><div class="truck-controls">
 <label>브랜드<select id="ts-brand">${permitted.map(b=>`<option value="${b}">${brandLabel(b)}</option>`).join('')}</select></label>
 <label>거래처<select id="ts-customer"><option value="">전체 거래처</option></select></label>
 ${arrivalControls('ts-')}<label>현재 단계<select id="ts-stage"><option value="">전체 단계</option>${stageOptions()}</select></label><label>입항예정 시작일<input type="date" id="ts-from"></label><label>입항예정 종료일<input type="date" id="ts-to"></label><label>VIN·B/L·차종·구간 검색<input id="ts-q" type="search"></label><button id="ts-clear">조건 초기화</button><button id="ts-refresh">새로고침</button><button id="ts-print" disabled>조회 목록 인쇄 / PDF</button></div><p class="truck-muted">날짜는 입항예정일 기준입니다. 기간 지정 시 예정일 미입력 차량은 제외됩니다. 문자 인증 담당자는 선택한 거래처의 해당 브랜드 전 항차와 이후 등록 차량을 조회합니다. 검색 조건은 인쇄와 화면에만 적용됩니다.</p><p id="ts-status" role="status"></p></div><div id="ts-dashboard"></div><section class="truck-section"><h3>차량별 진행 목록</h3><div class="truck-controls"><button id="ts-issue" class="primary" disabled>거래처별 담당자 대시보드 발급</button></div><div id="ts-data"></div></section><section class="truck-section"><h3>상용트럭 링크 · 유효기간 · 해제 관리</h3><p class="truck-muted">기존 상용트럭 메뉴에서 발급한 링크도 함께 표시됩니다. 발급 시 유효기간을 1~90일로 지정합니다. 같은 주소로 최신 처리 단계를 계속 조회할 수 있습니다.</p><div id="ts-grants">조회 중…</div></section>`;
 const $=id=>view.querySelector('#'+id);
 const arrivals=arrivalFilter(view,'ts-',draw);
 const brand=()=>$('ts-brand').value;
 const brandRows=()=>rows.filter(r=>r.brand===brand());
 const criteria=()=>({brand:brand(),customer:$('ts-customer').value,...arrivals.read(),stage:$('ts-stage').value,q:$('ts-q').value,from:$('ts-from').value,to:$('ts-to').value});
 function filtered(){const c=criteria();return c.from&&c.to&&c.from>c.to?[]:filterRows(rows,c);}
 function choices(reset){
  const customer=$('ts-customer'),previous=reset?'':customer.value;
  const names=[...new Set([...brandRows(),...grants.filter(g=>g.brand===brand())].map(r=>r.customer).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko'));
  customer.replaceChildren(new Option('전체 거래처',''),...names.map(name=>new Option(name,name)));
  customer.value=names.includes(previous)?previous:'';
  arrivals.update(brandRows().filter(r=>!customer.value||r.customer===customer.value),reset||previous!==customer.value?0:3);
 }
 function draw(){
  const found=filtered();$('ts-dashboard').innerHTML=loaded?dashboard(found):'';$('ts-data').innerHTML=loaded?table(found,{brand:brand()}):'';
  $('ts-status').textContent=loaded?`${brandLabel(brand())} · 조회 ${found.length}대 / 브랜드 전체 ${brandRows().length}대`:'';
  const c=criteria();if(c.from&&c.to&&c.from>c.to)$('ts-status').textContent='시작일이 종료일보다 늦습니다.';
  $('ts-print').disabled=busy||!loaded||!found.length;$('ts-issue').disabled=busy||!loaded||!brandRows().some(r=>!c.customer||r.customer===c.customer);
  const list=grants.filter(g=>g.brand===c.brand&&(!c.customer||g.customer===c.customer));
  $('ts-grants').innerHTML=`<div class="truck-scroll"><table class="truck-data"><thead><tr><th>거래처 / 브랜드</th><th>허용 차량</th><th>발급일</th><th>만료일 (한국시간)</th><th>상태</th><th>관리</th></tr></thead><tbody>${list.map(g=>{const active=!g.revokedAt&&Date.parse(g.expiresAt)>Date.now();return `<tr><td>${esc(g.customer)}<br>${esc(g.brand)}</td><td>${esc(scopeLabel(g,rows))}</td><td>${date(g.createdAt)}</td><td>${date(g.expiresAt)}</td><td>${g.revokedAt?'해제':active?'유효':'만료'}</td><td><button data-preview="${esc(g.id)}">차량 목록 보기</button>${active?` <button data-link="${esc(g.id)}">링크 보기·복사</button> <button data-revoke="${esc(g.id)}">조회 해제</button>`:''}</td></tr>`;}).join('')||'<tr><td colspan="6">이 조건에 발급된 링크가 없습니다.</td></tr>'}</tbody></table></div>`;
  view.querySelectorAll('[data-link]').forEach(button=>button.onclick=()=>action(button,async()=>showLink(await sharedCall('truck.link.get',{id:button.dataset.link}))));
  view.querySelectorAll('[data-preview]').forEach(button=>button.onclick=()=>{const grant=grants.find(g=>g.id===button.dataset.preview);if(grant.brand!==brand())return;const allowed=grantRows(grant,rows);openModal({title:grant.customer+' · 링크 대상 차량',size:'wide',body:`<div class="truck-report"><p>${esc(grant.brand)} · ${allowed.length}대 · ${grant.revokedAt?'해제된 링크':Date.parse(grant.expiresAt)<=Date.now()?'만료된 링크':'유효 링크'}</p>${dashboard(allowed)}${table(allowed)}</div>`,foot:'<button class="btn" data-close>닫기</button>'});});
  view.querySelectorAll('[data-revoke]').forEach(button=>button.onclick=async()=>{if(await confirmBox('이 상용트럭 링크의 고객 조회를 중단할까요?',{title:'고객 조회 해제',ok:'해제'}))action(button,async()=>{await sharedCall('truck.link.revoke',{id:button.dataset.revoke});await load();toast('조회 링크를 해제했습니다.','success');});});
 }
 function date(value){return value?esc(new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})):'—';}
 async function action(button,fn){button.disabled=true;try{await fn();}catch(error){toast(error.message,'error');}finally{button.disabled=false;}}
 async function load(){if(busy)return;busy=true;loaded=false;rows=[];grants=[];draw();$('ts-status').textContent='공용 상용트럭 원장을 조회하고 있습니다…';$('ts-refresh').disabled=true;try{const data=await sharedCall('truck.list');if(!view.isConnected)return;rows=(data.rows||[]).filter(r=>permitted.includes(r.brand));grants=(data.grants||[]).filter(g=>permitted.includes(g.brand));choices(false);loaded=true;}catch(error){$('ts-status').textContent=error.message;$('ts-grants').textContent='조회 실패 · 새로고침으로 다시 확인하세요.';}finally{busy=false;$('ts-refresh').disabled=false;if(loaded)draw();}}
 function showLink(grant){const url=new URL('truck-customer/',location.href.split('#')[0]);url.hash=new URLSearchParams(protectedTruck(grant)?{scope:grant.id}:{id:grant.id,token:grant.token}).toString();openModal({title:'상용트럭 고객 조회 링크',size:'wide',body:`<p>${esc(grant.customer)} · ${esc(grant.brand)} · ${esc(scopeLabel(grant,rows))}</p><p>만료 ${date(grant.expiresAt)}</p><p>${protectedTruck(grant)?'상용트럭 담당자 계정 관리에서 이 링크의 담당자를 등록하세요. ':''}고객에게 단계별 대시보드·차량 목록·인쇄를 제공합니다. 단가·내부메모는 제공하지 않습니다.</p><textarea id="ts-link-value" class="textarea" rows="4" readonly aria-label="상용트럭 고객 조회 링크">${esc(url.href)}</textarea>`,foot:'<button class="btn" data-close>닫기</button><button class="btn btn-primary" id="ts-copy">링크 복사</button>',onMount(el){el.querySelector('#ts-copy').onclick=async()=>{try{await navigator.clipboard.writeText(url.href);toast('링크를 복사했습니다.','success');}catch{el.querySelector('textarea').select();toast('선택된 주소를 복사하세요.');}};}});}
 $('ts-issue').onclick=()=>issueDashboard({brand:brand(),customer:criteria().customer,rows:brandRows(),onCreated:async grant=>{showLink(grant);await load();}});
 const filters=['ts-stage','ts-q','ts-from','ts-to'];
 for(const id of filters)$(id).addEventListener('input',draw);
 function reset(){for(const id of filters)$(id).value='';choices(true);draw();}
 $('ts-brand').onchange=reset;
 $('ts-customer').onchange=()=>{const name=criteria().customer;arrivals.update(brandRows().filter(r=>!name||r.customer===name),0);draw();};
 $('ts-clear').onclick=reset;
 $('ts-refresh').onclick=load;
 $('ts-print').onclick=()=>printReport(filtered(),brandLabel(brand())+' 트럭 운송 현황 · '+(criteria().customer||'전체 거래처'),`조회 ${filtered().length}대 · ${arrivals.describe()} · 입항예정일 ${criteria().from||'전체'} ~ ${criteria().to||'전체'} · 출력 ${new Date().toLocaleString('ko-KR')}`);
 load();
}
