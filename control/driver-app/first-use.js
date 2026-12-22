export function installFirstUse(root,send,onDone) {
 const host=document.createElement('div');
 host.innerHTML=`<button type="button" class="secondary" id="first-open">처음 사용 · 비밀번호 설정</button>
 <form hidden id="first-use">
 <h2>신규 기사 본인 인증</h2>
 <p>처음 발급받은 계정만 설정할 수 있습니다. 기존 계정은 평소처럼 로그인하세요.</p>
 <label>등록된 휴대폰 번호<input id="first-number" type="tel" autocomplete="tel" inputmode="tel" required></label>
 <label hidden id="first-code-box">인증번호 6자리<input id="first-code" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></label>
 <div hidden id="first-pass-box"><label>새 비밀번호 · 10자 이상<input type="password" autocomplete="new-password" id="first-pass"></label>
 <label>비밀번호 확인<input type="password" autocomplete="new-password" id="first-repeat"></label></div>
 <p role="status" id="first-status"></p>
 <button type="submit" id="first-next">문자 인증번호 받기</button>
 <button type="button" class="secondary" id="first-close">로그인으로 돌아가기</button></form>`;
 const login=root.querySelector('#driver-login');
 login.after(host);
 const get=id=>host.querySelector('#first-'+id);
 let step='start',challenge,proof,phone;
 const msg=t=>get('status').textContent=t;
 function reset(){
  step='start';challenge=proof=phone=null;get('use').reset();get('number').readOnly=false;
  get('code-box').hidden=get('pass-box').hidden=true;
  get('next').textContent='문자 인증번호 받기';msg('');
  login.hidden=false;get('open').hidden=false;get('use').hidden=true;
 }
 get('open').onclick=()=>{
  if(login.querySelector('#username').readOnly)return;
  login.hidden=true;get('open').hidden=true;get('use').hidden=false;
  get('number').value=login.querySelector('#username').value;get('number').focus();
 };
 get('close').onclick=reset;
 get('use').onsubmit=async e=>{
  e.preventDefault();if(get('next').disabled)return;
  get('next').disabled=get('close').disabled=true;msg('확인 중…');
  try{
   if(step==='start'){
    phone=get('number').value.replace(/[ -]/g,'');
    if(!/^010\d{8}$/.test(phone))throw Error('휴대폰 번호 11자리를 확인하세요.');
    get('number').readOnly=true;
    const r=await send({action:'start',phone});challenge=r.challenge;
    if(!challenge)throw Error('인증 요청을 확인하세요.');
    step='verify';get('code-box').hidden=false;get('code').focus();
    get('next').textContent='본인 인증';msg('신규 발급 대상이면 문자가 도착합니다. 5분 안에 입력하세요. 재요청은 1분 후 가능합니다.');
   }else if(step==='verify'){
    const code=get('code').value.trim();if(!/^\d{6}$/.test(code))throw Error('인증번호 6자리를 입력하세요.');
    const r=await send({action:'verify',phone,challenge,code});if(!r.proof)throw Error('인증번호를 확인하세요.');
    proof=r.proof;step='set';get('code').value='';get('code-box').hidden=true;
    get('pass-box').hidden=false;get('pass').focus();get('next').textContent='비밀번호 설정';
    msg('본인 인증 완료 · 5분 안에 비밀번호를 설정하세요.');
   }else{
    const password=get('pass').value;
    if(password!==get('repeat').value)throw Error('두 비밀번호가 다릅니다.');
    if(password.trim().length<10||new TextEncoder().encode(password).length>72||password.includes(phone))throw Error('휴대폰 번호를 제외하고 10자 이상 72바이트 이내로 입력하세요.');
    const r=await send({action:'set',phone,proof,password});
    if(!r.ok)throw Error('설정 결과를 확인하세요.');
    const finished=phone;reset();onDone(finished);
   }
  }catch(err){if(step==='start')get('number').readOnly=false;msg(err.message);}
  finally{get('next').disabled=get('close').disabled=false;}
 };
}
