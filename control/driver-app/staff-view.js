import {ordersView,displayOrders,paintMatches} from './route-card.js';
import {renderNoticeCenter} from './notices.js';
import {renderDriverShell,paintNoticeIndicator} from './driver-shell.js';
import {bindDeliveryAdvice} from './delivery-advice.js';
import {compareVin} from './domain.js';
import {touchFields} from './touch-controls.js';

const dayKST=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
const timeKST=v=>new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date(v));
const label=d=>d.name+' · '+(d.plates||'연결 차량 없음');
const key=s=>String(s).toLowerCase().replace(/[\s-]/g,'');
function boardComparison(rows,esc){
 const field=(v,fallback='—')=>esc(String(v||fallback));
 return `<details class="board-check" open>
  <summary>배차판에만 있는 차량 ${rows.length}대</summary>
  <p>기사명과 차량번호가 명부와 일치합니다. 기사 앱에 공개하려면 ‘계정·배차·공지 → 배차 연결 확인’에서 검토하세요.</p>
  <ol>${rows.map(r=>`<li>
   <div>${field(r.vehicleNo)} · ${r.turn?field(r.turn)+'회전':'회전 미지정'}</div>
   <strong>${field(r.origin)} → ${field(r.destination)}</strong>
   <div>${field(r.model,'차종 미입력')} · ${field(r.vin,'차대번호 미입력')}</div>
  </li>`).join('')}</ol>
 </details>`;
}
export async function showDriverScreen(host,rpc,esc,review){
 const root=host.attachShadow({mode:'open'});
 const release=new URL(document.querySelector('script[type="module"][src]')?.src||location.href).searchParams.get('v');
 for(const file of ['app','renew','journey','company','staff-view']){
  const link=document.createElement('link');
  link.rel='stylesheet';link.href='driver-app/'+file+'.css'+(release?'?v='+encodeURIComponent(release):'');root.append(link);
 }
 const wrap=document.createElement('div');
 wrap.className='peek';
 wrap.innerHTML=`<section class="picker">
 <h2>기사 화면 조회</h2>
 <p>선택한 기사의 앱 화면입니다. 본인 전용 미리보기입니다. 조회만 가능하며 기사 확인·수정·제출은 저장되지 않습니다.</p>
 <label>기사명 또는 차량번호<input type="search" autocomplete="off" placeholder="이름 또는 차량번호 끝자리" disabled></label>
 <label>기사 선택<select disabled></select></label>
 <label>운송일<input type="date" required></label>
 <button data-reload>새로고침</button>
 <p class="state" role="status"></p>
 <section class="route-peek" data-matched hidden></section>
 <details class="route-peek" data-rules><summary>전체 등록 거점·브랜드 공지</summary>
 <p>전시장·브랜드별 등록 기준입니다. 기사에게 표시되는 공지는 위에서 기사와 운송일을 선택해 확인하세요.</p>
 <div data-catalog></div></details></section>
 <div class="device"><div class="idle">기사를 선택하면 로그인 후 화면이 표시됩니다.</div></div>`;
 root.append(wrap);
 const get=s=>wrap.querySelector(s),search=get('[type=search]'),select=get('select'),date=get('[type=date]'),msg=get('.state'),device=get('.device'),refresh=get('[data-reload]');
 date.value=dayKST();
 const matched=get('[data-matched]'),rules=get('[data-rules]'),catalog=get('[data-catalog]');
 let request=0;
 async function loadRules(){
  const seq=++request;
  catalog.textContent='등록 공지를 불러오는 중입니다…';
  try{
   const list=await rpc('mm_dispatch_advice_admin',{p_action:'list',p_data:{}});
   if(!host.isConnected||seq!==request)return;
   const items=list.filter(r=>r.settings?.kind==='route').sort((a,b)=>Number(b.active)-Number(a.active));
   catalog.innerHTML='<p>게시 중 '+items.filter(r=>r.active).length+'건 · 전체 '+items.length+'건</p>'+items.map(({settings:r,active})=>{
    const scope=[r.brand,r.origin&&'출발 '+r.origin,r.destination&&'도착 '+r.destination].filter(Boolean).join(' · ');
    return '<details><summary>'+esc(scope)+'</summary><p>'+esc([active?'게시 중':'게시 종료',r.start+' ~ '+(r.end||'종료일 없음')].join(' · '))+'</p><strong>'+esc(r.title)+'</strong><p class="route-copy">'+esc(r.body||'')+'</p></details>';
   }).join('');
  }catch{if(seq===request)catalog.textContent='등록 공지를 조회하지 못했습니다. 새로고침을 눌러 주세요.';}
 }
 rules.ontoggle=()=>{if(rules.open)void loadRules();};
 function showRoutes(data){
  matched.hidden=false;
  if(!Array.isArray(data.advice)){matched.textContent='배차 주의사항 조회 결과가 없습니다. 새로고침해 주세요.';return;}
  const routes=data.advice.filter(r=>r.kind==='route');
  const items=routes.map(r=>'<article><b>'+esc(r.read?'기사 확인 완료':'기사 미확인')+' · '+(r.orders?.length||0)+'대</b><strong>'+esc((r.urgent?'긴급 · ':'')+r.title)+'</strong><p>'+esc(r.route||'')+'</p><p class="route-copy">'+esc(r.body||'')+'</p></article>');
  matched.innerHTML='<h3>거점·브랜드 주의사항 · '+routes.length+'건</h3><p>'+esc(data.day)+' · '+esc(data.name)+' · 조회 전용</p>'+
   (items.join('')||'<p>기사 앱에 연결된 배차에 적용되는 공지가 없습니다.</p>')+
   (data.boardOnly.length?'<p>앱 미연결 '+data.boardOnly.length+'대는 배차 공지 대상에서 제외됩니다.</p>'+boardComparison(data.boardOnly,esc):'');
 }
 let drivers=[],ticket=0,page='orders',current=null;
 function clear(note){
  ticket++;current=null;matched.hidden=true;matched.replaceChildren();
  const idle=document.createElement('div');idle.className='idle';idle.textContent=note;device.replaceChildren(idle);
 }
 function filter(){
  const term=key(search.value),rows=drivers.filter(d=>key(label(d)).includes(term));
  select.replaceChildren(new Option('선택하세요 · '+rows.length+'명',''));
  for(const d of rows)select.add(new Option(label(d),d.id));
  select.disabled=!rows.length;msg.textContent=rows.length?'':'일치하는 활성 기사 계정이 없습니다.';
  clear('기사를 선택하면 로그인 후 화면이 표시됩니다.');
 }
 async function list(){
  clear('기사 목록을 불러오는 중입니다.');const seq=ticket;
  msg.textContent='기사 조회 중…';search.disabled=select.disabled=true;select.replaceChildren();
  try{
   const res=await rpc('mm_admin_driver_preview',{});
   if(!host.isConnected||seq!==ticket)return;
   drivers=res.drivers;search.disabled=false;filter();
  }catch{
   if(seq!==ticket)return;
   msg.textContent='기사 목록 조회 실패 · 관리자 인증을 확인하고 새로고침하세요.';clear('조회할 수 없습니다.');
  }
 }
 async function load(){
  const id=select.value,day=date.value;
  clear('기사 화면을 조회 중입니다.');
  if(!id||!day||!date.validity.valid){msg.textContent='기사와 운송일을 선택하세요.';clear(msg.textContent);return;}
  const seq=ticket;
  msg.textContent='조회 중…';
  try{
   const result=await rpc('mm_admin_driver_preview',{p_driver:id,p_date:day});
   if(seq!==ticket||!host.isConnected)return;
   if(result.driver!==id||result.day!==day||!Array.isArray(result.orders)||!Array.isArray(result.notices)||!Array.isArray(result.boardOnly))throw Error();
   current=result;draw();showRoutes(result);
   msg.textContent=timeKST(result.checkedAt)+' 조회 · 기사 앱 '+result.orders.length+'대 · 배차판 미연결 '+result.boardOnly.length+'대 · 일반 공지 '+result.notices.length+'건';
  }catch{
   if(seq!==ticket||!host.isConnected)return;
   msg.textContent='조회 실패 · 관리자 인증, 기사 연결 상태와 운송일(90일 전~31일 후)을 확인하세요.';
   clear('자료를 불러오지 못했습니다.');
  }
 }
 function draw(first=false){
  const data=current,body=document.createElement('body');
  body.className='mm-driver';body.innerHTML=`<header><div class="brand-inner"><img class="brand-logo" src="assets/logo.png" alt=""><strong>M&amp;M통운(주)<span class="mm-divider">통합관제</span></strong><span>기사 앱</span></div></header><main id="app" aria-live="polite"></main>`;
  device.replaceChildren(body);
  device.scrollTop=0;
  const app=body.querySelector('#app'),q=s=>app.querySelector(s);
  renderDriverShell(app,{...data,features:{orders:true}},false,page,esc,true);
  const open=(id,jump=false)=>{if(!app.isConnected||current!==data)return;page=id;draw(jump);};

  q('[data-page=gwangmyeong]').hidden=!data.gwangmyeong;
  const hint=q('#message');
  q('.driver-menu').after(hint);
  hint.className='peek-hint';
  for(const b of app.querySelectorAll('[data-page]')){
   const id=b.dataset.page;
   b.onclick=()=>open(id);
  }
  const exit=q('#exit');
  exit.disabled=true;
  exit.insertAdjacentHTML('beforebegin','<span class="pair-back" aria-disabled="true">PC에서 휴대폰 로그인 연결</span>');
  paintNoticeIndicator(app,data,page,esc,()=>open('notices',true));
  const content=q('#content');
  if(page==='gwangmyeong'&&!data.gwangmyeong){open('orders');return;}
  const attention=bindDeliveryAdvice(q('#delivery-attention'),{getDay:()=>data.day,snapshot:data.advice||[],showRouteWarnings:page==='orders'&&!data.previewed});
  if(page==='orders')data.previewed=true;
  if(page==='notices'){
   renderNoticeCenter(content,{data,startUnread:first,readOnly:true,onReload:load,onPlans:()=>open('plans'),onTasks:()=>open('tasks')});
   return;
  }
  if(page!=='orders'){
   content.textContent='조회 중…';
   import('./staff-read.js').then(({driverReadView})=>{
    if(content.isConnected&&current===data)return driverReadView(content,{page,data,esc,rpc,open,review});
   }).catch(()=>{content.textContent='화면을 불러오지 못했습니다. 새로고침하세요.';});
   return;
  }
  content.innerHTML=ordersView(esc(data.day));
  touchFields(content);
  displayOrders(content,data.orders,esc,true,true,true);
  attention.paintOrders();
  const counter=q('#run-count').textContent;
  q('#vin-photo').disabled=true;
  q('#shoot').title='차대번호 촬영은 기사 본인만 가능합니다.';
  const answer=q('#vin-result'),input=q('#vin');
  q('#query').onclick=()=>{date.value=q('#day').value;load();};
  q('#day').oninput=()=>{
   const changed=q('#day').value!==data.day;
   q('#find-vehicles').hidden=q('#order-list').hidden=changed;

   q('#delivery-attention').hidden=matched.hidden=changed;
   const popup=q('.route-warning-dialog');if(popup)popup.hidden=changed;
   q('#compare').disabled=changed;
   q('#run-count').textContent=changed?'조회 버튼을 눌러 주세요':counter;
   answer.replaceChildren();
  };
  input.oninput=()=>{answer.replaceChildren();paintMatches(content,data.orders);};
  q('#compare').onclick=()=>{
   if(q('#day').value!==data.day)return;
   const result=compareVin(input.value,data.orders);
   paintMatches(content,data.orders,result.matches);
   answer.innerHTML=`<div class="${result.status}">${esc(result.message)}${(result.matches||[]).map(r=>`<p>${esc(r.origin)} → ${esc(r.destination)} · ${esc(r.position||'위치 미입력')}</p>`).join('')}</div>`;
   if(result.matches?.length)answer.append('조회 전용 · 실차 확인은 저장되지 않습니다.');
  };
 }
 search.oninput=filter;
 search.onkeydown=e=>{if(e.key==='Enter'&&select.options.length===2){e.preventDefault();select.selectedIndex=1;select.onchange();}};
 select.onchange=()=>{page='orders';load();};
 date.oninput=()=>{if(select.value){clear('운송일을 선택하세요.');msg.textContent='';}};
 date.onchange=()=>{if(select.value)load();};
 refresh.onclick=()=>{if(rules.open)void loadRules();return select.value?load():list();};
 await list();
}
