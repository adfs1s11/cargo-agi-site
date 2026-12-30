import {esc} from '../../core/utils.js';
import {readDeliverySchedule} from '../../core/supabase-session.js';
import {sourceHealth} from '../../core/board-shipping.js';

const dayAt=n=>new Date(Date.now()+32400000+86400000*n).toISOString().slice(0,10);
const stamp=t=>t?new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(t)):'';
const num=n=>n.toLocaleString('ko-KR');
const norm=s=>String(s||'').normalize('NFKC').toUpperCase().replace(/\s+/g,'');
const badges={empty:'선택일 미등록',error:'원본 갱신 확인 필요',archive:'이전 자료 제외',restricted:'권한 또는 기간 제한'};
function sourceCard(s){
 const note=s.version?'검수 '+s.inspect+' · '+s.version+'판':'';
 const info=[note,s.at&&'조회본 '+stamp(s.at)].filter(Boolean).join(' · ');
 const c=s.contact;
 const line=s.name==='BYD 예정표'&&c?.name&&/^010-\d{4}-\d{4}$/.test(c.phone)?
   `<div class="ds-contact">담당 ${esc(c.name)} <a href="tel:${c.phone.replaceAll('-','')}">${esc(c.phone)}</a></div>`:'';
 return `<div class="ds-source" data-state="${esc(s.state)}"><strong>${esc(s.name)}</strong>
 <span>${s.state==='ready'?num(s.count)+'대':badges[s.state]||'확인 필요'}</span>
 <small>${esc(info||'원본을 확인해 주세요.')}</small>${line}</div>`;
}
export function mountSchedule(view,load=readDeliverySchedule){
 const today=dayAt(0),tomorrow=dayAt(1);
 const url=new URL(location.href),params=new URLSearchParams(url.hash.split('?')[1]);
 view.innerHTML=`<link rel="stylesheet" href="assets/css/delivery-schedule.css">
 <div class="ds-page">
  <section class="card card-pad">
   <div class="ds-head"><div><h3>예정 차량 조회</h3><p>원본에 등록된 예정 물량입니다. 운송오더와 배차 상태는 배차판에서 확인하세요.</p></div>
   <a class="btn btn-outline" data-board data-link>배차판 열기 →</a></div>
   <div class="ds-controls"><label>예정일<input type="date" class="input" min="${dayAt(-30)}" max="${dayAt(90)}" data-date></label>
   <div class="ds-days"><button class="btn" data-today>오늘</button><button class="btn" data-tomorrow>내일</button></div>
   <label>브랜드<select class="select" data-brand><option value="ALL">전체 브랜드</option><option value="BYD">BYD</option><option value="TESLA">테슬라</option></select></label>
   <button class="btn btn-primary" data-refresh>새로고침</button></div>
   <div class="ds-jump" data-days></div><div class="ds-sources" data-sources></div>
   <p class="ds-help">BYD는 딜러도착일, 테슬라 검수 목록은 출고일, PH선광은 딜러도착일 기준입니다. 같은 브랜드·날짜·차대번호는 한 번만 표시합니다.</p>
  </section>
  <section class="card card-pad">
    <div class="ds-head"><h3>예정 차량 목록</h3><span class="ds-counts" data-count></span></div>
    <div class="ds-controls"><label class="ds-search">차량 검색<input class="input" type="search" data-search placeholder="차대번호 전체 또는 끝자리, 차종, 도착지" autocomplete="off"></label>
    <label>운송오더<select class="select" data-board-state><option value="">전체</option><option value="no">배차판 미등록</option><option value="yes">배차판 등록</option></select></label>
    <label>출고일 입력<select class="select" data-release><option value="">전체</option><option value="pending">미입력·미확인</option><option value="done">PH선광 입력</option></select></label></div>
    <div class="ds-status" role="status" data-status></div>
    <div class="ds-table" data-table></div><div class="ds-pager" data-pages></div>
    <p class="ds-help">배차판 등록은 동일 운송일과 차대번호가 일치하는 오더가 있다는 뜻입니다. 테슬라 재출고 순번이 붙은 경우 일치하는 운송 건이 하나일 때만 연결합니다. 기사 배정과 배송 완료는 배차판에서 확인하세요.</p>
  </section>
 </div>`;
 const el=k=>view.querySelector('[data-'+k+']'),date=el('date'),brand=el('brand'),state=el('board-state'),release=el('release'),search=el('search');
 date.value=params.get('date')||tomorrow;
 if(!date.value||!date.checkValidity())date.value=tomorrow;
 if(['TESLA','BYD'].includes(params.get('brand')))brand.value=params.get('brand');
 let data,page=0,current;
 const size=50;
 function show(n=0){
   if(!data)return;
   const needle=norm(search.value);
   const found=data.rows.filter(r=>(!needle||[r.vin,r.model,r.destination,r.source].some(t=>norm(t).includes(needle)))&&
     (!state.value||r.registered===(state.value==='yes'))&&(!release.value||(r.released===true)===(release.value==='done')));
   const registered=found.filter(r=>r.registered).length;
   const partial=data.sources.some(s=>['error','restricted'].includes(s.state));
   el('count').innerHTML=`<b>${partial?'확인분':'검색 결과'} ${num(found.length)}대</b><span>배차판 미등록 ${num(found.length-registered)}대</span><span>등록 ${num(registered)}대</span>`;
   page=n;
   const start=n*size,rows=found.slice(start,start+size);
   const warning=partial?'일부 원본을 확인할 수 없습니다. 표시된 원본 상태를 확인하세요. ':'';
   el('status').textContent=warning+(found.length?data.day+' · '+num(start+1)+'–'+num(start+rows.length)+' / '+num(found.length)+'대':
    data.rows.length?'검색 조건에 맞는 차량이 없습니다.':partial?'':'선택일에 등록된 예정 차량이 없습니다. 다른 등록일을 선택해 보세요.');
   el('table').innerHTML=!rows.length?'':`<table><thead><tr><th>브랜드</th><th>차대번호</th><th>차종</th><th>도착지</th><th>예정 원본</th><th>운송오더</th><th>PH선광 출고일</th></tr></thead>
     <tbody>${rows.map(r=>`<tr><td>${r.brand==='TESLA'?'테슬라':'BYD'}</td><td><strong>${esc(r.vin)}</strong></td><td>${esc(r.model||'—')}</td><td>${esc(r.destination||'—')}</td>
      <td>${esc(r.source)}</td><td><span class="ds-tag ${r.registered?'ds-on':''}">${r.registered?'등록':'미등록'}</span></td><td>${r.released===null?'미확인':r.released?'입력됨':'미입력'}</td></tr>`).join('')}</tbody></table>`;
   el('pages').innerHTML=found.length<=size?'':`<button class="btn" data-prev ${n?'':'disabled'}>이전</button> ${n+1} / ${Math.ceil(found.length/size)} <button class="btn" data-next ${start+size<found.length?'':'disabled'}>다음</button>`;
   if(el('prev'))el('prev').onclick=()=>show(page-1);
   if(el('next'))el('next').onclick=()=>show(page+1);
 }
 async function refresh(){
   current?.abort();
   const controller=current=new AbortController(),day=date.value,key=brand.value;
   data=null;
   for(const k of ['days','sources','count','table','pages'])el(k).replaceChildren();
   el('board').href='#/board?date='+day;
   el('today').setAttribute('aria-pressed',String(day===today));
   el('tomorrow').setAttribute('aria-pressed',String(day===tomorrow));
   if(!day||!date.checkValidity()){el('status').textContent='조회 가능한 날짜를 선택해 주세요. '+date.min+' ~ '+date.max;return;}
   el('status').textContent='예정 원본과 배차판을 대조하고 있습니다…';
   try{
    const result=await load(day,key,controller.signal);
    if(!view.isConnected||current!==controller)return;
    if(result.day!==day||result.brand!==key||!Array.isArray(result.rows)||!Array.isArray(result.sources))throw Error();
    const ph=result.sources.find(s=>s.name==='PH선광');
    if(ph&&(ph.state==='error'||(ph.state==='ready'&&sourceHealth('PH선광',day,{at:ph.at},Date.now())))){
      ph.state='error';
      for(const row of result.rows)if(row.brand==='TESLA')row.released=null;
    }
    el('sources').innerHTML=result.sources.map(sourceCard).join('');
    const options=result.dates.filter(d=>d>=date.min&&d<=date.max&&d!==day).sort((a,b)=>Math.abs(Date.parse(a)-Date.parse(day))-Math.abs(Date.parse(b)-Date.parse(day))).slice(0,6).sort();
    if(options.length){
      el('days').textContent='다른 등록일';
      for(const d of options){
        const b=document.createElement('button');b.className='btn btn-sm';b.textContent=d.slice(5).replace('-','/');
        b.onclick=()=>{date.value=d;refresh();};el('days').append(b);
      }
    }
    data=result;show();
   }catch(e){
    if(view.isConnected&&current===controller)el('status').textContent=[401,403].includes(e.status)?'로그인과 배차판 조회 권한을 확인해 주세요.':'예정 원본 또는 배차판을 조회하지 못했습니다. 새로고침해 주세요.';
   }
 }
 el('today').onclick=()=>{date.value=today;refresh();};
 el('tomorrow').onclick=()=>{date.value=tomorrow;refresh();};
 date.onchange=brand.onchange=el('refresh').onclick=refresh;
 state.onchange=release.onchange=search.oninput=()=>show();
 view.cancelSchedule=()=>current?.abort();
 return refresh();
}
export default function renderSchedule(view){return mountSchedule(view);}
