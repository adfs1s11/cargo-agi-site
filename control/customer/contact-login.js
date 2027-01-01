const box = document.querySelector('#contact-login');
const credentials = box.querySelector('#contact-credentials');
const passwordInput=credentials.elements.password;
const toggle=document.createElement('button');
toggle.type='button';toggle.className='mm-reveal';toggle.setAttribute('aria-label','비밀번호 표시');
function showPassword(on){
 passwordInput.type=on?'text':'password';toggle.setAttribute('aria-pressed',String(on));toggle.textContent=on?'숨기기':'보기';
}
const wrap=document.createElement('span');wrap.className='mm-password';
passwordInput.after(wrap);wrap.append(passwordInput,toggle);showPassword(false);
toggle.onclick=()=>showPassword(passwordInput.type==='password');
const verify = box.querySelector('#contact-verify');
const message = box.querySelector('[role="status"]');
const logout = document.querySelector('#contact-logout');
const endpoint = 'https://wlrtwatqcspdroraeuni.supabase.co/functions/v1/customer-access';
const reasons = {
  denied:'이 링크에 등록된 거래처 계정인지, 휴대폰 번호와 비밀번호가 맞는지 확인해 주세요. 여러 거래처를 담당하면 해당 거래처 전용 링크로 접속하세요.',
  code:'인증번호가 일치하지 않거나 만료되었습니다. 다섯 번 틀리면 다시 발급받아야 합니다.',
  limit:'로그인 요청이 많습니다. 잠시 후 다시 시도하세요.',
  cooldown:'최근 문자를 요청했습니다. 90초 후 다시 요청할 수 있습니다.',
  sms_limit:'1시간 동안 요청할 수 있는 문자 횟수를 모두 사용했습니다. 나중에 다시 시도하세요.',
  unavailable:'인증 서비스 응답을 확인할 수 없습니다. 잠시 후 다시 시도하세요.',
};
async function call(payload) {
  const response = await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(payload),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(18000)});
  const result = await response.json();
  if (!response.ok) throw Error(reasons[result.error] || reasons.unavailable);
  return result;
}
export function setupContactLogin(link, openResults, closeResults) {
  let login='', challenge='', session='', timer, expires=0;
  function reset() {
    clearTimeout(timer);
    session=challenge=login=''; expires=0; credentials.reset();showPassword(false); verify.reset();
    box.hidden=false; credentials.hidden=false; verify.hidden=true; logout.hidden=true;
    closeResults();
  }
  async function submit(form, work) {
    const button=form.querySelector('button[type="submit"]');
    if (button.disabled) return;
    button.disabled=true; message.textContent='확인 중…';
    try { await work(); }
    catch (e) {message.textContent=e.name==='TimeoutError' ? reasons.unavailable : e.message;}
    finally {button.disabled=false;}
  }
  credentials.onsubmit=e=>{
    e.preventDefault();
    submit(credentials,async()=>{
      login=credentials.elements.login.value.replace(/[ -]/g,'');
      if(!/^010[0-9]{8}$/.test(login))throw Error('등록한 휴대폰 번호 11자리를 입력하세요.');
      showPassword(false);
      const password=credentials.elements.password.value;
      credentials.elements.password.value='';
      const data=await call({action:'start',link,login,password});
      challenge=data.challenge; verify.reset(); credentials.hidden=true; verify.hidden=false;
      message.textContent='등록된 휴대폰으로 인증번호를 보냈습니다. 5분 이내에 입력하세요.';
      verify.elements.code.focus();
    });
  };
  verify.onsubmit=e=>{
    e.preventDefault();
    submit(verify,async()=>{
      const data=await call({action:'verify',link,login,challenge,code:verify.elements.code.value});
      verify.reset(); challenge=''; session=data.token; expires=Date.parse(data.until);
      box.hidden=true; logout.hidden=false; message.textContent='';
      timer=setTimeout(expire,Math.max(0,expires-Date.now()));
      await openResults(session);
    });
  };
  function expire(){
    reset(); message.textContent='조회 시간이 끝났습니다. 다시 로그인하세요.';
  }
  verify.querySelector('[data-restart]').onclick=()=>{challenge='';verify.hidden=true;credentials.hidden=false;message.textContent='비밀번호를 입력해 문자를 다시 요청하세요.';};
  logout.onclick=async()=>{
    const previous=session; reset(); message.textContent='로그아웃했습니다.';
    try {await call({action:'logout',token:previous});}
    catch {message.textContent='이 화면을 닫았습니다. 서버의 세션 종료를 확인하지 못했습니다.';}
  };
  window.addEventListener('pageshow',e=>{if(e.persisted&&session)expire();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&session&&Date.now()>=expires)expire();});
  return expire;
}
