import {matches,readPhoto} from './scan.js';
const endpoint='https://wlrtwatqcspdroraeuni.supabase.co/functions/v1/truck-crew';
const q=s=>document.querySelector(s),app=q('#app'),status=q('#status'),exit=q('#exit');
const key='mnm.truck.crew.v1';
let token=sessionStorage.getItem(key)||'',challenge='',rows=[],busy=false,verified=null,person='';
let drill=null;
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const date=value=>new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
function clear(){
 token=challenge=person='';rows=[];verified=drill=null;sessionStorage.removeItem(key);login();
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
  if(data.state==='mismatch')throw Error('차대번호를 하나의 배정과 대조할 수 없습니다. 배차 담당자에게 확인하세요.');
  if(data.state==='refresh')throw Error('배정 또는 운송 상태가 바뀌었습니다. 새로고침하세요.');
  if(!response.ok||!['ok','sent'].includes(data.state))throw Error('처리 결과를 확인하지 못했습니다. 다시 조회하세요.');
  return data;
 }finally{clearTimeout(timeout);}
}
async function run(fn){
 if(busy)return;
 busy=true;status.textContent='처리 중…';document.querySelectorAll('button').forEach(b=>b.disabled=true);
 try{await fn();status.textContent='';}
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
  app.innerHTML=`<form><h1>문자 인증</h1><p>휴대폰 끝자리 ${phone.slice(-4)}로 보낸 번호를 5분 안에 입력하세요.</p><label>인증번호 6자리<input id="pin" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required></label><button class="primary">인증하고 배정 확인</button><button type="button" id="back">처음으로</button></form>`;
  q('#pin').focus();q('#back').onclick=()=>{clear();status.textContent='';};
  q('form').onsubmit=e=>{e.preventDefault();run(async()=>{
   const result=await request('verify',{challenge,code:q('#pin').value});
   challenge='';token=result.token;sessionStorage.setItem(key,token);await refresh();
  });};
 });};
}
async function refresh(){
 exit.hidden=false;verified=drill=null;rows=[];app.innerHTML='<button class="wide" id="reload">내 배정 다시 조회</button>';q('#reload').onclick=()=>run(refresh);
 const data=await request('list');rows=data.rows;person=data.name;draw();
}
function draw(){
 const pending=rows.filter(r=>!r.start&&!r.end&&!r.closed).length;
 const canPractice=!rows.length&&person.endsWith('(상용 테스트)');
 app.innerHTML=`<div class="row"><h1>${esc(person)} 님의 배정</h1><button id="reload">새로고침</button></div>
 ${drill?'<article><b>연습 중 · 실제 운송에 반영되지 않습니다</b><p>새로고침하면 연습 기록이 사라집니다.</p><button id="leave">연습 종료 · 실제 배정 조회</button></article>':''}
 <p>출발 전 ${pending}대 · 운송 중 ${rows.filter(r=>r.start&&!r.end&&!r.closed).length}대</p>
 ${pending?'<button class="wide primary" id="scan">차대번호 바코드 촬영</button><input hidden id="photo" type="file" accept="image/*" capture="environment"><p><small>라벨 아래쪽의 긴 바코드를 가로로 촬영하세요. 사진은 이 기기에서만 판독합니다.</small></p>':''}
 ${rows.map((r,i)=>{
 const checked=verified?.row===r,done=r.end||r.closed;
 return `<article class="${done?'done':r.start?'moving':checked?'match':''}"><div class="row"><h2>${esc(r.brand)} ${esc(r.model)}</h2><span>${done?'완료':r.start?'운송 중':checked?'번호 일치':'출발 전'}</span></div>
 <p class="vin">${esc(r.vin)}</p><b>${esc(r.origin||'출발지 미정')} → ${esc(r.destination||'도착지 미정')}</b>
 ${r.start?'<p>출발 '+date(r.start)+'</p>':''}${r.end?'<p>도착 '+date(r.end)+'</p>':''}
 ${checked?`<p>촬영 번호 ${esc(verified.value)}</p><small>전체 차대번호와 도착지를 확인하세요.</small>`:''}
 ${!done&&(checked||r.start)?`<button class="primary" data-report="${i}">${r.start?'도착 보고':'출발 보고'}</button>`:''}</article>`;
 }).join('')||'<article>배정된 상용트럭이 없습니다.</article>'}
 ${canPractice?'<form id="practice"><h2>차대번호 촬영 연습</h2><p>라벨 아래쪽 바코드의 번호를 먼저 입력하세요. 촬영 사진과 연습 보고는 서버에 보내지 않습니다.</p><label>연습 번호 · 벤츠 14자리 또는 전체 17자리<input name="sample" maxlength="17" autocapitalize="characters" autocomplete="off" required></label><button class="primary">연습 시작</button></form>':''}
 ${drill?'':'<small>완료 보고는 7일 동안 표시합니다. 시간은 한국 기준입니다.</small>'}`;
 q('#reload').onclick=()=>run(refresh);
 if(drill)q('#leave').onclick=()=>run(refresh);
 if(canPractice)q('#practice').onsubmit=e=>{
  e.preventDefault();
  const sample=e.currentTarget.elements.sample.value.trim().toUpperCase();
  if(!/^(?:[A-HJ-NPR-Z0-9]{14}|[A-HJ-NPR-Z0-9]{17})$/.test(sample)){status.textContent='라벨 번호 14자리 또는 차대번호 17자리를 확인하세요.';return;}
  status.textContent='';
  drill={brand:'Mercedes-Benz',vin:sample.length===14?'TST'+sample:sample,model:'모의 차량',origin:'연습 출발지',destination:'연습 도착지'};
  rows=[drill];draw();
 };
 if(q('#scan')){
  q('#scan').onclick=()=>q('#photo').click();
  q('#photo').onchange=e=>{const file=e.target.files[0];if(file)run(async()=>{
   verified=null;draw();status.textContent='바코드 확인 중…';
   verified=matches(rows,await readPhoto(file));draw();q('.match').scrollIntoView({block:'center'});
  });};
 }
 app.querySelectorAll('[data-report]').forEach(button=>button.onclick=()=>{
  const r=rows[+button.dataset.report],action=r.start?'arrive':'depart';
  if(!r.start&&verified?.row!==r)return;
  if(!confirm((drill?'연습용 · 실제 전송 없음\n':'')+r.vin+'\n'+(r.destination||'도착지 미정')+' · '+button.textContent+'를 하시겠습니까?'))return;
  if(drill){
   if(r!==drill||busy||r.end)return;
   r[action==='depart'?'start':'end']=new Date().toISOString();verified=null;draw();return;
  }
  if(!r.truck||!r.run)return;
  run(async()=>{
   const barcode=verified?.row===r?verified.value:undefined;verified=null;
   app.innerHTML='<button class="wide" id="reload">내 배정 다시 조회</button>';q('#reload').onclick=()=>run(refresh);
   await request(action,{truck:r.truck,run:r.run,barcode});await refresh();
  });
 });
}
exit.onclick=()=>run(async()=>{try{await request('logout');}finally{clear();}});
if(token)run(refresh);else login();
