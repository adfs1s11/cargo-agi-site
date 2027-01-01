import {deliveryLauncher} from './delivery-launcher.js';
import {setupContactLogin} from './contact-login.js?v=20261210-share-login';
import {showQueryProgress} from '../assets/js/core/query-progress.js';
import {customerEndpoint} from '../assets/js/core/customer-endpoint.js?v=20261203-portal';
// Deliberately independent of the staff application, staff sessions, IndexedDB and cloud bootstrap.
const $=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),nf=n=>Number(n||0).toLocaleString('ko-KR');
const originalHash=location.hash, params=new URLSearchParams(originalHash.slice(1));
const link=params.has('scope')?'scope:'+params.get('scope'):params.has('key')?'key:'+params.get('key'):originalHash?'invalid':'';
let token='',endpoint='',revision=null,next=null,busy=false;
window.addEventListener('hashchange',()=>{if(location.hash!==originalHash){token='';clear(true);location.reload();}});
let lastQuery=null,lastRead=0,totalRows=0,exporting=false;
const shownIds=new Set();
let expiryTimer,validUntil=Infinity;
const deliveryChat=deliveryLauncher($('delivery-chat-open'),()=>({token,endpoint,preview:previewRead,until:validUntil}),()=>endLogin());
function checkExpiry(){
 clearTimeout(expiryTimer);
 if(!Number.isFinite(validUntil))return;
 const remaining=validUntil-Date.now();
 if(remaining<=0){endLogin();$('contact-login').querySelector('[role=status]').textContent='링크가 만료되었습니다. 담당자에게 새 링크를 요청하세요.';return;}
 expiryTimer=setTimeout(checkExpiry,Math.min(remaining,2147483647));
}
function checkPage(data,request,more){
 const bad=()=>{throw Error('배송 목록의 버전 또는 건수가 달라졌습니다. 최신 상태로 다시 조회하세요.');};
 if(!data?.revision||!Array.isArray(data.rows)||!Number.isSafeInteger(data.total)||data.total<0||
    data.rows.length>request.limit||request.offset!==shownIds.size||
    (more&&(data.revision!==revision||data.total!==totalRows)))bad();
 const end=request.offset+data.rows.length;
 if(end>data.total||(end<data.total&&!data.rows.length)||data.nextOffset!==(end<data.total?end:null))bad();
 for(const row of data.rows){if(!row?.id||shownIds.has(row.id))bad();shownIds.add(row.id);}
}
const selected={day:'',model:'',destination:'',status:''};
const filterIds={model:'model',destination:'destination',status:'delivery-status'};
function resetFacets(){for(const k of Object.keys(selected))selected[k]='';}
function setFacet(key,value){if(busy||selected[key]===value)return;selected[key]=value;query(false);}
function renderFacets(facets){
 if(!facets)throw Error('조건별 조회 업데이트 중입니다. 잠시 후 다시 조회하세요.');
 const options=(items,value)=>value&&!items.some(x=>x.label===value)?[{label:value,rows:0,units:0},...items]:items;
 const dates=[{label:'',rows:null},...options(facets.day,selected.day)];
 const counts=new Map(facets.status.map(x=>[x.label,x.rows]));
 const pending=(counts.get('배정 대기')||0)+(counts.get('배차 연기')||0);
 const tabs=[['','전체',facets.status.reduce((n,x)=>n+x.rows,0)],['배정 완료','배정완료',counts.get('배정 완료')||0],['미배차','미배차',pending],['배송 완료','배송완료',counts.get('배송 완료')||0]];
 $('list-status').innerHTML=tabs.map(([value,label,count])=>`<button type="button" data-status="${value}" aria-pressed="${selected.status===value}">${label} <span>${nf(count)}건</span></button>`).join('');
 $('day-tabs').innerHTML=dates.map(x=>'<button type="button" data-day="'+esc(x.label)+'" aria-pressed="'+(x.label===selected.day)+'">'+esc(x.label?x.label.slice(5).replace('-','/'):'기간 전체')+(x.rows==null?'':' · '+nf(x.rows)+'건')+'</button>').join('');
 for(const [key,id] of Object.entries(filterIds)){
   const values=key==='status'?[...facets.status,{label:'미배차',rows:pending}]:facets[key];
   const items=options(values,selected[key]);
   $(id).innerHTML='<option value="">전체</option>'+items.map(x=>'<option value="'+esc(x.label)+'">'+esc(x.label)+' · '+nf(x.rows)+'건</option>').join('');
   $(id).value=selected[key];
   if(key==='status')continue;
   const scope=items.filter(x=>!selected[key]||x.label===selected[key]);
   $(key+'-summary').innerHTML=scope.length?'<table><thead><tr><th>구분</th><th>조회 건수</th><th>유효 대수</th></tr></thead><tbody>'+scope.map(x=>'<tr><td><button type="button" data-value="'+esc(x.label)+'">'+esc(x.label)+'</button></td><td>'+nf(x.rows)+'건</td><td>'+nf(x.units)+'대</td></tr>').join('')+'</tbody></table>':'<p class="muted">해당 자료가 없습니다.</p>';
 }
}
$('day-tabs').onclick=e=>{const b=e.target.closest('[data-day]');if(b)setFacet('day',b.dataset.day);};
$('list-status').onclick=async e=>{
 const b=e.target.closest('[data-status]');
 if(!b||busy||selected.status===b.dataset.status)return;
 selected.status=b.dataset.status;
 await query(false);
 if(!$('results').hidden)$('list-status').querySelector('[aria-pressed="true"]')?.focus();
};
for(const [key,id] of Object.entries(filterIds)){
 $(id).onchange=()=>setFacet(key,$(id).value);
 if(key!=='status')$(key+'-summary').onclick=e=>{const b=e.target.closest('[data-value]');if(b)setFacet(key,b.dataset.value);};
}
function clear(discardFilters=false){if(discardFilters){deliveryChat.reset();clearTimeout(expiryTimer);validUntil=Infinity;}shownIds.clear();$('scope').textContent='담당자가 허용한 거래처와 운송일만 조회할 수 있습니다.';lastQuery=null;totalRows=0;$('export-excel').disabled=true;$('export-note').textContent='';$('results').hidden=true;for(const id of ['rows','stats','overview-period','progress-chart','daily-chart','region-chart','model-summary','destination-summary','day-tabs','list-status','updated'])$(id).replaceChildren();
 if(discardFilters){
   resetFacets();
   for(const id of ['brand','model','destination','delivery-status'])$(id).replaceChildren(new Option('전체',''));
   for(const id of ['from','to','q']){$(id).value='';$(id).removeAttribute('min');$(id).removeAttribute('max');}
 }
 revision=null;next=null;}
