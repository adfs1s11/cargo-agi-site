import {matches,readPhoto} from './scan.js';
const endpoint='https://wlrtwatqcspdroraeuni.supabase.co/functions/v1/truck-crew';
const q=s=>document.querySelector(s),app=q('#app'),status=q('#status'),exit=q('#exit');
const key='mnm.truck.crew.v1';
let token=sessionStorage.getItem(key)||'',challenge='',rows=[],busy=false,verified=null,person='';
let takingPhoto=false,drill=null,pool=null,training=false;
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const date=value=>new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function clear(){
 token=challenge=person='';rows=[];verified=drill=pool=null;training=false;sessionStorage.removeItem(key);login();
}
async function request(action,options={}){
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),22000);
 try{
  const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',credentials:'omit',cache:'no-store',signal:controller.signal,body:JSON.stringify({action,...options,...(token?{token}:{})})});
  const data=await response.json();
  if(data.state==='denied'){
   if(token){clear();throw Error('로그인이 만료되었습니다. 다시 인증하세요.');}
   throw Error(challenge?'인증번호가 맞지 않거나 만료되었습니다.':'전용 계정의 번호·비밀번호를 확인하세요. 반복 시도한 경우 잠시 후 다시 시도하세요.');
  }
  if(data.state==='delivery')throw Error('문자 접수를 확인하지 못했습니다. 1분 뒤 다시 시도하세요.');
  if(data.state==='mismatch')throw Error('운송 대상 차량을 찾지 못했습니다. 담당자에게 목록 확인 또는 출발 체크를 요청하세요.');
  if(data.state==='refresh')throw Error('차량 정보나 운송 상태가 변경되었습니다. 최신 목록을 확인하세요.');
  if(data.state==='moving')throw Error('이미 운송 중인 차량입니다. 본인이 출발을 보고했다면 새로고침하세요.');
  if(data.state==='closed')throw Error('이미 도착 또는 종료 처리된 차량입니다.');
  if(data.state==='duplicate')throw Error('같은 번호가 여러 건입니다. 전체 17자리를 촬영하거나 담당자에게 확인하세요.');
  if(data.state==='expired')throw Error('촬영 후 5분이 지났습니다. 차대번호를 다시 촬영하세요.');
  if(data.state==='busy'||data.state==='paused')throw Error('현재 원장 저장이 어렵습니다. 잠시 후 새로고침해 주세요.');
  if(data.state==='practice')throw Error('연습 계정은 실제 운송을 보고할 수 없습니다.');
  if(!response.ok||!['ok','sent'].includes(data.state))throw Error('처리 결과를 확인하지 못했습니다. 다시 조회하세요.');
  return data;
 }finally{clearTimeout(timeout);}
}
async function run(fn){
 if(busy)return;
 busy=true;status.classList.remove('saved');status.textContent='처리 중…';document.querySelectorAll('button').forEach(b=>b.disabled=true);
 try{const msg=await fn();status.textContent=msg||'';status.classList.toggle('saved',!!msg);}
 catch(e){status.textContent=e.name==='AbortError'||e instanceof TypeError||e instanceof SyntaxError?'응답을 확인하지 못했습니다. 다시 보내기 전에 새로고침하세요.':e.message;}
 finally{busy=false;document.querySelectorAll('button').forEach(b=>b.disabled=false);}
}
function login(){
 exit.hidden=true;
 app.innerHTML=`<form><h1>상용트럭 전용 로그인</h1><p>관리자가 별도 발급한 상용트럭 기사 계정으로 접속하세요.</p>
 <label>휴대폰 번호<input name="phone" type="tel" inputmode="tel" autocomplete="username" maxlength="13" required></label>
 <label>비밀번호<input name="password" type="password" autocomplete="current-password" minlength="12" maxlength="128" required></label>
 <button type="button" id="reveal" aria-pressed="false">비밀번호 보기</button>
 <button type="submit" class="primary">인증문자 받기</button></form>`;
 q('#reveal').onclick=e=>{
  const field=q('[name=password]'),show=field.type==='password';
  field.type=show?'text':'password';e.currentTarget.setAttribute('aria-pressed',String(show));
  e.currentTarget.textContent=show?'비밀번호 가리기':'비밀번호 보기';
 };
 q('form').onsubmit=e=>{e.preventDefault();const f=e.currentTarget;
  if(f.elements.password.type==='text')q('#reveal').click();
  run(async()=>{
  const phone=f.elements.phone.value.replace(/[\s-]/g,'');
  if(!/^010\d{8}$/.test(phone))throw Error('휴대폰 번호 11자리를 입력하세요.');
  const r=await request('start',{phone,password:f.elements.password.value});challenge=r.challenge;
  app.innerHTML=`<form><h1>문자 인증</h1><p>휴대폰 끝자리 ${phone.slice(-4)}로 보낸 번호를 5분 안에 입력하세요.</p><label>인증번호 6자리<input id="pin" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required></label><button class="primary">인증하고 상차 화면 열기</button><button type="button" id="back">처음으로</button></form>`;
  q('#pin').focus();q('#back').onclick=()=>{clear();status.textContent='';};
  q('form').onsubmit=e=>{e.preventDefault();run(async()=>{
   const result=await request('verify',{challenge,code:q('#pin').value});
   challenge='';token=result.token;sessionStorage.setItem(key,token);await refresh();
  });};
 });};
}
function retryView(){
 app.innerHTML='<button class="wide" id="reload">운송 현황 다시 조회</button>';
 q('#reload').onclick=()=>run(refresh);
}
async function refresh(){
 exit.hidden=false;takingPhoto=false;verified=drill=pool=null;rows=[];training=false;retryView();
 const data=await request('list');
 rows=data.rows;person=data.name;pool=data.portBoard?data.pool:null;
 training=data.practice===true||person.endsWith('(상용 테스트)')||person==='테스트';
 draw();
}
async function scan(file){
 verified=null;draw();
 status.textContent='바코드 확인 중…';
 const codes=await readPhoto(file);
 if(drill||!pool){
  verified=matches(rows,codes);
 }else{
  if(codes.length!==1)throw Error(codes.length?'여러 바코드가 보입니다. 차량 한 대의 차대번호만 촬영하세요.':'양 끝이 보이게 다시 찍거나 담당자에게 출발 체크를 요청하세요.');
  status.textContent='공동 배차 대조 중…';
  const result=await request('list',{barcode:codes[0]});
  if(!result.vehicle?.truck||!result.vehicle.run||result.practice!==training)throw Error('배차 대조 정보를 다시 조회하세요.');
  verified=matches([result.vehicle],codes);
  if(training){drill=verified.row;rows=[drill];}
 }
 draw();q('.match').scrollIntoView({block:'center'});
}
function card(r,i){
 const checked=verified?.row===r,done=r.end||r.closed;
 const ship=[r.vessel,r.voyage].filter(Boolean).map(esc).join(' · ');
 return `<article class="${done?'done':r.start?'moving':checked?'match':''}">
 <div class="row"><h2>${esc(r.brand)} ${esc(r.model)}</h2><span>${done?(r.end?'도착 완료':'종료'):r.start?'운송 중':checked?'번호 일치':'상차 대기'}</span></div>
 <p class="vin">${esc(r.vin)}</p>${ship?'<p>'+ship+'</p>':''}<b>${esc(r.origin||'출발지 미정')} → ${esc(r.destination||'도착지 미정')}</b>
 ${r.start?'<p>출발 '+date(r.start)+'</p>':''}${r.end?'<p>도착 '+date(r.end)+'</p>':''}
 ${checked?`<p>촬영 번호 ${esc(verified.value)}</p><small>차대번호와 도착지를 확인하세요.</small>
`:''}
 ${!done&&(checked||r.start)&&(!training||drill)?`<button class="primary" data-report="${i}">${drill?'연습 · ':''}${r.start?'도착 보고':'상차·출발 보고'}</button>`:''}
 ${checked&&!drill?'<button id="cancel-preview">이 차량 선택 취소</button>':''}</article>`;
}
function askReport(button,r){
 if(busy||r.end||r.closed||(!r.start&&verified?.row!==r))return;
 const arriving=!!r.start;
 if(!training&&(!r.truck||!r.run)){
  status.textContent='운행 정보가 누락됐습니다. 새로고침 후 다시 확인하세요.';return;
 }
 const verb=arriving?'도착':'출발';
 const el=button.closest('article');
 app.querySelectorAll('[data-confirm]').forEach(box=>box.remove());
 app.querySelectorAll('[data-report]').forEach(b=>b.hidden=false);
 const box=document.createElement('div');box.dataset.confirm='';box.className='confirm-trip';
 box.innerHTML=`<strong>${training?'연습 · ':''}${esc(r.vin)}</strong>
 <p>${esc(r.destination||'도착지 미정')} · ${arriving?'실제 도착하셨나요?':'이 차량을 적재하고 출발하시나요?'}</p>
 <small>${training?'연습 기록만 변경합니다.':'저장한 시각이 '+verb+' 시각으로 기록됩니다.'}</small>
 <div class="decision"><button type="button" data-back>취소</button>
 <button type="button" class="primary" data-save>${training?'연습 · ':''}${arriving?'도착 완료 저장':'출발 저장'}</button></div>`;
 button.hidden=true;button.after(box);status.textContent='';
 box.querySelector('[data-back]').onclick=()=>{box.remove();button.hidden=false;button.focus();};
 box.querySelector('[data-save]').onclick=()=>{
  if(busy||!box.isConnected)return;
  if(training){
   if(!drill||r!==drill)return;
   r[arriving?'end':'start']=new Date().toISOString();verified=null;draw();return;
  }
  run(()=>submitTrip(r,arriving));
 };
 box.scrollIntoView({block:'nearest'});
}
async function submitTrip(r,arriving){
 const verb=arriving?'도착':'출발',action=arriving?'arrive':'depart';
 const payload={truck:r.truck,run:r.run};
 if(!arriving){
  if(verified?.row!==r||!verified.value)throw Error('차대번호를 다시 확인하세요.');
  payload.barcode=verified.value;
 }
 const tag='차대번호 끝 '+String(r.vin).slice(-6);
 let error=null;
 status.textContent=verb+' 보고를 저장하고 있습니다…';
 try{await request(action,payload);}
 catch(e){
  if(!token)throw e;
  error=e;
 }
 // A lost response may still mean a committed report. Only repeat the read.
 status.textContent='최신 운행 기록을 확인하고 있습니다…';
 try{await refresh();}
 catch(e){
  if(!token)throw e;
  throw Error(tag+' · '+(error?'저장 여부를 확인하지 못했습니다.':'서버에서 저장했으나 목록 조회가 지연됩니다.')+' 운송 현황 다시 조회를 눌러 확인하세요.');
 }
 const current=rows.find(x=>x.truck===r.truck);
 const stamp=arriving?current?.end:current?.start;
 window.scrollTo(0,0);
 if(stamp){
  return tag+' · '+(arriving?'도착 완료':'출발 기록')+' '+date(stamp)+(error?' (서버 기록 확인)':'');
 }
 if(error){
  const msg=error.name==='AbortError'||error instanceof TypeError||error instanceof SyntaxError?'통신 오류가 발생했습니다.':error.message;
  throw Error(tag+' · '+verb+' 기록을 확인하지 못했습니다. '+msg);
 }
 throw Error(tag+' · '+verb+' 처리 결과를 목록에서 확인할 수 없습니다. 새로고침 후 담당자에게 문의하세요.');
}
function draw(){
 const own=rows.filter(r=>r.start||r.end||r.closed);
 const pending=rows.filter(r=>!r.start&&!r.end&&!r.closed);
 const canScan=drill?!drill.start:!!pool||pending.length>0;
 const selection=verified?.row;
 const moving=own.filter(r=>r.start&&!r.end&&!r.closed);
 const history=own.filter(r=>r.end||r.closed);
 const ready=selection?[selection,...pending.filter(r=>r!==selection&&r.truck!==selection.truck)]:pending;
 const visible=[...moving,...ready,...history];
 app.innerHTML=`<div class="row"><h1>상차·운송 보고</h1><button id="reload">새로고침</button></div>
 <p>${esc(person)} 님</p>
 ${training?`<article class="training"><b>연습 전용 · 실제 운송 기록은 그대로 유지됩니다.</b>
 ${drill?'<p>새로고침하면 연습 기록이 사라집니다.</p><button id="leave">연습 종료</button>':''}</article>`:''}
 <section class="arrivals" aria-label="도착 보고">
 <div class="row"><h2>도착 보고 · ${moving.length}대</h2>${moving.length&&canScan?'<button id="to-scan" type="button">추가 상차 ↓</button>':''}</div>
 ${moving.length?moving.map(card).join(''):'<p>도착을 보고할 차량이 없습니다. 담당자가 출발을 체크했다면 실기사 등록 후 새로고침하세요.</p>'}
 </section>
 ${pool&&!drill?`<div class="port"><strong>공동 배차 · 출발 전</strong><p>벤츠 ${Number(pool.benz)}대　볼보 ${Number(pool.volvo)}대</p>
 <small>실제로 적재한 차량만 보고하세요. 촬영 후 출발 보고를 확정하면 본인 운송으로 기록됩니다.</small></div>`:''}
 ${canScan?`<button class="wide primary" id="scan">${selection?'다시 촬영':'차대번호 바코드 촬영'}</button><input hidden id="photo" type="file" accept="image/*" capture="environment"><p><small>벤츠는 아래쪽 긴 바코드, 볼보는 전체 17자리를 촬영하세요. 사진은 기기에서만 판독합니다. 촬영이 어려우면 담당자에게 출발 체크를 요청하세요.</small></p>`:''}
 ${ready.map((r,i)=>card(r,i+moving.length)).join('')}
 ${history.length?'<h2>도착·종료 내역</h2>'+history.map((r,i)=>card(r,i+moving.length+ready.length)).join(''):''}
 ${training&&!drill&&!rows.length?'<details><summary>목록에 없는 샘플 사진으로 연습</summary><form id="practice"><p>연습에만 사용할 바코드 번호를 입력하세요.</p><label>벤츠 14자리 또는 전체 17자리<input name="sample" maxlength="17" autocapitalize="characters" autocomplete="off" required></label><button class="primary">연습 시작</button></form></details>':''}
 ${drill?'':'<small>본인의 완료 보고는 7일 동안 표시합니다. 시간은 한국 기준입니다.</small>'}`;
 q('#reload').onclick=()=>run(refresh);
 if(q('#to-scan'))q('#to-scan').onclick=()=>q('#scan').scrollIntoView({block:'center'});
 if(drill)q('#leave').onclick=()=>run(refresh);
 if(q('#cancel-preview'))q('#cancel-preview').onclick=()=>{verified=null;draw();};
 if(q('#practice'))q('#practice').onsubmit=e=>{
  e.preventDefault();if(busy)return;
  const sample=e.currentTarget.elements.sample.value.trim().toUpperCase();
  if(!/^(?:[A-HJ-NPR-Z0-9]{14}|[A-HJ-NPR-Z0-9]{17})$/.test(sample)){status.textContent='벤츠 14자리 또는 차대번호 17자리를 확인하세요.';return;}
  status.textContent='';verified=null;
  drill={brand:'Mercedes-Benz',vin:sample.length===14?'TST'+sample:sample,model:'모의 차량',origin:'연습 출발지',destination:'연습 도착지'};
  rows=[drill];draw();
 };
 if(canScan){
  q('#scan').onclick=()=>{if(!busy){takingPhoto=true;q('#photo').click();}};
  q('#photo').oncancel=()=>{takingPhoto=false;};
  q('#photo').onchange=e=>{takingPhoto=false;const file=e.target.files[0];if(file)run(()=>scan(file));};
 }
 app.querySelectorAll('[data-report]').forEach(button=>button.onclick=()=>askReport(button,visible[Number(button.dataset.report)]));
}
function resume(){
 if(token&&!busy&&!takingPhoto&&!drill&&!verified&&!document.hidden&&!q('[data-confirm]')&&q('.arrivals'))run(refresh);
}
document.addEventListener('visibilitychange',resume);
window.addEventListener('pageshow',e=>{if(e.persisted)resume();});
exit.onclick=()=>run(async()=>{try{await request('logout');}finally{clear();}});
if(token)run(refresh);else login();
