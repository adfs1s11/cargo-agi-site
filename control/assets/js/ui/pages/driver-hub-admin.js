import {pointCall,pointPanel,routeName} from './point-admin.js';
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
 const call=(action,args={})=>request({op:'reward',action,month,...args});
 const keys=['check','read','vin','trip','notice','study','doc','goal','idea'];
 const acts={settings:'기준 변경',plan:'예산·지급일',goal:'목표 달성',idea:'개선 제안',cancel:'별도 보상 취소',approve:'월 정산 승인',reopen:'승인 취소',paid:'지급 완료'};
 const amt=v=>num(v)+'원',ym=d=>d.slice(0,7);
 const field=(key,v,label,minimum=1)=>`<input aria-label="${esc(label)}" type="number" required name="${key}" min="${minimum}" step="1" value="${v??''}" inputmode="numeric">`;
 const reason=(name='변경 사유')=>`<label>${name}<input name="note" required minlength="2" maxlength="140" autocomplete="off"></label>`;
 const button=(s,d=false)=>`<button type="submit" class="btn btn-primary" ${d?'disabled':''}>${s}</button>`;
 let month,tab='list',board,shop,q='',filter='all',busy=false,seq=0,person;
 const $=s=>host.querySelector(s);
 const flash=(s,bad=false)=>{
  const node=$('[data-msg]');if(!node)return;
  node.textContent=s;node.className=bad?'rw-bad':'rw-ok';if(s)node.scrollIntoView({block:'nearest'});
 };
 const panel=()=>$('.rw-view');
 async function load(refresh=false,msg=''){
  const current=++seq;
  host.innerHTML='<h2>운행 리워드</h2><p role="status">월별 내역을 확인하고 있습니다…</p>';
  try{
   const result=await call(refresh?'refresh':'board');
   const extra=await pointCall('view',ym(result.month)).catch(()=>null);
   if(!host.isConnected||current!==seq)return;
   board=result;month=ym(board.month);shop=extra;
   const members=new Map((shop?.members||[]).map(r=>[r.person,r]));
   for(const x of board.people)x.member=members.get(x.id);
   board.people.sort((a,b)=>a.name.localeCompare(b.name,'ko')||(a.plate||'').localeCompare(b.plate||'','ko',{numeric:true}));
   draw();if(person)await detail(person);if(msg)flash(msg);
  }catch(e){host.innerHTML='<p role="alert">리워드를 조회하지 못했습니다. 권한과 연결을 확인하세요.</p><button class="btn">다시 조회</button>';host.querySelector('button').onclick=()=>load()}
 }
 async function save(op,payload,prompt){
  if(busy||!confirm(prompt))return;
  busy=true;host.inert=true;
  try{
   if(op==='approve'&&payload.route)await pointCall('approve',month,payload);
   else await call(op,payload);
   await load(false,acts[op]+' 처리 내역을 저장했습니다.');
  }catch(e){flash((e.message||'저장 결과를 확인할 수 없습니다.')+' · 재시도 전에 새로 조회하세요.',true)}
  finally{busy=false;host.inert=false}
 }
 function draw(){
  const b=board,all=b.people.reduce((a,r)=>a+r.base+r.extra,0),paid=b.people.reduce((a,r)=>a+(r.paid?r.base+r.extra:0),0);
  const over=b.budget!=null&&all>b.budget;
  const badge=(t,n)=>`<div>${t}<strong>${n}</strong></div>`;
  const stale=Date.now()-Date.parse(b.checked)>900000;
  host.innerHTML=`<div class="rw-admin">
   <div class="rw-head"><h2>운행 리워드</h2><label>정산 월<input type="month" min="${new Date(b.started).toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'}).slice(0,7)}" max="${ym(b.current)}" value="${month}"></label><button class="btn" data-refresh>지금 집계</button></div>
   <p>1 P = 1원 · 기본 상한 ${b.dailyCeiling==null?'':'일 '+amt(b.dailyCeiling)+' / '}월 ${amt(b.ceiling)} · 지급 예정일 ${b.due||'미정'} · 최근 집계 ${esc(when(b.checked))}${stale?' · 집계 지연':''}</p>
   <div class="rw-totals">${badge('적립 인원',b.people.filter(x=>x.base+x.extra>0).length+'명')}${badge('월 적립 합계',amt(all))}${badge('월 지급 예산',b.budget==null?'미설정':amt(b.budget))}${badge('지급 완료',amt(paid))}</div>
   ${over?'<p class="rw-bad">예산 '+amt(all-b.budget)+' 초과 · 예산을 검토할 때까지 승인을 보류합니다.</p>':''}
   <div class="rw-switch">${[['list','기사별 정산'],['settings','적립 기준 설정'],['plan','예산·지급일'],['program','등급·운영 개시'],['store','용품·재고'],['orders','구매·반품'],['reconcile','월말 대조'],['history','변경 이력']].map(([k,l])=>`<button class="btn ${k===tab?'btn-primary':''}" aria-pressed="${tab===k}" data-rwtab="${k}">${l}</button>`).join('')}</div>
   <p>${!shop?'포인트 조회 실패 · 새로 조회하세요.':shop.stop?'이달 적립 중지':shop.start?'개시 · '+shop.members.length+'명 · 지급 완료에 구매 P 발행 포함':'이달 적립 개시 전 · 등급·운영 개시에서 대상과 예산을 확인하세요.'}</p><div data-msg role="status"></div><div class="rw-view"></div></div>`;
  $('input[type=month]').onchange=e=>{if(e.target.value&&e.target.checkValidity()){month=e.target.value;person=null;tab='list';load()}};
  $('[data-refresh]').onclick=()=>load(true);
  host.querySelectorAll('[data-rwtab]').forEach(btn=>btn.onclick=()=>{tab=btn.dataset.rwtab;person=null;draw()});
  if(tab==='settings')settings();
  if(tab==='plan')plan();
  if(tab==='list')list();
  if(tab==='history')history();
  if(['program','store','orders','reconcile'].includes(tab))pointPanel(panel(),b,shop,tab,text=>load(false,text));
 }
 function settings(){
  const b=board,locked=month!==ym(b.current)||!!shop?.start;
  panel().innerHTML=`<h3>적립 업무와 금액</h3>
  <p>${shop?.start?'개시한 월은 변경할 수 없습니다.':locked?'현재 월로 이동하면 기준을 변경할 수 있습니다.':'저장 이후 완료하는 업무부터 적용합니다. 기존 적립액은 유지합니다.'} 적용 시작 ${esc(when(b.effective))}</p>
  <form><fieldset ${locked?'disabled':''}>${b.dailyCeiling==null?'':'<label>기사 1인당 일 기본 상한 (원)'+field('dailyLimit',b.dailyCeiling,'일 상한',0)+'</label>'}<label>기사 1인당 월 기본 상한 (원)${field('limit',b.ceiling,'월 상한',0)}</label>
  <div class="rw-rules">${keys.map(k=>{const r=b.rules[k];return `<div><label><input type="checkbox" name="on-${k}" ${r.on?'checked':''}> ${esc(r.label)}</label><small>${esc(r.unit)} · ${['goal','idea'].includes(k)?'상한 외':k==='read'?'배차 확인 보상':'기본'}</small><label>${k==='idea'?'최소':'금액'} (원) ${field(k,r.amount,r.label+' 금액')}</label>${k==='idea'?'<label>최대 (원) '+field('max',r.max,'개선 제안 최대 금액')+'</label>':''}</div>`}).join('')}</div>
  <p>체크를 해제하면 금액이 남아 있어도 새로 적립되지 않습니다. 배차 확인 버튼은 계속 사용할 수 있습니다. 일·월 상한 중 하나가 0원이면 기본 적립이 중지됩니다. 한국시간 자정 기준이며 월간 목표와 개선 제안은 두 상한에서 제외됩니다.</p>
  ${reason()}${button('기준 확인 후 저장')}</fieldset></form>`;
  $('form').onsubmit=e=>{
   e.preventDefault();const f=new FormData(e.target),rules={};const changes=[];
   for(const k of keys){
    const r=b.rules[k],x=rules[k]={on:f.has('on-'+k),amount:+f.get(k)};
    if(k==='idea'){x.max=+f.get('max');if(x.max<x.amount){flash('제안 보상 최대 금액을 확인하세요.',true);return}}
    if(r.on!==x.on||r.amount!==x.amount||r.max!==x.max)changes.push(r.label+' '+(x.on?'사용':'중지')+' '+amt(x.amount)+(x.max?' ~ '+amt(x.max):''));
   }
   const ceiling=+f.get('limit'),dailyCeiling=f.has('dailyLimit')?+f.get('dailyLimit'):undefined;
   if(dailyCeiling!=null&&dailyCeiling!==b.dailyCeiling)changes.push('일 상한 '+amt(dailyCeiling));
   if(ceiling!==b.ceiling)changes.push('월 상한 '+amt(ceiling));
   if(!changes.length){flash('바뀐 항목이 없습니다.');return}
   save('settings',{policy:b.policy,rules,ceiling,dailyCeiling,note:f.get('note')},changes.join('\n')+'\n저장 후 발생한 업무부터 적용할까요?');
  };
 }
 function plan(){
  const b=board;
  panel().innerHTML=`<h3>${month} 지급 계획</h3><p>기본 적립과 별도 보상의 합계가 월 예산을 넘으면 지급 승인이 보류됩니다. 예산과 지급일은 월마다 지정하세요.</p>
  <form> <label>전체 월 예산 (원)${field('budget',b.budget,'전체 월 예산',0)}</label><label>지급 예정일<input type="date" name="due" required value="${b.due||''}"></label>${reason()}${button('지급 계획 저장')}</form>`;
  $('form').onsubmit=e=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.target));save('plan',{...f,version:b.version},month+' 예산 '+amt(f.budget)+' · 지급 예정일 '+f.due+'로 저장할까요?')};
 }
 function list(){
  panel().innerHTML=`<div class="rw-head"><h3>기사별 월 정산</h3><input type="search" aria-label="기사 또는 장비" placeholder="기사명·차량번호 검색"><select aria-label="정산 상태"><option value="all">전체 기사</option><option value="waiting">승인 전</option><option value="ready">지급 예정</option><option value="paid">지급 완료</option></select></div>
   <p>기사명을 선택하면 적립 내역을 검토하고 별도 보상을 추가할 수 있습니다. 실제 송금은 별도입니다.</p><div class="rw-table"></div>`;
  const input=$('input[type=search]'),sel=$('select');input.value=q;sel.value=filter;
  function render(){
   q=input.value;filter=sel.value;
   const rows=board.people.filter(x=>search(x.name+' '+(x.plate||''),q)&&(filter==='all'||filter===(x.paid?'paid':x.approved?'ready':x.base+x.extra?'waiting':'empty')));
   $('.rw-table').innerHTML=`<table><thead><tr><th>기사 / 장비</th><th>기본</th><th>별도 보상</th><th>합계</th><th>상태</th></tr></thead><tbody>${rows.map((x,i)=>`<tr><td><button type="button" data-rowid="${i}" class="btn">${esc(x.name)} · ${esc(x.plate||'차량 미연결')}</button></td><td>${amt(x.base)}</td><td>${amt(x.extra)}</td><td><b>${amt(x.base+x.extra)}</b></td><td>${x.member?routeName(x.member.route)+' · ':''}${x.paid?'지급 완료':x.approved?'지급 예정':x.base+x.extra?'승인 전':x.eligible?'적립 없음':'대상 외'}</td></tr>`).join('')}</tbody></table>${rows.length?'':'<p>해당하는 기사가 없습니다.</p>'}`;
   host.querySelectorAll('[data-rowid]').forEach(btn=>btn.onclick=()=>detail(rows[btn.dataset.rowid].id));
  }
  input.oninput=sel.onchange=render;render();
 }
 async function detail(id){
  const x=board.people.find(x=>x.id===id);
  if(!x)return;
  person=id;const ticket=++seq;
  panel().innerHTML='<p>개인별 적립 내역 조회 중…</p>';
  try{
   const r=await call('statement',{person:id});
   if(ticket!==seq||person!==id||!host.isConnected)return;
   const pay=r.payment,spec={person:id,stamp:r.stamp},name=x.name+' · '+(x.plate||'차량 미연결'),title=month+' '+name+' '+amt(r.total);
   const enabled=['goal','idea'].filter(k=>board.rules[k].on);
   panel().innerHTML=`<button class="btn" data-back>‹ 기사 목록</button><h3>${esc(name)} · ${amt(r.total)}</h3>
    <p>기본 ${amt(r.base)} + 별도 보상 ${amt(r.extra)} · ${pay?.paid?'지급 완료 '+esc(when(pay.paid)):pay?'지급 예정 '+(r.due||'미정'):'승인 전'}</p>
    ${!pay&&x.eligible&&x.member&&!shop.stop&&month===ym(board.current)&&enabled.length?`<details><summary>목표·제안 보상 추가</summary><form data-extra><label>보상 업무<select name="action">${enabled.map(k=>`<option value="${k}">${esc(board.rules[k].label)}</option>`).join('')}</select></label>
     <div data-range></div>${reason('기사에게 표시할 근거')}${button('별도 보상 등록')}</form></details>`:''}
    <p>${x.member?routeName(x.member.route)+' · '+x.member.pct+'%':'해당 월 참여 정보 없음'}</p><div class="rw-pay">${!pay?`<p>다음 달 1일 00시 20분 이후 승인 가능합니다. 예산과 지급 예정일을 먼저 설정하세요.</p><button class="btn btn-primary" data-approve ${!r.total||month===ym(board.current)||!r.due||!shop||shop.start&&!x.member?.route?'disabled':''}>월 정산 승인</button>`:!pay.paid?`<p>실제 이체를 마친 뒤에만 지급 완료로 기록합니다. 이 화면에서는 송금되지 않습니다.</p><form data-payment><label>실제 이체 금액${field('amount',null,'이체 확인 금액')}</label>${reason('이체 확인 메모 (계좌번호 제외)')}<label><input type="checkbox" required> 이체 완료 확인</label>${button('지급 완료 기록')}</form><button class="btn" data-reopen>승인 취소</button>`:''}</div>
    <h3>적립 근거 ${r.items.length}건</h3><div class="rw-table"><table><thead><tr><th>발생일</th><th>업무</th><th>근거</th><th>적립</th></tr></thead><tbody>${r.items.map(i=>`<tr><td>${esc(when(i.actual))}</td><td>${esc(i.label)}</td><td>${esc(i.detail)}</td><td>${i.voided?'취소':amt(i.amount)+(i.limit_kind||i.amount<i.rate?' ('+({daily:'일 ',monthly:'월 ',both:'일·월 '}[i.limit_kind]||'')+'상한)':'')} ${!pay&&!i.voided&&['goal','idea'].includes(i.kind)?`<button class="btn" data-cancel="${i.id}">취소</button>`:''}</td></tr>`).join('')}</tbody></table></div>`;
   $('[data-back]').onclick=()=>{person=null;draw()};
   const form=$('[data-extra]');
   if(form){
    const choose=form.querySelector('select');
    (choose.onchange=()=>{const a=board.rules[choose.value];$('[data-range]').innerHTML=choose.value==='idea'?`<label>제안 관리번호<input name="reference" required minlength="2" maxlength="70"></label><label>금액 ${amt(a.amount)} ~ ${amt(a.max)}${field('amount',a.amount,'제안 보상')}</label>`:amt(a.amount)+' · 월 1회'})();
    form.onsubmit=e=>{e.preventDefault();const f=Object.fromEntries(new FormData(form));save(f.action,{...f,...spec},month+' '+name+' '+amt(f.amount||board.rules.goal.amount)+'\n'+f.note+'\n별도 보상을 등록할까요?')};
   }
   host.querySelectorAll('[data-cancel],[data-reopen]').forEach(btn=>btn.onclick=()=>{
    const op=btn.hasAttribute('data-reopen')?'reopen':'cancel',note=prompt(acts[op]+' 사유를 입력하세요.');
    if(note)save(op,{...spec,id:btn.dataset.cancel,note},title+'\n'+acts[op]+'을 진행할까요?')
   });
   if($('[data-approve]'))$('[data-approve]').onclick=()=>save('approve',{...spec,route:x.member?.route,rev:x.member?.rev},title+(x.member?.route==='points'?'\n구매 포인트를 즉시 발행합니다. 이체 대상에서 제외되며 승인 후 취소할 수 없습니다. 발행할까요?':'\n정산금 지급 예정일 '+r.due+' · 승인할까요?'));
   if($('[data-payment]'))$('[data-payment]').onsubmit=e=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.target));if(+f.amount!==r.total){flash('승인 금액과 실제 이체 금액이 다릅니다.',true);return}save('paid',{...spec,...f,transferred:true},title+'\n이미 이체한 금액을 지급 완료로 기록할까요?')};
  }catch(e){if(ticket===seq&&person===id){person=null;draw();flash('개인 내역을 다시 확인하세요.',true)}}
 }
 function history(){
  panel().innerHTML='<h3>월별 처리 및 기준 변경 · 최근 60건</h3>'+board.history.map(e=>{
   const info=e.info||{},driver=board.people.find(t=>t.id===e.person);
   const lines=info.rates?['일 상한 '+(info.oldDaily==null?'미설정':amt(info.oldDaily))+' → '+(info.daily==null?'미설정':amt(info.daily)),'월 상한 '+amt(info.before)+' → '+amt(info.after),...keys.map(k=>{const t=info.rates[k];return t.label+' · '+(t.on?'사용':'중지')+' '+amt(t.amount)+(t.max?' ~ '+amt(t.max):'')})]:[info.amount?amt(info.amount):info.due?amt(info.budget)+' · '+info.due:'',info.ref||''];
   return `<details><summary>${esc(when(e.changed))} · ${esc(acts[e.op])} ${esc(driver?.name||'')}</summary><p>${esc(e.note||'월 정산 승인')} · ${esc(lines.join(' / '))}</p></details>`;
  }).join('')+(board.history.length?'':'<p>변경 내역이 없습니다.</p>');
 }
 load();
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