async function query(more=false){if(busy||!endpoint||!token)return;busy=true;$('export-excel').disabled=true;$('query').disabled=true;$('load-more').disabled=true;$('status').className='muted';if(!more)clear();
 const requestToken=token;
 const progress=showQueryProgress($('status'),more?'다음 배송 목록 · 서버 응답 대기 중…':'배차 조회 · 서버 응답 대기 중…');
 try{if(!token)throw Error('운송 담당자에게 받은 고객 전용 링크가 필요합니다.');const p={...selected,token,limit:200,offset:more?next||0:0};if($('from').value)p.from=$('from').value;if($('to').value)p.to=$('to').value;p.q=$('q').value;p.brand=$('brand').value;if(more)Object.assign(p,lastQuery,{offset:next,revision});
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60000);let result;try{const response=await (previewRead||fetch)(endpoint,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action:'customer.read',payload:p}),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});progress.stage('배차 조회 결과를 받는 중…');result=await response.json();if(!response.ok){const error=Error(response.status===429?'조회 요청이 많습니다. 잠시 후 다시 조회하세요.':response.status>=500?'조회 서버 응답이 지연됩니다. 잠시 후 다시 조회하세요.':result.error||'링크가 만료되거나 해제되었을 수 있습니다. 운송 담당자에게 확인하세요.');error.accessDenied=[401,403].includes(response.status);throw error;}}finally{clearTimeout(timer);}if(!result.ok)throw Error(result.error||'조회에 실패했습니다.');const data=result.data;
  progress.stage(`배송 목록 ${nf(data.rows.length)}건을 화면에 표시하는 중…`);
  await new Promise(resolve=>setTimeout(resolve,0));
  if(token!==requestToken)return;
  checkPage(data,p,more);
  const expiry=data.expiryMode==='manual'?Infinity:Date.parse(data.expiresAt);
  if(data.expiryMode!=='manual'&&(!Number.isFinite(expiry)||expiry<=Date.now()))throw Error('링크 유효기간을 확인하세요.');
  if(!more){
  $('title').textContent='운송 배차 현황';$('scope').textContent=`조회 가능 운송일 ${data.dateMode==='all'?'전체 기간':data.allowedFrom+' ~ '+data.allowedTo} · ${data.expiryMode==='manual'?'운영자가 해제할 때까지 유지':'링크 만료 '+new Date(data.expiresAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}`;
  for(const id of ['from','to']){$(id).min=data.allowedFrom;$(id).max=data.allowedTo;}if(!$('from').value)$('from').value=data.from;if(!$('to').value)$('to').value=data.to;
  $('brand').innerHTML='<option value="">전체 허용 브랜드</option>'+(data.brands||[]).map(b=>`<option value="${esc(b)}">${esc(b)}</option>`).join('');$('brand').value=data.brand||'';
  renderFacets(data.facets);renderDashboard(data);
  $('overview-period').textContent=(selected.day||data.from+' ~ '+data.to)+(data.brand?' · '+data.brand:'');
  }
  validUntil=expiry;checkExpiry();if(validUntil!==expiry)return;
  deliveryChat.update(data);
  $('rows').insertAdjacentHTML('beforeend',data.rows.map(r=>`<tr><td>${esc(r.date)}${r.arrivalDate?`<div class="mm-arrival">도착 ${esc(r.arrivalDate)}</div>`:''}</td><td>${esc(r.brand)}<div class="muted">${esc(r.model)}</div></td><td>${esc(r.vin)}</td><td>${esc(r.origin)} → ${esc(r.destination)}</td><td>${r.count==null?'확인 중':nf(r.count)}</td><td><span class="tag ${r.status==='배정 완료'?'status-assigned':r.status==='배정 대기'?'status-pending':'status-other'}">${esc(r.status)}</span></td><td>${esc(r.driverName||'미배정·확인 중')}<div>${r.driverPhone?`<a href="tel:${esc(r.driverPhone.replace(/[^+0-9]/g,''))}">${esc(r.driverPhone)}</a>`:r.driverName?'연락처 미등록':''}</div></td></tr>`).join(''));
  if(!more&&!data.rows.length)$('rows').innerHTML='<tr><td colspan="7">'+(selected.status==='배송 완료'?'선택한 조건에 배송완료로 확인된 운송이 없습니다. 기사 앱의 배송완료 확인 기능은 추후 연동 예정입니다.':'조건에 맞는 배차 정보가 없습니다.')+'</td></tr>';
  totalRows=data.total;if(!more)lastQuery={...p,from:data.from,to:data.to};lastRead=Date.now();
  revision=data.revision;next=data.nextOffset;$('load-more').hidden=next===null;$('results').hidden=false;$('contact-login').hidden=true;$('updated').textContent=`공용 원장 조회: ${new Date(data.queriedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})} · 조회 결과 ${nf(data.total)}행 · 현재 표시 ${nf(shownIds.size)}행`; $('status').textContent='허용된 거래처의 공용 원장 정보를 표시합니다.';
 }catch(e){if(token!==requestToken)return;if(e.accessDenied){endLogin();return;}deliveryChat.reset();clear(e.accessDenied===true);$('status').className='error';$('status').textContent=e.name==='AbortError'?'응답이 지연됩니다. 잠시 후 다시 조회하세요.':e.message;}finally{progress.stop();busy=false;updateExport();$('query').disabled=false;$('load-more').disabled=false;}}

