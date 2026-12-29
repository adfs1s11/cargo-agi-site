import {installSearchInputs} from '../assets/js/core/multi-search.js';
installSearchInputs();
import {setupContactLogin} from '../customer/contact-login.js?v=20261210-share-login';
import {customerEndpoint} from '../assets/js/core/customer-endpoint.js?v=20261203-portal';
import {dashboard,table,filterRows,stageOptions,printReport,customerBrand,brandLabel,arrivalControls,arrivalFilter} from './view.js?v=truck-brand-1229';
const $=id=>document.getElementById(id);
let key=new URLSearchParams(location.hash.slice(1)),endpoint='',rows=[],busy=false,loaded=false,label='',expiresAt='',loadedAt='';
const scope=key.get('scope');
let generation=0,brand='';
$('arrivals').innerHTML=arrivalControls();
const arrivals=arrivalFilter(document,'',draw);
const filters=['q','stage','from','to'];
function clearCriteria(){
 for(const id of filters)$(id).value='';
 arrivals.reset();
}
function forget(){
 rows=[];loaded=false;brand='';label='';
 arrivals.update([],0);clearCriteria();
 $('title').textContent='상용트럭 운송 현황';$('scope-notice').textContent='';
}
if(scope){
 key=new URLSearchParams({id:scope});
 $('contact-login').hidden=false;
 $('open').closest('details').hidden=true;
 setupContactLogin('scope:'+scope,async token=>{
   generation++;key.set('token',token);$('reports').hidden=false;await query();
 },()=>{
   generation++;key.delete('token');clearTimeout(expiryTimer);forget();
   $('reports').hidden=true;draw();
 });
}else{history.replaceState(null,'',location.pathname);$('reports').hidden=false;}
$('stage').innerHTML='<option value="">전체 단계</option>'+stageOptions();
let expiryTimer,lastRead=0;
function expire(){
 clearTimeout(expiryTimer);
 const end=Date.parse(expiresAt),remaining=end-Date.now();
 if(!loaded)return;
 if(!Number.isFinite(end)||remaining<=0){forget();draw();$('status').textContent='링크가 만료되었습니다. 담당자에게 새 링크를 요청하세요.';return;}
 expiryTimer=setTimeout(expire,Math.min(remaining,2147483647));
}
function criteria(){return {q:$('q').value,brand,...arrivals.read(),stage:$('stage').value,from:$('from').value,to:$('to').value};}
function visible(){const c=criteria();if(c.from&&c.to&&c.from>c.to)return [];return filterRows(rows,c);}
function draw(){const found=visible();$('dashboard').innerHTML=loaded?dashboard(found):'';$('data').innerHTML=loaded?table(found,{showCustomer:false,brand}):'';$('print').disabled=!loaded||busy||!found.length;$('result').textContent=loaded?`조회 ${found.length}대 / 전체 ${rows.length}대 · 조회 시각 ${loadedAt}`:'';if($('from').value&&$('to').value&&$('from').value>$('to').value)$('result').textContent='시작일이 종료일보다 늦습니다.';}
async function query(){
 if(busy)return;const epoch=generation;busy=true;clearTimeout(expiryTimer);loaded=false;rows=[];draw();$('refresh').disabled=$('open').disabled=true;$('status').textContent='조회 중…';
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60000);
 try{
  if(!endpoint)throw Error('서버 연결 설정을 확인하세요.');
  if(!key.get('id')||!key.get('token'))throw Error('운영자에게 받은 전체 링크를 입력하세요.');
  const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action:'truck.read',payload:{id:key.get('id'),token:key.get('token')}}),signal:controller.signal,cache:'no-store',referrerPolicy:'no-referrer'});
  if(!response.ok)throw Error('서버 연결 실패');const result=await response.json();if(!result.ok)throw Error(result.error||'조회할 수 없습니다.');
  if(epoch!==generation)return;if(!Array.isArray(result.data?.rows))throw Error('차량 목록 응답을 확인할 수 없습니다.');
  brand=customerBrand(result.data.rows,result.data.label);
  rows=result.data.rows;
  arrivals.update(rows);
  label=brandLabel(brand)+' 트럭 운송 현황';
  $('scope-notice').textContent=scope?'이 거래처와 브랜드의 모든 항차를 조회합니다. 신규 등록 차량은 다음 조회부터 포함됩니다.':'이 링크에 지정된 차량만 조회합니다.';
  expiresAt=result.data.expiresAt;loadedAt=new Date().toLocaleString('ko-KR');loaded=true;lastRead=Date.now();expire();if(!loaded)return;
  $('title').textContent=label;$('status').textContent=`링크 만료 ${new Date(expiresAt).toLocaleString('ko-KR')} · 조건을 초기화하면 전체 항차를 함께 볼 수 있습니다.`;
 }catch(error){if(epoch!==generation)return;forget();$('status').textContent=error.name==='AbortError'?'응답이 지연됩니다. 다시 조회하세요.':error.message;}
 finally{clearTimeout(timer);busy=false;$('refresh').disabled=$('open').disabled=false;draw();}
}
for(const id of filters)$(id).addEventListener('input',draw);
$('clear').onclick=()=>{clearCriteria();draw();};
$('refresh').onclick=query;
$('print').onclick=()=>printReport(visible(),label,`${$('result').textContent} · ${arrivals.describe()} · 입항예정일 ${$('from').value||'전체'} ~ ${$('to').value||'전체'}`,{showCustomer:false});
$('open').onclick=()=>{try{const url=new URL($('link').value.trim());if(url.origin!==location.origin||!/^\/control\/truck-customer\/(?:index\.html)?$/.test(url.pathname))throw Error();const next=new URLSearchParams(url.hash.slice(1));if(next.get('scope')){location.assign(url.href);return;}if(!next.get('id')||!next.get('token'))throw Error();generation++;forget();key=next;$('link').value='';query();}catch{key=new URLSearchParams();clearTimeout(expiryTimer);forget();draw();$('status').textContent='전달받은 상용트럭 전체 링크를 입력하세요.';}};
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&loaded){expire();if(loaded&&Date.now()-lastRead>120000)query();}});
window.addEventListener('pageshow',e=>{if(e.persisted&&key.get('token'))query();});
window.addEventListener('hashchange',()=>{if(location.hash)location.reload();});
try{const config=await(await fetch('../shared-access.json',{cache:'no-store'})).json();endpoint=customerEndpoint(config);if(key.get('token'))query();else if(!scope)$('status').textContent='운영자에게 받은 링크를 입력하세요.';}catch(error){$('status').textContent=error.message;if(scope)$('contact-login').querySelector('[role=status]').textContent=error.message;}

