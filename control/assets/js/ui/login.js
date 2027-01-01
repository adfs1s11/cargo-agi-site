import { sharedOnlineMode } from '../core/shared-auth.js';
import { login, sharedMode, needsLocalSetup, createLocalAccount } from '../core/auth.js';
import {staffPhoneLogin,supabaseMode,workspaceProfile,supabaseLogin,supabaseLogout} from '../core/supabase-session.js';
import {firstPage} from '../core/workspace-access.js';

export default function renderLogin(view) {
  document.body.classList.add('auth-mode');
  document.body.classList.remove('auth-pending', 'role-mode', 'board-focus');
  document.title = '로그인 · M&M 통합 운송 관제';
  view.innerHTML = `<div class="login-layout">
    <section class="login-intro"><img src="assets/logo.png" alt="M&M통운"><h1>직원 업무 포털</h1><p>수입차 · 상용트럭 · KGM · 포워딩</p></section>
    <section class="login-panel"><form id="login-form" class="login-card"><span class="login-eyebrow">M&M 통합 운송 관제</span><h2>${sharedMode()?'회사 공용 로그인':'관리자 로그인'}</h2><p>${sharedMode()?'회사에서 안내한 공용 계정으로 접속하세요.':'관리자 계정으로 로그인해 주세요.'}</p>
      <label for="login-id">아이디</label><input id="login-id" name="username" autocomplete="username" required maxlength="40" placeholder="아이디를 입력하세요">
      <label for="login-password">비밀번호</label><input id="login-password" name="password" type="password" autocomplete="current-password" required maxlength="128" placeholder="비밀번호를 입력하세요">
      <p id="login-error" class="login-error" role="alert" aria-live="polite"></p><button type="submit" id="login-submit">로그인</button>
      <div class="login-note">${sharedMode()?(sharedOnlineMode()?'직원 공용 로그인 · 온라인 공용 원장<br>로그인 후 회사의 같은 배차·기사 자료를 사용합니다.':'직원 공용 로그인 · 공용 원장 연결 준비 중'):'실제 기사와 배차 자료를 등록해 운영을 시작하세요.<br>계정은 로그인 후 관리자 페이지에서 변경하세요.'}</div>
    <div class="wm-login-links"><a href="driver-app/">기사 앱 접속</a><a href="customer/">고객사 배차 조회</a></div></form></section></div>`;
  document.body.dataset.loginReady = '1';
  const yard=supabaseMode()&&/^#\/m\/agent\?(?:.*&)?task=yard(?:&|$)/.test(location.hash);
  let resumeExpiredSession=false,challenge=null;
  if(yard){
    view.querySelector('h2').textContent='현장검차 전용 로그인';
    view.querySelector('h2 + p').textContent='휴대폰 아이디를 발급받았다면 아래 휴대폰 로그인으로 이동하세요.';
    view.querySelector('label[for="login-id"]').textContent='현장검차 아이디';
    const input=view.querySelector('#login-id');input.placeholder='검차 아이디';input.autocapitalize='none';input.spellcheck=false;
    view.querySelector('.login-note').textContent='기존 검차 아이디는 전환 전 계정만 사용할 수 있습니다. 작업 후 로그아웃해 주세요.';
    view.querySelector('.wm-login-links').innerHTML='<a href="#/dashboard" data-mode>휴대폰 번호로 로그인 · 문자 인증</a>';
    view.querySelector('h2 + p').after(view.querySelector('.wm-login-links'));
    view.querySelector('[data-mode]').onclick=e=>{e.preventDefault();history.replaceState(null,'','#/dashboard');renderLogin(view)};
  }else if(supabaseMode()){
    view.querySelector('.wm-login-links').insertAdjacentHTML('afterbegin','<a href="#/m/agent?task=yard" data-mode>현장검차 로그인</a>');
    view.querySelector('[data-mode]').onclick=e=>{e.preventDefault();history.replaceState(null,'','#/m/agent?task=yard');renderLogin(view)};
    view.querySelector('h2').textContent='직원 개인 로그인';
    view.querySelector('h2 + p').textContent='휴대폰 번호와 비밀번호를 입력하고 문자로 본인 확인을 해 주세요. 로그인하면 업무 화면에서 바로 챗봇을 사용할 수 있습니다.';
    view.querySelector('label[for="login-id"]').textContent='휴대폰 번호';
    const input=view.querySelector('#login-id');input.type='tel';input.maxLength=13;input.placeholder='010-0000-0000';input.autocapitalize='none';input.spellcheck=false;
    view.querySelector('.login-note').innerHTML='<p>로그인은 최대 24시간 유지됩니다. 공용 PC에서는 꼭 로그아웃하세요.</p><details><summary>비밀번호 재발급 · 30일 유지 안내</summary><p>비밀번호를 잊으셨다면 관리자에게 재발급을 요청하세요.</p><p>본인 관리자 계정은 로그인 후 개인 PC 한 곳에서 30일 유지를 선택할 수 있습니다.</p></details>';
    const notice=sessionStorage.getItem('mmtc.login.notice');sessionStorage.removeItem('mmtc.login.notice');
    resumeExpiredSession=notice==='expired';
    if(notice)view.querySelector('#login-error').textContent=notice==='denied'?'직원 접근 권한을 확인해 주세요. 관리자에게 문의하세요.':'로그인 유효기간이 끝났습니다. 다시 로그인하면 선택한 메뉴로 돌아갑니다.';
    view.querySelector('#login-submit').textContent='인증번호 받기';
    view.querySelector('.login-intro p').textContent='업무 메뉴와 챗봇을 한곳에서 이용하세요.';
    view.querySelector('#login-error').insertAdjacentHTML('beforebegin',`<div id="staff-sms" hidden>
      <div id="staff-code-step"><p>문자 발송 후 5분 안에 인증과 첫 비밀번호 설정을 마쳐 주세요.</p>
      <label for="staff-code">문자 인증번호</label><input id="staff-code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}">
      </div><div id="staff-first" hidden><p>문자 인증 완료 · 임시 비밀번호와 다른 개인 비밀번호를 설정해 주세요.</p>
      <label for="staff-new">새 비밀번호 · 12자 이상, 최대 72바이트</label><input id="staff-new" type="password" autocomplete="new-password" maxlength="72">
      <label for="staff-repeat">새 비밀번호 확인</label><input id="staff-repeat" type="password" autocomplete="new-password" maxlength="72"></div>
      </div>`);
    view.querySelector('#login-submit').insertAdjacentHTML('afterend','<button id="staff-back" type="button" hidden>다시 로그인 · 문자 재요청</button>');
    view.querySelector('#staff-back').onclick=()=>{if(!view.querySelector('#login-submit').disabled)renderLogin(view)};

  }
  const reveal=document.createElement('label');reveal.className='login-reveal';
  reveal.innerHTML='<input type="checkbox"> 비밀번호 보기';
  view.querySelector('#login-password').after(reveal);
  const showPasswords=on=>{
    reveal.querySelector('input').checked=on;
    for(const field of view.querySelectorAll('#login-password,#staff-new,#staff-repeat'))field.type=on?'text':'password';
  };
  reveal.querySelector('input').onchange=e=>showPasswords(e.target.checked);
  const setup=needsLocalSetup();
  if(setup){
    view.querySelector('h2').textContent='로컬 체험 계정 설정';
    view.querySelector('h2 + p').textContent='이 브라우저에서 사용할 아이디와 비밀번호(12자 이상)를 정하세요.';
    view.querySelector('#login-password').autocomplete='new-password';
    view.querySelector('#login-submit').textContent='계정 설정 후 로그인';
    view.querySelector('.login-note').textContent='이 계정은 현재 브라우저의 로컬 체험 화면에서 사용합니다.';
  }
  view.querySelector('#login-form').onsubmit = async (event) => {
    event.preventDefault();
    const button = view.querySelector('#login-submit');
    const error = view.querySelector('#login-error');
    if(button.disabled)return;
    showPasswords(false);
    button.disabled = true;button.textContent='계정과 권한 확인 중…'; error.textContent = '';
    try {
      if (setup && needsLocalSetup()) await createLocalAccount(view.querySelector('#login-id').value,view.querySelector('#login-password').value);
      const id=view.querySelector('#login-id').value,password=view.querySelector('#login-password').value;
      let signedIn=false;
      const phone=id.trim().replace(/[ -]/g,'');
      if(yard){
        const account=id.trim().toLowerCase();
        if(/^yard00[123]$/.test(account)||/^010[0-9]{8}$/.test(phone))throw Error('위의 휴대폰 번호로 로그인을 선택한 후 등록 번호와 비밀번호를 입력해 주세요.');
        if(!/^yard0(?:0[4-9]|10)$/.test(account))throw Error('발급받은 현장검차 아이디를 입력하세요.');
        signedIn=await supabaseLogin(account,password);
        if(workspaceProfile()?.role!=='field_inspector'){
          await supabaseLogout();throw Error('현장검차 계정만 사용할 수 있습니다.');
        }
      }else if(supabaseMode()){
        if(!/^010[0-9]{8}$/.test(phone))throw Error('등록된 휴대폰 번호 11자리를 입력하세요.');
        const code=view.querySelector('#staff-code'),fresh=view.querySelector('#staff-new'),repeat=view.querySelector('#staff-repeat');
        if(!challenge){
          button.textContent='인증번호 요청 중…';
          challenge=await staffPhoneLogin({action:'start',phone,password});
          if(!button.isConnected)return;
          view.querySelector('#login-id').readOnly=true;
          const old=view.querySelector('#login-password');old.value='';old.disabled=true;old.hidden=true;
          view.querySelector('label[for="login-password"]').hidden=true;reveal.hidden=true;

          view.querySelector('#staff-sms').hidden=false;code.required=true;
          view.querySelector('#staff-back').hidden=false;
          if(!challenge.first)view.querySelector('#staff-code-step p').textContent='본인 휴대폰으로 보낸 인증번호를 5분 안에 입력하세요.';
          code.focus();return;
        }
        if(challenge.first&&!challenge.checked){
          button.textContent='문자 인증 확인 중…';
          const proof=await staffPhoneLogin({action:'check',phone,challenge:challenge.challenge,ticket:challenge.ticket,code:code.value});
          if(!button.isConnected)return;
          challenge={first:true,checked:true,ticket:proof.ticket,challenge:proof.challenge};
          code.value='';code.required=false;code.disabled=true;
          view.querySelector('#staff-code-step').hidden=true;
          view.querySelector('#staff-first').hidden=false;
          view.querySelector('#staff-first').append(reveal);reveal.hidden=false;
          fresh.required=repeat.required=true;fresh.focus();return;
        }
        if(challenge.first&&(fresh.value!==repeat.value||Array.from(fresh.value).length<12||new TextEncoder().encode(fresh.value).length>72))throw Error('새 비밀번호 두 칸과 길이를 확인하세요.');
        const proof={phone,challenge:challenge.challenge,ticket:challenge.ticket};
        signedIn=await staffPhoneLogin(challenge.first?{...proof,action:'finish',next:fresh.value}:{...proof,action:'verify',code:code.value});
      }else for(let attempt=0;attempt<=3;attempt++){
        try{signedIn=await login(id,password);break;}
        catch(e){
          if(!(e.status>=500&&e.status<600))throw e;
          if(attempt===3)throw Error('자료 서버가 혼잡합니다. 3회 재시도 후에도 연결되지 않았습니다. 잠시 후 다시 로그인하세요.');
          button.textContent='자료 서버가 혼잡합니다 (재시도 '+(attempt+1)+'/3)';
          await new Promise(resolve=>setTimeout(resolve,600*2**attempt));
          if(!button.isConnected||id!==view.querySelector('#login-id').value||password!==view.querySelector('#login-password').value)return;
        }
      }
      if (!signedIn) {
        error.textContent = '아이디 또는 비밀번호가 일치하지 않습니다.';
        view.querySelector('#login-password').value = '';
        return;
      }
      if(supabaseMode()&&!resumeExpiredSession&&(!location.hash||/^#\/?(?:port-import)?(?:\?|$)/.test(location.hash))){
        history.replaceState(null,'','#/'+firstPage(workspaceProfile()?.role));
      }
      location.reload();
    } catch (e) { error.textContent = e.message || '로그인에 실패했습니다. 연결 상태를 확인하세요.'; }
    finally { button.disabled = false;button.textContent=challenge?(challenge.checked?'비밀번호 변경 후 로그인':challenge.first?'문자 인증 확인':'인증하고 로그인'):needsLocalSetup()?'계정 설정 후 로그인':supabaseMode()&&!yard?'인증번호 받기':'로그인'; }
  };
}