function renderDashboard(data){
 const s=data.summary,d=data.dashboard,percent=s.units?Math.round(s.assigned/s.units*1000)/10:0;
 $('stats').innerHTML=[['총운송량',s.units,'대','취소·확인 중 제외',''],['배정 완료',s.assigned,'대','기사·운송사 배정','assigned'],['배정 대기',s.pending,'대','기사 배정 필요','pending'],['정보 확인 중',s.checking,'행','대수 집계에서 제외','checking']].map(([label,n,unit,hint,tone])=>'<div class="stat-card '+tone+'">'+label+'<b>'+nf(n)+'<span style="font-size:15px"> '+unit+'</span></b><small>'+hint+'</small></div>').join('');
 const legend='<p class="legend"><span><i class="dot" style="background:#2277bd"></i>배정 완료</span><span><i class="dot" style="background:#e8a526"></i>배정 대기</span></p>';
 const bar=(label,a,p,max)=>'<div class="chart-row" role="img" aria-label="'+esc(label)+': 배정 완료 '+nf(a)+'대, 배정 대기 '+nf(p)+'대"><span>'+esc(label)+'</span><div class="bar-track"><span class="bar-assigned" style="width:'+(max?a/max*100:0)+'%"></span><span class="bar-pending" style="width:'+(max?p/max*100:0)+'%"></span></div><strong>'+nf(a+p)+'대</strong></div>';
 $('progress-chart').innerHTML=s.units?'<div class="dashboard-rate">'+percent+'% <span class="muted">배정률</span></div>'+bar('전체',s.assigned,s.pending,s.units)+legend:'<p class="chart-empty">선택 조건에 집계 가능한 운송이 없습니다.</p>';
 if(!d){$('daily-chart').innerHTML=$('region-chart').innerHTML='<p class="chart-empty">상세 집계를 준비 중입니다. 잠시 후 다시 조회하세요.</p>';return;}
 const maxDay=Math.max(0,...d.daily.map(x=>x.units));$('daily-chart').innerHTML=d.daily.length?d.daily.map(x=>bar(x.date.slice(5),x.assigned,x.pending,maxDay)).join('')+legend:'<p class="chart-empty">일자별 운송 자료가 없습니다.</p>';
 const maxRegion=Math.max(0,...d.regions.map(x=>x.units));$('region-chart').innerHTML=d.regions.length?d.regions.map(x=>bar(x.label,x.assigned,x.pending,maxRegion)).join('')+legend+'<div class="scroll"><table class="region-table"><thead><tr><th>도착 권역</th><th>총운송량</th><th>배정 완료</th><th>배정 대기</th><th>비중</th></tr></thead><tbody>'+d.regions.map(x=>'<tr><td>'+esc(x.label)+'</td><td>'+nf(x.units)+'대</td><td>'+nf(x.assigned)+'대</td><td>'+nf(x.pending)+'대</td><td>'+(s.units?Math.round(x.units/s.units*1000)/10:0)+'%</td></tr>').join('')+'</tbody></table></div>':'<p class="chart-empty">권역별 운송 자료가 없습니다.</p>';
}

