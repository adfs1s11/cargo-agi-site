import {displayOrders} from './route-card.js';
import {renderNoticeCenter} from './notices.js';
import {noticeList} from './notice-model.js';
import {icon} from './touch-controls.js';

const dayKST=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
const timeKST=v=>new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date(v));
const label=d=>d.name+' · '+(d.plates||'연결 차량 없음');
const key=s=>String(s).toLowerCase().replace(/[\s-]/g,'');
export async function showDriverScreen(host,rpc,esc){
 const root=host.attachShadow({mode:'open'});
 const release=new URL(document.querySelector('script[type="module"][src]')?.src||location.href).searchParams.get('v');
 for(const file of ['app','renew','journey','staff-view']){
  const link=document.createElement('link');
  link.rel='stylesheet';link.href='driver-app/'+file+'.css'+(release?'?v='+encodeURIComponent(release):'');root.append(link);
 }
 const wrap=document.createElement('div');
 wrap.className='peek';
 wrap.innerHTML=`<section class="picker">
 <h2>기사 화면 조회</h2>
 <p>실제 배차와 공지를 읽기 전용으로 봅니다. 공지를 열어도 기사 확인 기록은 바뀌지 않습니다.</p>
 <label>기사명 또는 차량번호<input type="search" autocomplete="off" placeholder="이름 또는 차량번호 끝자리" disabled></label>
 <label>기사 선택<select disabled></select></label>
 <label>운송일<input type="date" required></label>
 <button data-reload>새로고침</button>
 <p class="state" role="status"></p></section>
 <div class="device" id="app"><div class="idle">기사를 선택하면 로그인 후 화면이 표시됩니다.</div></div>`;
 root.append(wrap);
 const get=s=>wrap.querySelector(s),search=get('[type=search]'),select=get('select'),date=get('[type=date]'),msg=get('.state'),app=get('#app'),refresh=get('[data-reload]');
 date.value=dayKST();
 let drivers=[],ticket=0,page='orders',current=null;
 function clear(note){
  ticket++;current=null;
  const idle=document.createElement('div');idle.className='idle';idle.textContent=note;app.replaceChildren(idle);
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
  clear('배차와 공지를 조회 중입니다.');
  if(!id||!day||!date.validity.valid){msg.textContent='기사와 운송일을 선택하세요.';clear(msg.textContent);return;}
  const seq=ticket;
  msg.textContent='조회 중…';
  try{
   const result=await rpc('mm_admin_driver_preview',{p_driver:id,p_date:day});
   if(seq!==ticket||!host.isConnected)return;
   if(result.driver!==id||result.day!==day||!Array.isArray(result.orders)||!Array.isArray(result.notices))throw Error();
   current=result;draw();
   msg.textContent=timeKST(result.checkedAt)+' 조회 · 배차 '+result.orders.length+'대 · 현재 게시 공지 '+result.notices.length+'건';
  }catch{
   if(seq!==ticket||!host.isConnected)return;
   msg.textContent='조회 실패 · 관리자 인증, 기사 연결 상태와 운송일(90일 전~31일 후)을 확인하세요.';
   clear('자료를 불러오지 못했습니다.');
  }
 }
 function draw(first=false){
  const data=current,unread=noticeList(data.notices,{unread:true}),must=unread.filter(n=>n.important).length;
  app.innerHTML=`<p class="driver-identity"><strong>${esc(data.name)}</strong><span class="tag">읽기 전용</span></p>
   <nav class="driver-menu"><div class="driver-tabs">
   <button class="menu-tile" data-go="orders" aria-current="${page==='orders'?'page':'false'}">${icon('truck')} 내 배차·운행</button>
   <button class="menu-tile" data-go="notices" aria-current="${page==='notices'?'page':'false'}">${icon('bell')} 공지함${unread.length?' '+unread.length:''}</button></div></nav>
   ${page==='orders'&&unread.length?`<button id="notice-open" class="${must?'urgent':''}"><span>${must?'필독 '+must:'미확인 '+unread.length}건</span><strong>${esc(unread[0].title)}</strong><b>›</b></button>`:''}
   <div id="content"></div>`;
  for(const btn of app.querySelectorAll('[data-go]'))btn.onclick=()=>{page=btn.dataset.go;draw();};
  const banner=get('#notice-open');if(banner)banner.onclick=()=>{page='notices';draw(true);};
  const content=get('#content');
  if(page==='notices'){
   renderNoticeCenter(content,{data,startUnread:first,readOnly:true,onReload:load});
   return;
  }
  content.innerHTML=`<section class="run-sheet"><div class="run-top"><h1>내 배차</h1><span id="run-count"></span></div><p class="peek-day">${esc(data.day)} · ${data.orders.length}대</p><div id="find-vehicles"></div><div id="order-list"></div></section>`;
  displayOrders(content,data.orders,esc,true,true,true);
 }
 search.oninput=filter;
 search.onkeydown=e=>{if(e.key==='Enter'&&select.options.length===2){e.preventDefault();select.selectedIndex=1;load();}};
 select.onchange=load;
 date.oninput=()=>{if(select.value){clear('운송일을 선택하세요.');msg.textContent='';}};
 date.onchange=()=>{if(select.value)load();};
 refresh.onclick=()=>select.value?load():list();
 await list();
}
