import {esc,nf} from '../core/utils.js';
import {workspaceRpc,workspaceProfile} from '../core/supabase-session.js';
import {matchMany} from '../core/multi-search.js';

const kinds={edits:'전체',drivers:'기사',equipment:'운송 차량',dispatch:'배차',products:'상품차량'};
const fields={name:'이름',vehicleNo:'운송 차량',plateNo:'차량번호',company:'소속',affiliation:'소속',companyId:'소속 연결',phone:'연락처',archivedAt:'보관 상태',driver:'배정 기사',driverName:'승무 기사',driverId:'기사 연결',operationProfile:'운영 구분',turn:'회전',capacity:'적재 대수',status:'상태',type:'유형',model:'차종',date:'운송일',vin:'차대번호',brand:'브랜드',weightKg:'중량(kg)',lengthMm:'전장(mm)',widthMm:'전폭(mm)',heightMm:'전고(mm)',wheelbaseMm:'축거(mm)',inspectionExpiry:'검사 만료',insuranceExpiry:'보험 만료'};
const inProgress=['accepted','sending'];
const needsCheck=['failed','uncertain'];
const resultText={delivered:'전달 완료',accepted:'접수 후 대기',failed:'실패',uncertain:'결과 불명확',sending:'처리 중'};
const stage={assigned:'배정',departed:'출발'};
const channel={staff:'직원',auto:'예약',gate:'기사 앱',other:'기타'};
const stamp=v=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(v));
const time=(v,day)=>{
 if(!v||!Number.isFinite(Date.parse(v)))return '—';
 const date=stamp(v);
 return (date===day?'':date.slice(5)+' ')+new Date(v).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hourCycle:'h23',hour:'2-digit',minute:'2-digit'});
};
const late=(r,clock)=>!r.arrived&&r.eta&&Date.parse(r.eta.replace(' ','T').replace(/T(\d\d:\d\d)$/,'T$1:00')+'+09:00')<clock;
const table=(titles,body)=>body?'<div class="op-scroll" role="region" tabindex="0" aria-label="'+esc(titles.join(' · '))+'"><table><thead><tr>'+titles.map(t=>'<th scope="col">'+t+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>':'<p class="op-empty">해당 조건에 맞는 기록이 없습니다.</p>';
const pill=(label,tone)=>'<span class="op-state op-'+tone+'">'+esc(label)+'</span>';
const stampDay=()=>stamp(Date.now());
const counts=(a,b,c)=>[a,b,c].map(([n,label])=>'<span><b>'+nf(n)+'</b>'+label+'</span>').join('');
const filters=(obj,key)=>Object.entries(obj).map(([v,label])=>'<button type="button" class="op-switch" data-filter="'+v+'" aria-pressed="'+(v===key)+'">'+esc(label)+'</button>').join('');
const statuses={active:'운영',inactive:'미운영',cancelled:'취소',notshipped:'미출고',support:'지원',normal:'일반',assigned:'배정',changed:'변경',retired:'퇴직·폐차'};
const val=v=>esc(statuses[v]||v||'—');
function changeDescription(r){
 if(r.action!=='edit')return r.action==='add'?'신규 등록':'삭제';
 return Object.entries(r.fields).map(([k,values])=>{
  const label=fields[k]||'항목';
  return '<span class="op-delta">'+label+(values.length?'　'+val(values[0])+' → <strong>'+val(values[1])+'</strong>':' 변경')+'</span>';
 }).join('');
}

export function tripPanel(head,day,alive,read=()=>workspaceRpc('mm_trip_monitor',{p_day:day},{timeoutMs:8000}),
 query=(part,page)=>workspaceRpc('mm_desk_activity',{p_day:day,p_section:part,p_offset:page},{timeoutMs:8500})){
 const admin=workspaceProfile()?.role==='admin';
 const names={trips:'기사 앱 운송 현황',sms:'문자 발송 이력',edits:'자료 수정 이력'};
 const panel=document.createElement('section');
 panel.className='desk-panel op-activity';
 panel.setAttribute('aria-label','수입차 운영 기록');
 const keys=Object.keys(names);
 panel.innerHTML='<div class="op-line"><h3>운영 기록 <small>'+esc(day)+'</small></h3><button class="btn btn-sm" type="button" data-refresh-trips>새로고침</button></div>'+
 '<div class="op-cards">'+keys.map(k=>'<button type="button" class="op-card" data-open="'+k+'" aria-expanded="false" aria-controls="op-'+k+'"><span class="op-heading">'+names[k]+'<i aria-hidden="true"></i></span><span class="op-values">조회 중…</span><small></small></button>').join('')+'</div>'+
 keys.map(k=>'<section id="op-'+k+'" class="op-content" aria-label="'+names[k]+'" hidden><div class="op-bar"></div><div class="op-body"></div></section>').join('');
 head.after(panel);
 const q=s=>panel.querySelector(s),card=k=>q('[data-open="'+k+'"]'),content=k=>q('#op-'+k);
 const bar=k=>content(k).querySelector('.op-bar'),body=k=>content(k).querySelector('.op-body');
 const refresh=q('[data-refresh-trips]');
 const live=()=>alive()&&panel.isConnected;
 const available=day<=stamp(Date.now()+86400000)&&day>=stamp(Date.now()-90*86400000);
 const data={},pending=new Set(),failed=new Set();
 let active='',timer,expiry,offset=0,dept='수입차',tripFilter='all',smsFilter='all',smsBasis='delivery',kind='edits',page=0,pagingError='',session=0;
 const trips=()=>data.trips.rows.filter(r=>dept==='전체'||dept===r.dept);
 const clock=()=>Date.now()+offset;
 const smsRows=()=>smsBasis==='delivery'?data.sms?.deliveryRows:data.sms?.rows;
 const priority=k=>head.querySelector('[data-urgent="'+k+'"]');
 function surface(k,value,detail){
  const b=priority(k);if(!b)return;
  const title=k==='sms'?'문자 실패·불명확':'도착 예정 경과';
  b.textContent=title+' '+(value==null?detail:nf(value)+'건 · '+detail+(failed.has(k)?' · 이전 자료':''))+' ›';
  b.classList.toggle('mm-check',value>0||failed.has(k));b.disabled=!available;
  const receipts=k==='sms'&&head.querySelector('[data-priority="receipts"]');
  if(receipts){
   receipts.disabled=!available;
   const rows=smsRows();
   receipts.querySelector('strong').textContent=rows?nf(rows.reduce((n,r)=>n+(inProgress.includes(r.status)?Number(r.n):0),0))+'건':detail;
   receipts.querySelector('small').textContent=(failed.has(k)?'조회 지연 · ':'')+(smsBasis==='delivery'?'배송일':'발송일')+' · 접수·전송 중';
   receipts.onclick=()=>{
    if(active!=='sms')card('sms').click();
    bar('sms').querySelector('[data-filter="progress"]').click();
    card('sms').focus();card('sms').scrollIntoView({block:'center'});
   };
  }
  b.onclick=()=>{
   if(active!==k)card(k).click();
   if(k==='trips'){bar(k).querySelector('input').value='';}
   bar(k).querySelector(k==='trips'?'[data-filter="late"]':'[data-filter="check"]').click();
   card(k).focus();card(k).scrollIntoView({block:'center'});
  };
 }
 function summary(k){
  const main=card(k).querySelector('.op-values'),small=card(k).querySelector('small'),d=data[k];
  card(k).classList.toggle('op-error',failed.has(k));
  if(!d){surface(k,null,available?'조회 지연':'조회 범위 밖');main.textContent=available?(failed.has(k)?'조회 지연':'조회 중…'):'조회 범위 밖';small.textContent=available?(failed.has(k)?'열어서 다시 조회':''):'최근 90일 ~ 내일';return;}
  let note='';
  if(k==='trips'){
   const rows=trips(),done=rows.filter(r=>r.arrived).length;
   main.innerHTML=counts([rows.length,'출발 보고'],[rows.length-done,'운행 중'],[done,'도착 완료']);
   const delayed=rows.filter(r=>late(r,clock())).length;
   surface(k,delayed,dept+' · 출발 보고 '+nf(rows.length)+'건 · 도착 '+nf(done)+'건');
   note=dept+(delayed?' · 예정 경과 '+nf(delayed)+'건':' · 보고 건수');
  }else if(k==='sms'){
   const lines=smsRows();
   const sum=states=>lines.reduce((n,r)=>n+(!states||states.includes(r.status)?Number(r.n):0),0);
   main.innerHTML=counts([sum(),'발송 시도'],[sum(['delivered']),'전달 완료'],[sum(needsCheck),'실패·불명확']);
   surface(k,sum(needsCheck),smsBasis==='delivery'&&d.deliveryRows?'배송일':'발송일');
   note=(smsBasis==='delivery'&&d.deliveryRows?'배송일 기준':'발송일 기준')+' · 배정 전달 '+nf(lines.reduce((n,r)=>n+(r.stage==='assigned'&&r.status==='delivered'?Number(r.vehicles||0):0),0))+'대 · 처리 중 '+nf(sum(inProgress))+'건';
  }else{
   const n=name=>d.counts[name]||0;
   main.innerHTML=counts([n('drivers'),'기사'],[n('equipment'),'운송 차량'],[n('dispatch'),'배차']);
   note='수정일 기준 · 상품차량 '+nf(n('products'))+'건';
  }
  small.textContent=(failed.has(k)?'갱신 지연 · 이전 자료 ':'')+note+' · '+time(d.checked,day);
 }
 function setup(){
  bar('trips').innerHTML='<label>부서 <select data-dept><option>수입차</option><option>KGM</option><option>전체</option></select></label>'+
   filters({all:'전체',moving:'운행 중',late:'예정 경과',done:'도착 완료'},'all')+'<input type="search" class="input" aria-label="운행 기사·도착지·차대번호 복수 검색" placeholder="기사 · 도착지 · 차대번호">';
  bar('sms').innerHTML='<label>집계일 <select data-sms-axis><option value="delivery">배송일 기준</option><option value="sent">발송일 기준</option></select></label>'+filters({all:'전체',assigned:'배정',departed:'출발',progress:'접수·전송 중',check:'실패·불명확'},'all')+
   (admin?'<a class="btn btn-sm" href="#/notice-monitor?day='+encodeURIComponent(day)+'">배송일별 배정 문자 관리</a>':'');
  q('[data-sms-axis]').onchange=e=>{smsBasis=e.target.value;summary('sms');draw('sms');};
  bar('edits').innerHTML=filters(kinds,'edits');
  q('[data-dept]').onchange=e=>{dept=e.target.value;summary('trips');draw('trips');};
  bar('trips').querySelector('input').oninput=()=>draw('trips');
  for(const k of keys){
   card(k).onclick=()=>{
    active=active===k?'':k;
    for(const x of keys){
     card(x).setAttribute('aria-expanded',String(x===active));content(x).hidden=x!==active;
     if(x!==active)body(x).replaceChildren();
    }
    if(active)draw(k);
   };
   bar(k).onclick=e=>{
    const b=e.target.closest('button[data-filter]');if(!b)return;
    const key=b.dataset.filter;
    for(const other of bar(k).querySelectorAll('button'))other.setAttribute('aria-pressed',String(b===other));
    if(k==='edits'){kind=key;page=0;pagingError='';loadEdits();return;}
    if(k==='trips')tripFilter=key;else smsFilter=key;
    draw(k);
   };
  }
 }
 function journeys(){
  const search=bar('trips').querySelector('input').value;
  const rows=trips().filter(r=>(tripFilter==='all'||(tripFilter==='late'?late(r,clock()):!!r.arrived===(tripFilter==='done')))&&matchMany([r.driver,r.to,r.vin,r.model,r.dept].join(' '),search));
  const point=v=>v&&Date.parse(v[2])>clock()?Number(v[0]).toFixed(3)+', '+Number(v[1]).toFixed(3):'—';
  return '<p>기사 앱에서 출발을 보고한 운송 '+nf(rows.length)+'건입니다. 도착 예정은 기사가 입력한 시각입니다.</p>'+
  table(['상태','기사 · 부서','도착지','차종 · 끝번호','출발','도착 예정','도착','출발 위치','도착 위치'],rows.map(r=>
   '<tr><td>'+(r.arrived?pill('도착 완료','good'):late(r,clock())?pill('예정 경과','warn'):pill('운행 중','blue'))+'</td><td>'+esc(r.driver)+' · '+esc(r.dept)+'</td><td>'+esc(r.to||'—')+'</td><td>'+esc([r.model,r.vin].filter(Boolean).join(' · '))+'</td><td>'+time(r.departed,day)+'</td><td>'+esc(r.eta?.slice(5)||'—')+'</td><td>'+time(r.arrived,day)+'</td><td>'+point(r.start)+'</td><td>'+point(r.end)+'</td></tr>').join(''))+
   '<p>위치는 기사 동의 시 출발·도착 지점만 약 100m 단위로 표시하며, 24시간 후 사라집니다.</p>';
 }
 function messages(){
  const byDelivery=smsBasis==='delivery';
  const rows=smsRows().filter(r=>{
   if(smsFilter==='progress')return inProgress.includes(r.status);
   if(smsFilter==='check')return needsCheck.includes(r.status);
   return smsFilter==='all'||smsFilter===r.stage;
  });
  return '<p>'+esc(day)+(byDelivery?' 배송분 · 전날에 보낸 문자도 포함합니다.':' 발송분 · 다른 배송일의 문자도 포함합니다.')+' 묶음 문자는 1건이며 차량 대수는 별도 표시합니다.</p>'+
   table(['최근 시도','배송일','브랜드','안내','발송 경로','처리 결과','문자 수','차량 수'],rows.map(r=>'<tr><td>'+time(r.last_at,day)+'</td><td>'+esc(r.day||'—')+'</td><td>'+esc(r.brand||'미분류')+'</td><td>'+esc(stage[r.stage]||'기타')+'</td><td>'+esc(channel[r.channel]||'기타')+'</td><td>'+pill(resultText[r.status]||'확인 필요',r.status==='delivered'?'good':['failed','uncertain'].includes(r.status)?'warn':'blue')+'</td><td>'+nf(r.n)+'건</td><td>'+(r.vehicles==null?'—':nf(r.vehicles)+'대')+'</td></tr>').join(''))+
   '<p>전달 완료는 통신사 결과입니다. 문자 수신자의 열람 여부는 알 수 없습니다.</p>';
 }
 function modifications(d){
  return '<p>한국시간 기록일 기준 '+nf(d.total)+'건 · 기사·운송 차량·상품차량의 주요 항목과 배차의 기사·차량·회전·운송일 등 변경을 표시합니다. 신규 배차는 제외합니다.</p>'+
  table(['기록 시각','구분','대상','변경 내용','기록 계정'],d.rows.map(r=>'<tr><td>'+time(r.at,day)+'</td><td>'+esc(kinds[r.kind])+'</td><td>'+esc(r.subject||'—')+'</td><td>'+changeDescription(r)+'</td><td>'+esc(r.by||'—')+'</td></tr>').join(''))+
  (d.total>30||page?'<div class="op-bar op-page"><button type="button" class="op-page-btn" data-move="-30" '+(!page?'disabled':'')+'>이전</button><span>'+nf(page+1)+'–'+nf(Math.min(page+30,d.total))+' / '+nf(d.total)+'건</span><button type="button" class="op-page-btn" data-move="30" '+(page+30>=d.total?'disabled':'')+'>다음</button></div>':'');
 }
 function draw(k){
  if(k!==active)return;
  const d=k==='edits'&&(kind!=='edits'||page)?data.detail:data[k];
  const warn=k==='edits'&&pagingError?pagingError:failed.has(k)?'조회가 지연되고 있습니다.':'';
  bar(k).hidden=!available;
  body(k).innerHTML=!available?'<p>90일 전부터 내일까지 조회할 수 있습니다.</p>':
   (warn?'<p role="alert">'+warn+' <button class="btn btn-sm" type="button" data-again>다시 조회</button></p>':'')+
   (!d?(warn?'':'<p role="status">기록 조회 중…</p>'):k==='trips'?journeys():k==='sms'?messages():modifications(d));
 }
 let detailTicket=0;
 async function loadEdits(){
  const id=++detailTicket;
  data.detail=null;draw('edits');
  if(!available||kind==='edits'&&!page)return;
  try{
   const d=await query(kind,page);
   if(!live()||id!==detailTicket)return;
   if(page>=d.total&&page>0){page=0;return loadEdits();}
   data.detail=d;pagingError='';
  }catch{if(id===detailTicket)pagingError='수정 내역을 불러오지 못했습니다.';}
  if(live()&&id===detailTicket)draw('edits');
 }
 async function load(k){
  if(!available||!live()||pending.has(k)||document.hidden)return;
  const id=session;
  pending.add(k);refresh.disabled=true;
  try{
   const result=await (k==='trips'?read():query(k,0));
   if(!live()||id!==session)return;
   if(!Array.isArray(result?.rows)||!Number.isFinite(Date.parse(result.checked))||(k==='edits'&&!result.counts))throw Error('no response');
   if(k==='trips')offset=Date.parse(result.checked)-Date.now();
   if(k==='sms'){
    const axis=q('[data-sms-axis]'),hasDelivery=Array.isArray(result.deliveryRows);
    axis.querySelector('[value="delivery"]').disabled=!hasDelivery;
    if(!hasDelivery)smsBasis=axis.value='sent';
   }
   data[k]=result;failed.delete(k);
  }catch{if(live()&&id===session)failed.add(k);}
  finally{
   if(id===session){
    pending.delete(k);refresh.disabled=!!pending.size;
    if(live()){summary(k);if(k==='trips')expire();draw(k);}
   }
  }
 }
 function expire(){
  clearTimeout(expiry);
  let next=Infinity;
  for(const r of data.trips?.rows||[]){
   if(!r.eta)continue;
   const left=Date.parse(r.departed)+86400000-clock();
   if(left<=0)r.eta=null;else if(left>0)next=Math.min(next,left);
  }
  for(const r of data.trips?.rows||[])for(const key of ['start','end']){
   const left=Date.parse(r[key]?.[2])-clock();
   if(left<=0)r[key]=null;else if(left>0)next=Math.min(next,left);
  }
  if(Number.isFinite(next))expiry=setTimeout(()=>{expire();summary('trips');draw('trips');},next+10);
 }
 panel.addEventListener('click',e=>{
  const b=e.target.closest('[data-move],[data-again]');if(!b)return;
  if(b.hasAttribute('data-again')){
   if(active==='edits'&&(page||kind!=='edits'))loadEdits();else load(active);
  }else{page=Math.max(0,page+Number(b.dataset.move));pagingError='';loadEdits();}
 });
 function tick(manual=false){
  if(!live()){
   clearInterval(timer);clearTimeout(expiry);document.removeEventListener('visibilitychange',tick);session++;detailTicket++;panel.remove();return;
  }
  if(document.hidden){
   session++;detailTicket++;pending.clear();clearTimeout(expiry);
   delete data.trips;body('trips').replaceChildren();return;
  }
  load('trips');
  if(manual||!data.sms||day>=stampDay())load('sms');
  if(manual||!data.edits||day===stampDay()&&Date.now()-Date.parse(data.edits.checked)>285000&&!(active==='edits'&&(page||kind!=='edits')))load('edits');
  if(manual&&(page||kind!=='edits'))loadEdits();
 }
 setup();refresh.onclick=()=>tick(true);
 if(!available){for(const k of keys){summary(k);card(k).disabled=true;}refresh.disabled=true;return;}
 timer=setInterval(()=>tick(false),60000);
 document.addEventListener('visibilitychange',tick);tick();
}
