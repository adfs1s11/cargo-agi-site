import {workspaceProfile,workspaceRpc,supabaseMode} from '../core/supabase-session.js';
import {esc,openModal} from '../core/utils.js';

const allowed=()=>supabaseMode()&&['admin','dispatch'].includes(workspaceProfile()?.role);
const call=(op,data={})=>workspaceRpc('mm_urgent_sms',{op,data});
const today=()=>new Date(Date.now()+32400000).toISOString().slice(0,10);
const plus=(day,n)=>new Date(Date.parse(day+'T00:00:00Z')+86400000*n).toISOString().slice(0,10);
const statuses={queued:'대기',sending:'전송 중',accepted:'업체 접수',failed:'접수 실패',unknown:'결과 미확인',delivered:'전달 완료',delivery_failed:'전달 실패',expired:'기한 초과'};
const counts=obj=>Object.entries(obj||{}).map(([k,n])=>(statuses[k]||k)+' '+n).join(' · ')||'없음';
const safetyTemplates=[
 ['폭설·눈길',`[M&M통운] 눈이 많이 내리고 있습니다.

1. 상하차 시 발판과 계단에서 미끄러지지 않도록 주의하고, 적재함 문을 열기 전에는 주변을 확인해 주세요.
2. 눈길에서는 서행하고, 앞차와의 거리를 평소보다 넉넉히 두세요.
3. 무리한 일정은 본부에서 조정하겠습니다. 지연이 예상되면 안전한 곳에 정차한 뒤 본부로 먼저 연락해 주세요.

안전이 먼저입니다. 오늘도 조심히 다녀오십시오.`],
 ['결빙 주의',`[M&M통운] 노면 결빙에 주의해 주세요.

출발 전 발판과 계단에 얼음이 있는지 확인해 주세요. 운행 중에는 속도를 줄이고 앞차와의 거리를 충분히 두세요.

운행이 어려우면 안전한 곳에 정차한 뒤 본부로 연락해 주세요. 일정을 조정하겠습니다.`],
 ['상하차 안전',`[M&M통운] 상하차 작업 전 잠시 확인해 주세요.

발판과 계단이 미끄럽지 않은지 살피고, 적재함 문을 열기 전 주변에 사람이 없는지 확인해 주세요. 출발 전에는 적재 차량의 고정 상태를 다시 확인해 주세요.

서두르지 마시고 안전하게 작업해 주십시오.`],
 ['일반 안전운전',`[M&M통운] 기사님, 오늘도 안전운전 부탁드립니다.

앞차와의 거리를 충분히 두고, 피곤하실 때는 안전한 곳에서 쉬어 가세요. 지연이 예상되면 정차 후 본부로 연락해 주세요. 무리한 일정은 조정하겠습니다.

안전이 먼저입니다. 오늘도 조심히 다녀오십시오.`]
];
const audience=s=>s.mode==='all'?'활동 중인 등록 기사 전체':s.allAssigned===true?'기간 내 배차 기사 전체':[s.brand,s.client].filter(Boolean).join(' · ');
const dates=s=>s.start===s.end?s.start:s.start+' ~ '+s.end;
const when=r=>r.span?'당일 및 익일':r.day_shift?'익일':'당일';
const options=(items,first)=>'<option value="">'+first+'</option>'+[...new Set(items)].sort().map(v=>'<option>'+esc(v)+'</option>').join('');
const people=rows=>'<div class="urgent-people">'+rows.map(p=>`<span>${esc(p.name)} · 끝 ${esc(p.last)} <b>${esc(p.state?statuses[p.state]+' '+(p.code||''):p.units+'건')}</b></span>`).join('')+'</div>';
export function urgentButton(all=false){
 return allowed()?`<button type="button" class="btn btn-danger" id="urgent-open">${all?'기사 전체 문자':'배차 긴급 문자'}</button>`:'';
}
export function openUrgent({all=false,date=today(),end=date,brand='',client=''}={}){
 if(!allowed())return;
 let running=false,version=0,review=null;
 openModal({title:all?'기사 전체 문자':'배차 긴급 문자',size:'wide',sub:'안전운전·긴급 공지 · 유료 장문 문자(LMS) · 한국 시간',
 canDismiss:()=>!running,
 body:`<section class="urgent-box">
 <nav><button class="btn btn-primary" data-u="compose">새 공지</button><button class="btn" data-u="logs">예약 관리 · 발송 이력</button></nav>
 <div data-u="form">
 ${all?'<p class="urgent-note">검색 결과와 관계없이 활동 중인 등록 기사 전체가 대상입니다. 비활동·유효하지 않은 번호는 제외합니다.</p>':`
 <div class="urgent-fields">
 <label>대상 범위<select class="select" data-u="range"><option value="filtered">브랜드·거래처별</option><option value="assigned">기간 내 배차 기사 전체</option></select></label>
 <label>발송 방식<select class="select" data-u="kind"><option value="now">즉시 발송</option><option value="once">한 번 예약</option><option value="daily">매일 예약</option></select></label>
 <label data-sched hidden>발송일 / 시작일<input class="input" type="date" data-u="first" value="${today()}"></label>
 <label data-u="until" hidden>종료일 포함<input class="input" type="date" data-u="last" value="${plus(today(),6)}"></label>
 <label data-sched hidden>발송 시각<input class="input" type="time" data-u="clock" value="20:00"></label>
 <label data-sched hidden>대상 운송일<select class="select" data-u="shift"><option value="1">발송 다음 날</option><option value="0">발송 당일</option></select></label>
 <label data-direct>운송 시작일<input class="input" type="date" data-u="start" value="${esc(date)}"></label>
 <label data-direct>운송 종료일<input class="input" type="date" data-u="end" value="${esc(end)}"></label>
 <label data-filter>브랜드<select class="select" data-u="brand"></select></label>
 <label data-filter>거래처<select class="select" data-u="client"></select></label>
 </div>
 <p class="urgent-note" data-u="spanNote" hidden>선택한 운송일의 모든 브랜드와 거래처가 대상입니다. 배차판의 검색 조건과 선택 행은 적용하지 않습니다. 같은 번호는 한 번만 포함합니다.</p>
 <p data-filter class="small muted">브랜드 또는 거래처를 선택하세요. 둘 다 선택하면 두 조건을 모두 적용합니다. GM 뷰익은 별도 항목입니다. 배차판에서 선택한 행과 무관하게 위 조건으로 조회합니다.</p>
 <div data-u="reuse"></div>`}
 <div class="urgent-line"><button class="btn btn-primary" type="button" data-u="lookup">발송 대상 조회</button><span class="small muted">문구 입력 없이 조회 가능</span></div><div data-u="targets" aria-live="polite"></div>
 <div class="urgent-line" role="group" aria-label="안전운전 문자 템플릿">
 <strong>안전운전 문구</strong><nav>${safetyTemplates.map(([name],i)=>`<button type="button" class="btn" data-safety="${i}">${esc(name)}</button>`).join('')}</nav></div>
 <label>공지 내용<textarea class="input" data-u="msg" rows="7"  maxlength="1800" placeholder="운송 시 꼭 확인할 내용을 입력하세요."></textarea></label>
 <div class="urgent-line"><span data-u="bytes">0 / 1,800 바이트</span><button class="btn btn-primary" data-u="preview">대상 및 문구 확인</button></div>
 <div data-u="review"></div>
 </div><div data-u="history" hidden></div>
 <p role="status" aria-live="polite" data-u="status"></p>
 </section>`,onMount(root){
 const el=k=>root.querySelector('[data-u="'+k+'"]'),val=k=>el(k)?.value||'';
 const note=t=>{el('status').textContent=t;};
 const reset=()=>{version++;review=null;el('review').replaceChildren();note('');el('bytes').textContent=new TextEncoder().encode(val('msg')).length+' / 1,800 바이트';};
 root.querySelectorAll('[data-safety]').forEach(button=>button.onclick=()=>{
  if(running||!allowed())return;
  const [name,text]=safetyTemplates[Number(button.dataset.safety)];
  if(val('msg').trim()&&val('msg')!==text&&!confirm('작성 중인 내용을 '+name+' 문구로 바꿀까요?'))return;
  el('msg').value=text;reset();el('msg').focus();
  note('문구를 수정한 뒤 대상 및 문구 확인을 눌러 주세요. 아직 발송되지 않았습니다.');
 });
 const assigned=()=>!all&&val('range')==='assigned';
 const mode=()=>all?'now':val('kind');
 function request(){
  const x={body:val('msg'),scope:{mode:'all'}};
  if(all)return x;
  x.scope={mode:'board',brand:val('brand'),client:val('client'),start:val('start'),end:val('end')};
  if(assigned())Object.assign(x.scope,{brand:'',client:'',allAssigned:true});
  if(mode()!=='now'){
   x.timing={first:val('first'),last:mode()==='once'?val('first'):val('last'),time:val('clock'),shift:Number(val('shift'))};
   x.scope.start=x.scope.end=plus(x.timing.first,x.timing.shift);
  }
  return x;
 }
 let fetchId=0;
 function clearTargets(){fetchId++;el('targets').replaceChildren();}
 async function lookup(scope,out){
  const id=++fetchId;
  out.textContent='운송일과 배차 기사를 대조하고 있습니다.';
  try{
   const r=await call('targets',{scope});
   if(id!==fetchId)return;
   const units=r.people.reduce((n,p)=>n+p.units,0);
   const total=Object.values(r.clients||{}).reduce((n,x)=>n+x,0);
   out.innerHTML=`<article><strong>${esc(audience(r.scope))} · ${r.scope.start?esc(dates(r.scope))+' 운송':''} 현재 대상 ${r.count}명</strong>
    ${r.scope.start?`<p>정상 배차 ${total}건 중 기사 확인 ${units}건 · ${esc(counts(r.clients))}</p>`:''}
    <p>제외(행 기준) · ${esc(counts(r.excluded))}</p>
    ${r.count?people(r.people):'<p>운송일, 브랜드, 거래처 및 기사 배정 상태를 확인하세요.</p>'}
    <small>발송 전 조회입니다. 동일 공지 중복은 문구 확인 단계에서 제외합니다.</small></article>`;
  }catch(e){if(id===fetchId)out.textContent='대상 조회 실패 · '+e.message;}
 }
 el('lookup').onclick=()=>{
  try{
   const {scope}=request();
   if(!all&&!scope.allAssigned&&!scope.brand&&!scope.client)throw Error('기간 내 배차 기사 전체를 지정하거나 브랜드 또는 거래처를 선택하세요.');
   lookup(scope,el('targets'));
  }catch(e){el('targets').textContent=e.message;}
 };
 let pick=0;
 async function filters(b=val('brand'),c=val('client')){
  if(all)return;
  clearTargets();
  const id=++pick,scheduled=mode()!=='now';
  root.querySelectorAll('[data-sched]').forEach(l=>l.hidden=!scheduled);
  root.querySelectorAll('[data-direct]').forEach(l=>l.hidden=scheduled);
  el('until').hidden=mode()!=='daily';
  root.querySelectorAll('[data-filter]').forEach(l=>l.hidden=assigned());
  el('spanNote').hidden=!assigned();
  el('reuse').hidden=assigned();
  if(assigned()){
   el('lookup').disabled=false;el('preview').disabled=false;
   return;
  }
  el('lookup').disabled=true;el('preview').disabled=true;
  try{
   const r=await call('options',{scope:request().scope});
   if(id!==pick)return;
   el('brand').innerHTML=options([...r.brands,'GM 뷰익',b].filter(Boolean),'전체 브랜드');
   el('client').innerHTML=options([...r.clients,c].filter(Boolean),'전체 거래처');
   el('brand').value=b;el('client').value=c;el('lookup').disabled=false;el('preview').disabled=false;
   reset();
  }catch(e){if(id===pick){note('기간을 확인해 주세요. '+e.message);el('lookup').disabled=false;}}
 }
 function reuse(r){
  tab(false);el('msg').value=r.body;
  el('range').value=r.scope.allAssigned?'assigned':'filtered';
  el('kind').value='once';el('first').value=plus(today(),1);el('shift').value=String(r.day_shift);
  el('clock').value=r.at;reset();filters(r.scope.brand,r.scope.client);
 }
 function tab(hist){
  reset();clearTargets();el('form').hidden=hist;el('history').hidden=!hist;
  el('compose').classList.toggle('btn-primary',!hist);el('logs').classList.toggle('btn-primary',hist);
 }
 el('compose').onclick=()=>tab(false);
 el('form').oninput=e=>{reset();if(e.target!==el('msg'))clearTargets();};
 el('form').onchange=e=>{
  if(e.target===el('msg'))return;
  reset();clearTargets();
  if(['range','start','end','first','kind','shift'].includes(e.target.dataset.u))filters();
 };
 el('preview').onclick=async()=>{
  reset();clearTargets();const v=version;
  try{
   const x=request();
   if(!all&&!x.scope.allAssigned&&!x.scope.brand&&!x.scope.client)throw Error('기간 내 배차 기사 전체를 지정하거나 브랜드 또는 거래처를 선택하세요.');
   if(!x.body.trim()||new TextEncoder().encode(x.body).length>1800)throw Error('문구를 입력하고 길이를 확인하세요.');
   note('서버에서 기사와 배차를 대조 중입니다.');
   const r=await call('preview',x);
   if(v!==version||!root.isConnected||!allowed())return;
   if(!r.key||r.scope?.mode!==x.scope.mode||!!r.scope.allAssigned!==!!x.scope.allAssigned||
      (!all&&(r.scope.start!==x.scope.start||r.scope.end!==x.scope.end||r.scope.brand!==x.scope.brand||r.scope.client!==x.scope.client))){
    throw Error('조회된 대상 범위가 다릅니다. 발송 조건을 다시 확인하세요.');
   }
   review={...x,key:r.key,confirmed:true};note('');
   const t=x.timing,what=t?'예약 등록':'유료 문자 발송';
   const period=t?dates({start:t.first,end:t.last})+' '+t.time+(t.first===t.last?' 1회':' 매일')+' · '+(t.shift?'익일':'당일')+' 운송':all?'즉시 발송':dates(r.scope)+' 운송 · 즉시 발송';
   el('review').innerHTML=`<article><strong>${esc(audience(r.scope))} · ${esc(period)}</strong>
    <p class="urgent-text">${esc(x.body)}</p><b>${t?'첫 발송일 기준 현재 예상':'발송 대상'} ${r.count}명</b>
    <p>제외 내역(행 기준) · ${esc(counts(r.excluded))}</p>
    ${people(r.people)}
    <p>동일 번호에는 같은 공지를 하루 한 번만 보냅니다. ${t?'예약 시각에 다시 조회하며 이후 변경된 기사도 포함됩니다. 대상이 없는 날은 건너뜁니다.':''}</p>
    <button class="btn btn-danger" data-u="submit" ${!r.count&&!t?'disabled':''}>${t?'예약 등록':r.count+'명에게 유료 문자 발송'}</button></article>`;
   el('review').scrollIntoView({block:'nearest'});
   el('submit').onclick=async()=>{
    if(!review||running||!allowed()||v!==version||!root.isConnected||!confirm(audience(r.scope)+' · '+period+'\n'+(t?'발송 시점 기준으로 대상 재선정':r.count+'명')+'\n'+x.body+'\n\n'+what+'하시겠습니까?'))return;
    const payload=review;running=true;reset();note('요청 중입니다.');
    root.querySelectorAll('button,textarea,select,input').forEach(f=>f.disabled=true);
    let done=false;
    try{await call(t?'schedule':'send',payload);done=true;}
    catch(e){note('요청 결과를 발송 이력에서 먼저 확인하세요. '+e.message);}
    finally{running=false;root.querySelectorAll('button,textarea,select,input').forEach(f=>f.disabled=false);}
    if(done){el('msg').value='';await history(t?'예약이 등록됐습니다.':'발송 요청을 등록했습니다. 새로고침으로 전달 결과를 확인하세요.');}
   };
  }catch(e){if(v===version)note(e.message);}
 };
 async function history(info=''){
  tab(true);const v=version,h=el('history');h.replaceChildren();note('예약과 발송 내역을 불러오는 중입니다.');
  try{
   const {rules,jobs,runs}=await call('history');
   if(v!==version)return;
   note('');
   h.innerHTML=`<div class="urgent-line"><strong>${esc(info||'한국 시간 기준')}</strong><button class="btn" data-u="refresh">새로고침</button></div>
    <h4>예약 관리</h4>${rules.map((r,i)=>`<article>
    <div class="urgent-line"><strong>${esc(audience(r.scope))} · ${r.stopped?'중지됨':r.active?'예약 중':'종료'}</strong>
    <span>${r.active?`<button class="btn" data-audience="${i}">발송 대상 조회</button>`:''}${!all?`<button class="btn" data-copy="${i}">다시 예약 작성</button>`:''}
    ${r.active?`<button class="btn btn-danger" data-stop="${i}">예약 중지</button>`:''}</span></div>
    <p>${esc(r.first_day===r.last_day?r.first_day+' 1회':r.first_day+' ~ '+(r.last_day||'계속')+' 매일')} ${esc(r.at)} · ${when(r)} 운송 · ${esc(r.author)}</p>
    <div class="urgent-text">${esc(r.body)}</div><div data-list="${i}"></div></article>`).join('')||'예약 없음'}
    <h4>예약 실행 결과</h4>${runs.map(r=>`<p>${esc([r.day,r.at,audience(r.scope),r.result].join(' · '))} · 제외 ${esc(counts(r.excluded))}</p>`).join('')||'실행 내역 없음'}
    <h4>최근 발송 이력</h4><p>업체 접수 후 전달 결과가 갱신됩니다. 결과 미확인은 중복 방지를 위해 재발송하지 않습니다.</p>
    ${jobs.map((j,i)=>`<article><strong>${esc(j.stamp)} · ${esc(audience(j.scope))} ${j.scope.start?esc(dates(j.scope))+' 운송':''} · ${esc(j.author)}</strong>
     <p class="urgent-text">${esc(j.body)}</p><b>${esc(counts(j.states))}</b><p>제외 · ${esc(counts(j.excluded))}</p>
     <button class="btn" data-detail="${i}">기사별 결과</button><div></div></article>`).join('')||'발송 이력 없음'}`;
   el('refresh').onclick=()=>history();
   h.querySelectorAll('[data-audience]').forEach(f=>f.onclick=()=>{
    const i=f.dataset.audience,r=rules[i],now=new Date(Date.now()+32400000).toISOString();
    const next=now.slice(11,16)>=r.at?plus(today(),1):today();
    const start=plus(r.first_day>next?r.first_day:next,r.day_shift);
    h.querySelectorAll('[data-list]').forEach(t=>t.replaceChildren());
    lookup({...r.scope,start,end:plus(start,r.span||0)},h.querySelector('[data-list="'+i+'"]'));
   });
   h.querySelectorAll('[data-copy]').forEach(f=>f.onclick=()=>reuse(rules[f.dataset.copy]));
   h.querySelectorAll('[data-detail]').forEach(f=>f.onclick=async()=>{
    try{f.nextElementSibling.innerHTML=people(await call('detail',{id:jobs[f.dataset.detail].id}));}catch(e){note(e.message);}
   });
   h.querySelectorAll('[data-stop]').forEach(f=>f.onclick=async()=>{
    const r=rules[f.dataset.stop];
    if(!confirm(audience(r.scope)+' '+r.at+' 예약을 중지할까요? 이미 요청된 문자는 취소되지 않습니다.'))return;
    f.disabled=true;
    try{await call('stop',{rule:r.id});await history('예약을 중지했습니다.');}catch(e){note(e.message);f.disabled=false;}
   });
  }catch(e){note('예약과 발송 이력을 확인하지 못했습니다. '+e.message);}
 }
 el('logs').onclick=()=>history();
 if(!all){
  filters(brand,client);
  call('history').then(({rules})=>{
   const last=rules.find(r=>r.scope.brand==='GM 뷰익');
   if(!last)return;
   el('reuse').innerHTML='<button class="btn" type="button">GM 뷰익 최근 문구로 예약 작성</button> <small>발송일을 확인한 뒤 예약하세요.</small>';
   el('reuse').firstChild.onclick=()=>{if(!val('msg')||confirm('작성 중인 문구를 바꿀까요?'))reuse(last);};
  }).catch(()=>{});
 }
 }});
}
