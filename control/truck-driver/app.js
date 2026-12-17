import {matches,readPhoto} from './scan.js';
const endpoint='https://wlrtwatqcspdroraeuni.supabase.co/functions/v1/truck-crew';
const q=s=>document.querySelector(s),app=q('#app'),status=q('#status'),exit=q('#exit');
const key='mnm.truck.crew.v1';
let token=sessionStorage.getItem(key)||'',challenge='',rows=[],busy=false,verified=null,person='';
let drill=null,pool=null,training=false;
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const date=value=>new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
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
  if(data.state==='mismatch')throw Error('입항 목록에 일치하는 차량이 없습니다. 차대번호와 입항 등록을 확인하세요.');
  if(data.state==='refresh')throw Error('차량 정보나 배정이 변경되었습니다. 새로고침 후 다시 촬영하세요.');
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
 exit.hidden=false;verified=drill=pool=null;rows=[];training=false;retryView();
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
  if(codes.length!==1)throw Error(codes.length?'여러 바코드가 보입니다. 차량 한 대의 차대번호만 촬영하세요.':'아래쪽 긴 바코드의 양 끝이 보이게 다시 촬영하세요.');
  status.textContent='입항 목록 대조 중…';
  const result=await request('list',{barcode:codes[0]});
  if(!result.vehicle?.truck||!result.vehicle.run||result.practice!==training)throw Error('입항 대조 정보를 다시 조회하세요.');
  verified=matches([result.vehicle],codes);
  if(training){drill=verified.row;rows=[drill];}
 }
 draw();q('.match').scrollIntoView({block:'center'});
}
function card(r,i){
 const checked=verified?.row===r,done=r.end||r.closed;
 const ship=[r.vessel,r.voyage].filter(Boolean).map(esc).join(' · ');
 return `<article class="${done?'done':r.start?'moving':checked?'match':''}">
 <div class="row"><h2>${esc(r.brand)} ${esc(r.model)}</h2><span>${done?'완료':r.start?'운송 중':checked?'번호 일치':'사전 배정'}</span></div>
 <p class="vin">${esc(r.vin)}</p>${ship?'<p>'+ship+'</p>':''}<b>${esc(r.origin||'출발지 미정')} → ${esc(r.destination||'도착지 미정')}</b>
 ${r.start?'<p>출발 '+date(r.start)+'</p>':''}${r.end?'<p>도착 '+date(r.end)+'</p>':''}
 ${checked?`<p>촬영 번호 ${esc(verified.value)}</p><small>차대번호와 도착지를 확인하세요.</small>
 ${r.transfer&&!training?'<p class="handover">다른 기사에게 사전 배정된 차량입니다. 출발을 확정하면 본인 운송으로 변경됩니다.</p>':''}`:''}
 ${!done&&(checked||r.start)&&(!training||drill)?`<button class="primary" data-report="${i}">${drill?'연습 · ':''}${r.start?'도착 보고':'상차·출발 보고'}</button>`:''}
 ${checked&&!drill?'<button id="cancel-preview">이 차량 선택 취소</button>':''}</article>`;
}
function draw(){
 const own=rows.filter(r=>r.start||r.end||r.closed);
 const pending=rows.filter(r=>!r.start&&!r.end&&!r.closed);
 const canScan=drill?!drill.start:!!pool||pending.length>0;
 const selection=verified?.row;
 const visible=selection?[selection,...rows.filter(r=>r!==selection&&r.truck!==selection.truck)]:rows;
 app.innerHTML=`<div class="row"><h1>상차·운송 보고</h1><button id="reload">새로고침</button></div>
 <p>${esc(person)} 님 · 운송 중 ${own.filter(r=>r.start&&!r.end&&!r.closed).length}대</p>
 ${training?`<article class="training"><b>연습 전용 · 실제 배정과 운송 기록은 그대로 유지됩니다.</b>
 ${drill?'<p>새로고침하면 연습 기록이 사라집니다.</p><button id="leave">연습 종료</button>':''}</article>`:''}
 ${pool&&!drill?`<div class="port"><strong>입항 목록 · 출발 전</strong><p>벤츠 ${Number(pool.benz)}대　볼보 ${Number(pool.volvo)}대</p>
 <small>사전 배정과 관계없이 상차할 차량을 촬영하세요. 촬영만으로 배정이 바뀌지 않습니다.</small></div>`:''}
 ${canScan?`<button class="wide primary" id="scan">${selection?'다시 촬영':'차대번호 바코드 촬영'}</button><input hidden id="photo" type="file" accept="image/*" capture="environment"><p><small>벤츠는 아래쪽 긴 바코드, 볼보는 전체 17자리를 촬영하세요. 사진은 기기에서만 판독합니다.</small></p>`:''}
 ${visible.map(card).join('')||'<p>현재 본인이 운송 중인 차량이 없습니다.</p>'}
 ${training&&!drill&&!rows.length?'<details><summary>목록에 없는 샘플 사진으로 연습</summary><form id="practice"><p>연습에만 사용할 바코드 번호를 입력하세요.</p><label>벤츠 14자리 또는 전체 17자리<input name="sample" maxlength="17" autocapitalize="characters" autocomplete="off" required></label><button class="primary">연습 시작</button></form></details>':''}
 ${drill?'':'<small>본인의 완료 보고는 7일 동안 표시합니다. 시간은 한국 기준입니다.</small>'}`;
 q('#reload').onclick=()=>run(refresh);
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
  q('#scan').onclick=()=>{if(!busy)q('#photo').click();};
  q('#photo').onchange=e=>{const file=e.target.files[0];if(file)run(()=>scan(file));};
 }
 app.querySelectorAll('[data-report]').forEach(button=>button.onclick=()=>{
  const r=visible[+button.dataset.report],action=r.start?'arrive':'depart';
  if(busy||r.end||r.closed||(!r.start&&verified?.row!==r))return;
  const note=training?'연습용 · 실제 전송 없음\n':!r.start&&r.transfer?'기존 사전 배정을 본인으로 변경합니다.\n':'';
  if(!confirm(note+r.vin+'\n'+(r.destination||'도착지 미정')+' · '+button.textContent+'를 하시겠습니까?'))return;
  if(training){
   if(!drill||r!==drill)return;
   r[action==='depart'?'start':'end']=new Date().toISOString();verified=null;draw();return;
  }
  if(!r.truck||!r.run)return;
  run(async()=>{
   const barcode=verified?.row===r?verified.value:undefined;verified=null;
   retryView();
   await request(action,{truck:r.truck,run:r.run,barcode});await refresh();
  });
 });
}
exit.onclick=()=>run(async()=>{try{await request('logout');}finally{clear();}});
if(token)run(refresh);else login();
