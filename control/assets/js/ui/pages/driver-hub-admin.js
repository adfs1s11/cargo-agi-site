import {workspaceRpc,credentialPhotoUrl,workspaceProfile} from '../../core/supabase-session.js';
import {esc} from '../../core/utils.js';
import {state} from '../../core/data.js';
import {matchMany as search} from '../../core/multi-search.js';

const types={yard:'출고장·위치',safety:'안전·정비',work:'운송 요령',life:'복지·생활'};
const status={submitted:'검토 중',approved:'승인 완료',returned:'보완 요청'};
const num=n=>Number(n).toLocaleString('ko-KR');
const when=v=>new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false});
const request=p=>workspaceRpc('mm_driver_office',{p});
const message=(node,e)=>{node.textContent=e.message||'처리 내역을 확인한 뒤 다시 시도하세요.'};
const role=()=>workspaceProfile()?.role;
export function renderDriverOffice(host,key){
 host.className='card card-pad dh-office';
 if(key==='credits')return credits(host);
 let busy=false;
 async function load(){
  if(busy)return;
  busy=true;host.innerHTML='<p role="status">자료를 조회하고 있습니다…</p>';
  try{
   const list=await request({op:key});
   if(!host.isConnected)return;
   if(key==='tips')tips(host,list,load);
   else learning(host,list,load);
  }catch(e){host.innerHTML='<p role="alert"></p><button class="btn">다시 조회</button>';message(host.querySelector('p'),e);host.querySelector('button').onclick=load}
  finally{busy=false}
 }
 load();
}
function tips(host,rows,refresh){
 host.innerHTML=`<h2>기사 정보 게시판</h2><p>일반 기사 앱에 로그인한 기사에게만 보입니다. 필독 확인이 필요한 내용은 공지 관리에서 작성하세요.</p>
 <div class="dh-admin-grid"><div><button class="btn btn-primary" data-new>새 글 작성</button><input type="search" aria-label="게시글 검색" placeholder="제목·본문 검색"><div data-posts></div></div>
 <form><fieldset><legend>새 글 작성</legend>
 <label>분류<select name="category">${Object.entries(types).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')}</select></label>
 <label>제목<input name="subject" required maxlength="90"></label><label>본문<textarea name="content" rows="8" required maxlength="4000" placeholder="매출 단가, 개인 연락처, 고객 정보는 게시하지 마세요."></textarea></label>
 <label><input type="checkbox" name="pinned"> 상단 고정</label>
 <label><input type="checkbox" name="published"> 기사 앱에 게시</label>
 <button class="btn btn-primary">저장</button></fieldset><p role="status"></p></form></div>`;
 const form=host.querySelector('form'),f=form.elements,output=form.querySelector('p'),list=host.querySelector('[data-posts]'),q=host.querySelector('input[type=search]');
 let current;
 function edit(row){
  if(f[0].disabled)return;
  current=row||{id:crypto.randomUUID(),version:0};
  form.querySelector('legend').textContent=row?'게시글 수정':'새 글 작성';
  f.subject.value=row?.title||'';f.content.value=row?.content||'';f.category.value=row?.category||'yard';f.published.checked=!!row?.published;f.pinned.checked=!!row?.pinned;
  output.textContent='';if(row)f.subject.focus();
 }
 function draw(){
  list.replaceChildren();
  for(const row of rows.filter(r=>search(r.title+' '+r.content,q.value))){
   const b=document.createElement('button');b.type='button';b.className='btn dh-post';
   b.innerHTML='<small>'+(row.published?'게시 중':'비공개')+(row.pinned?' · 고정':'')+' · '+types[row.category]+' · '+esc(when(row.changed))+'</small><b>'+esc(row.title)+'</b>';
   b.onclick=()=>edit(row);list.append(b);
  }
  if(!list.childElementCount)list.textContent='표시할 글이 없습니다.';
 }
 q.oninput=draw;host.querySelector('[data-new]').onclick=()=>{edit();f.subject.focus()};draw();edit();
 form.onsubmit=async e=>{
  e.preventDefault();if(f[0].disabled)return;
  const post={op:'publish',id:current.id,version:current.version,category:f.category.value,title:f.subject.value.trim(),content:f.content.value.trim(),pinned:f.pinned.checked,published:f.published.checked};
  if(!post.title||!post.content){output.textContent='제목과 본문을 입력하세요.';return}
  if(post.published&&!confirm('일반 기사 앱에 이 글을 게시할까요?'))return;
  f[0].disabled=true;
  try{await request(post);await refresh()}catch(err){message(output,err)}finally{f[0].disabled=false}
 };
}
function credits(host){
 if(role()!=='admin')return;
 const drivers=state.drivers.filter(d=>d.id&&d.name).sort((a,b)=>a.name.localeCompare(b.name,'ko-KR'));
 const label=d=>[d.name,d.company,d.vehicleNo,d.phone&&'끝 '+d.phone.replace(/\D/g,'').slice(-4),d.status==='active'?'':'비활성'].filter(Boolean).join(' · ');
 host.innerHTML=`<h2>포인트 부여·정산</h2><p>기사에게 사유가 그대로 표시됩니다. 포인트 정산은 잔액에서 차감하며 현금 지급이나 운송료 마감 처리는 하지 않습니다.</p>
 <div class="dh-admin-grid"><div><label>기사 찾기<input type="search" placeholder="기사명·소속·차량번호"></label>
 <label>대상 기사<select size="10" aria-label="대상 기사"></select></label></div><div data-ledger>대상 기사를 선택하세요.</div></div>`;
 const select=host.querySelector('select'),input=host.querySelector('input'),view=host.querySelector('[data-ledger]');
 let token=0;
 const active=id=>id===token&&host.isConnected;
 function options(){
  token++;view.textContent='대상 기사를 선택하세요.';
  select.replaceChildren(...drivers.filter(d=>search(label(d),input.value)).map(d=>new Option(label(d),d.id)));
  select.selectedIndex=-1;
  if(!select.options.length)view.textContent='일치하는 기사가 없습니다.';
 }
 input.oninput=options;options();
 select.onchange=load;
 async function load(){
  const person=drivers.find(d=>d.id===select.value),id=++token;
  if(!person)return;
  view.textContent='잔액 확인 중…';
  try{const r=await request({op:'credits',driver:person.id});if(active(id))draw(person,r,id)}
  catch(e){if(active(id)){view.innerHTML='<p></p><button class="btn">다시 조회</button>';message(view.querySelector('p'),e);view.querySelector('button').onclick=load}}
 }
 function draw(person,data,id){
  view.innerHTML=`<h3>${esc(label(person))}</h3><p class="dh-total">잔액 ${num(data.balance)} P · 누적 정산 ${num(data.settled)} P</p>
   <form><fieldset><label>처리 구분<select name="op">${person.status==='active'?'<option value="grant">포인트 부여</option>':''}<option value="settle">정산 차감</option></select></label>
   <label>포인트<input required type="number" name="amount" min="1" max="10000000" step="1" inputmode="numeric"></label>
   <label>기사에게 표시할 사유<input required name="reason" maxlength="200"></label>
   <button class="btn btn-primary">대상·포인트 확인 후 저장</button></fieldset><p role="status"></p></form>
   <h3>처리 이력</h3><div data-history></div><button type="button" class="btn" data-more>이전 내역 보기</button><button type="button" class="btn" data-refresh>새로 조회</button>`;
  const form=view.querySelector('form'),f=form.elements,output=form.querySelector('p'),list=view.querySelector('[data-history]'),more=view.querySelector('[data-more]');
  const retry=view.querySelector('[data-refresh]');retry.onclick=load;
  function history(rows){
   if(!list.childElementCount&&!rows.length)list.textContent='이력이 없습니다.';
   for(const r of rows.slice(0,50)){
    const el=document.createElement('div');el.className='dh-line';
    el.innerHTML='<small>'+esc(when(r.created))+'</small> <b>'+(r.op==='grant'?'적립 +':'정산 −')+num(r.points)+' P</b> · 잔액 '+num(r.balance)+' P<p>'+esc(r.reason)+'</p>';list.append(el);
   }
   more.hidden=rows.length<51;
   more.onclick=async()=>{
    more.disabled=true;
    try{const next=await request({op:'credits',driver:person.id,before:rows[49].seq});if(next.version!==data.version)throw Error('잔액이 변경됐습니다. 새로 조회하세요.');if(active(id))history(next.entries)}
    catch(e){message(output,e)}finally{more.disabled=false}
   };
  }
  history(data.entries);
  let key=crypto.randomUUID();
  form.oninput=()=>{key=crypto.randomUUID();output.textContent=''};
  form.onsubmit=async e=>{
   e.preventDefault();if(!active(id)||f[0].disabled)return;
   const op=f.op.value,points=Number(f.amount.value),reason=f.reason.value.trim();
   if(!reason){output.textContent='처리 사유를 입력하세요.';return}
   if(op==='settle'&&points>data.balance){output.textContent='잔액을 초과했습니다.';return}
   if(!confirm(label(person)+'\n'+(op==='grant'?'부여 +':'정산 −')+num(points)+' P · 처리 후 '+num(data.balance+(op==='grant'?points:-points))+' P\n'+reason+'\n저장할까요?'))return;
   select.disabled=input.disabled=f[0].disabled=retry.disabled=true;
   try{
    const result=await request({op,id:key,driver:person.id,version:data.version,points,reason});
    if(active(id)){draw(person,result,++token);view.querySelector('[role=status]').textContent='저장했습니다.'}
   }catch(err){message(output,err)}finally{select.disabled=input.disabled=f[0].disabled=retry.disabled=false}
  };
 }
}
function learning(host,rows,refresh){
 host.innerHTML='<h2>교육·자격 증빙 검토</h2><p>검토 대기 건을 먼저 표시합니다. 보완 요청 시 기사에게 사유가 표시됩니다.</p><div class="dh-filters"><select aria-label="검토 상태"><option value="submitted">검토 중</option><option value="approved">승인 완료</option><option value="returned">보완 요청</option><option value="">전체</option></select><input type="search" aria-label="증빙 검색" placeholder="기사·차량·교육명 검색"><button class="btn">새로 조회</button></div><div data-list></div>';
 const q=host.querySelector('input'),filter=host.querySelector('select'),list=host.querySelector('[data-list]');
 host.querySelector('button').onclick=refresh;
 function draw(){
  list.replaceChildren();
  for(const r of rows.filter(r=>(!filter.value||r.status===filter.value)&&search([r.name,r.company,r.plate,r.title].join(' '),q.value))){
   const item=document.createElement('article');item.className='dh-line';
   item.innerHTML=`<small>${status[r.status]} · ${r.kind==='education'?'교육':'자격'} · 제출 ${esc(when(r.submitted))}</small>
   <h3>${esc([r.name,r.company,r.plate].filter(Boolean).join(' · '))} / ${esc(r.title)}</h3><p>취득 ${esc(r.acquired)} · 만료 ${esc(r.expiry||'미기재')}</p>
   <button class="btn" data-photo>증빙 사진 보기</button><div data-img></div>
   ${r.status==='submitted'?'<label>담당자 의견<input maxlength="250" placeholder="보완 요청 시 필수"></label><button class="btn btn-primary" data-status="approved">승인</button> <button class="btn" data-status="returned">보완 요청</button>':'<p>'+esc(r.feedback||'')+'</p>'}<p role="status"></p>`;
   const output=item.querySelector('[role=status]'),pic=item.querySelector('[data-photo]'),holder=item.querySelector('[data-img]');
   pic.onclick=async()=>{
    if(holder.childElementCount){holder.replaceChildren();pic.textContent='증빙 사진 보기';return}
    pic.disabled=true;
    try{const img=document.createElement('img');img.alt='제출한 교육·자격 증빙';img.referrerPolicy='no-referrer';img.src=await credentialPhotoUrl(r.path);await img.decode();holder.append(img);pic.textContent='사진 닫기'}
    catch{output.textContent='사진을 불러오지 못했습니다. 권한을 확인하고 다시 조회하세요.'}finally{pic.disabled=false}
   };
   for(const b of item.querySelectorAll('[data-status]'))b.onclick=async()=>{
    const reason=item.querySelector('input').value.trim(),state=b.dataset.status;
    if(state==='returned'&&!reason){output.textContent='보완할 내용을 입력하세요.';return}
    if(!confirm(r.name+' · '+r.title+'\n'+b.textContent+' 처리할까요?'))return;
    const controls=item.querySelectorAll('[data-status]');controls.forEach(x=>x.disabled=true);
    try{await request({op:'review',status:state,id:r.id,reason});await refresh()}catch(err){message(output,err);controls.forEach(x=>x.disabled=false)}
   };
   list.append(item);
  }
  if(!list.childElementCount)list.textContent='해당 증빙이 없습니다.';
 }
 q.oninput=filter.onchange=draw;draw();
}