function matchesScreen(){
 return lastQuery&&revision!=null&&!$('results').hidden&&lastQuery.token===token
   &&['from','to','q','brand'].every(key=>$(key).value===(lastQuery[key]||''))
   &&Object.keys(selected).every(key=>selected[key]===(lastQuery[key]||''));
}
function updateExport(){
 $('export-excel').disabled=exporting||busy||!totalRows||!matchesScreen();
}
for(const id of ['from','to','q','brand'])$(id).addEventListener('input',updateExport);
$('export-excel').onclick=async()=>{
 if(exporting||busy||!matchesScreen()||!totalRows)return;
 const query=lastQuery,version=revision,expected=totalRows,note=$('export-note');
 const current=()=>Date.now()<validUntil&&lastQuery===query&&revision===version&&matchesScreen()&&!busy;
 exporting=true;updateExport();note.textContent='엑셀 준비 중…';
 try{
   const {downloadDeliveries}=await import('./delivery-export.js?v=20261201-review');
   await downloadDeliveries({read:previewRead||fetch,endpoint,query,version,expected,current,onProgress:n=>{
     if(current())note.textContent='배송 리스트 준비 중 · '+nf(n)+' / '+nf(expected)+'행';
   }});
   note.textContent=nf(expected)+'행의 엑셀 다운로드를 시작했습니다.';
 }catch(e){if(lastQuery===query&&e.closeResults){clear(true);$('status').className='error';$('status').textContent=e.message;}
 else if(lastQuery===query)note.textContent=e.name==='TimeoutError'||e.name==='AbortError'?'응답이 지연됩니다. 잠시 후 다시 시도하세요.':e.message;}
 finally{exporting=false;updateExport();}
};
function refreshCurrent(){
 if(busy||exporting||!lastQuery||$('results').hidden)return;
 if($('q').value!==(lastQuery.q||'')||$('brand').value!==(lastQuery.brand||''))return;
 if($('from').value!==lastQuery.from||$('to').value!==lastQuery.to)return;
 query(false);
}
$('refresh-results').onclick=()=>query(false);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){checkExpiry();if(Date.now()-lastRead>120000)refreshCurrent();}});
window.addEventListener('pageshow',e=>{if(e.persisted){checkExpiry();if(lastQuery)query(false);}});
document.querySelectorAll('.portal-nav a').forEach(a=>a.onclick=e=>{e.preventDefault();document.querySelector(a.getAttribute('href'))?.scrollIntoView({behavior:'smooth',block:'start'});});
$('all-dates').onclick=()=>{if(!$('from').min)return;resetFacets();$('from').value=$('from').min;$('to').value=$('to').max;query(false);};
$('filters').onsubmit=e=>{e.preventDefault();resetFacets();query(false);};$('brand').onchange=()=>{resetFacets();query(false);};$('load-more').onclick=()=>query(true);
const viewerId=params.get('preview');
let previewRead=null,stopPreview=null;
if(/^[-0-9a-f]{36}$/.test(viewerId||'')&&params.size===1&&window.BroadcastChannel){
 const bus=new BroadcastChannel('customer-preview-'+viewerId),waiting=new Map();
 const note=document.querySelector('header p');
 let seen=Date.now(),finished=false;
 const watchdog=setInterval(()=>{if(Date.now()-seen>20000)stopPreview();else bus.postMessage({ping:true});},4000);
 stopPreview=()=>{
  if(finished)return;
  finished=true;clearInterval(watchdog);bus.postMessage({end:true});bus.close();
  token='';clear(true);$('dispatch-panel').hidden=true;
  for(const item of waiting.values())item.fail();
  if(note)note.textContent='관리자 조회가 종료되었습니다. 관제의 고객 화면 바로보기에서 다시 열어 주세요.';
 };
 bus.onmessage=({data})=>{
  if(data.end)return stopPreview();
  seen=Date.now();
  const w=waiting.get(data.req);
  if(w)w.ok(new Response(JSON.stringify(data.body),{status:data.status}));
 };
 previewRead=(_url,init)=>new Promise((resolve,reject)=>{
  if(finished)return reject(Error('관리자 조회 종료'));
  const req=crypto.randomUUID(),done=()=>{waiting.delete(req);init.signal.removeEventListener('abort',fail)};
  const fail=()=>{done();reject(Error('관제에서 고객 화면을 다시 열어 주세요.'))};
  waiting.set(req,{ok:response=>{done();resolve(response)},fail});
  init.signal.addEventListener('abort',fail,{once:true});
  const data=JSON.parse(init.body),plan=_url==='preview/customer-byd-release';
  bus.postMessage({req,action:plan?'byd.plan':'customer.read',payload:plan?data:data.payload});
 });
 window.addEventListener('pagehide',stopPreview,{once:true});
 $('contact-login').hidden=true;
 if(note)note.textContent='관리자 미리보기 · 고객 전용 읽기 화면 · 관제 창을 열어 두세요.';
}
const endLogin=stopPreview||setupContactLogin(link,async session=>{
 clear(true);token=session;$('dispatch-panel').hidden=false;await query(false);
},()=>{token='';$('dispatch-panel').hidden=true;clear(true);$('status').textContent='담당자 로그인이 필요합니다.';});
if(previewRead){token='preview';endpoint='preview';$('dispatch-panel').hidden=false;await query(false);}else try{const preparing=showQueryProgress($('status'),'고객 조회 연결 준비 중…');const connection=new AbortController(),timeout=setTimeout(()=>connection.abort(),15000);
 try{const response=await fetch('../shared-access.json',{cache:'no-store',signal:connection.signal});if(!response.ok)throw Error('조회 연결 정보를 불러오지 못했습니다. 새로고침해 주세요.');endpoint=customerEndpoint(await response.json());}finally{clearTimeout(timeout);preparing.stop();}
 $('contact-credentials').querySelector('button').disabled=false;}catch(e){$('status').className='error';$('contact-login').querySelector('[role=status]').textContent=e.name==='AbortError'?'조회 연결 시간이 초과됐습니다. 새로고침해 주세요.':e.message;$('query').disabled=true;}
