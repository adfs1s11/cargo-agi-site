import {workspaceProfile,workspaceRpc,staffAccountAction,resetWorkspacePassword} from '../../core/supabase-session.js';
import {mountStaffDirectory} from '../staff-directory.js';

export default async function render(view){
  const admin=workspaceProfile();
  if(admin?.role!=='admin'){view.textContent='직원 관리자 계정으로 로그인하세요.';return;}
  function checkSession(){
    if(!view.isConnected||workspaceProfile()?.role!=='admin'||workspaceProfile().id!==admin.id){
      throw Error('관리자 로그인 상태를 다시 확인하세요.');
    }
  }
  if(location.hash==='#/staff-accounts?setup=driver')return repairDriver(view,checkSession);
  if(location.hash==='#/staff-accounts?setup=personal')return personalSetup(view,checkSession);
  await mountStaffDirectory(view,{
    rpc(name,body){checkSession();return workspaceRpc(name,body);},
    call(path,body){checkSession();return staffAccountAction(path.split('/').at(-1),body);},
    recover(email){checkSession();return resetWorkspacePassword(email);}
  });
}

async function personalSetup(view,checkSession){
  view.innerHTML=`<section class="card"><div class="card-body">
    <h2>내 포털 비밀번호 설정</h2>
    <p role="status" aria-live="polite">본인 계정과 문자 인증 시각을 확인하고 있습니다.</p>
    <form hidden autocomplete="off">
      <p>직원 관리자 · 기사 앱 · 고객사 3곳 · 볼보트럭 담당자 계정에 같은 비밀번호를 설정합니다. 현장검차는 직원 계정으로 이용하세요.</p>
      <p>12자 이상, 최대 72바이트로 입력하세요. 휴대폰 번호는 포함할 수 없습니다.</p>
      <div class="form-grid">
        <label class="field">새 비밀번호<input type="password" autocomplete="new-password" required minlength="12" maxlength="72"></label>
        <label class="field">새 비밀번호 확인<input type="password" autocomplete="new-password" required minlength="12" maxlength="72"></label>
      </div>
      <p><label><input type="checkbox" required> 본인 계정 6개의 비밀번호를 변경하며, 각 화면에서 다시 로그인해야 할 수 있음을 확인했습니다.</label></p>
      <button class="btn btn-primary" type="submit">6개 계정에 한 번만 적용</button>
    </form>
    <p><a class="btn btn-ghost" href="#/staff-accounts">직원 계정 관리로 돌아가기</a></p>
  </div></section>`;
  const status=view.querySelector('[role=status]'),form=view.querySelector('form'),button=form.querySelector('button');
  const [one,two]=form.querySelectorAll('input[type=password]');
  const show=state=>{
    const messages={
      ready:'설정 후에도 각 포털에서 휴대폰 문자 인증이 필요합니다.',
      reauth:'본인 확인 시간이 지났습니다. 저장 중인 업무를 마치고 로그아웃한 뒤 이 주소에서 다시 문자 인증해 주세요.',
      invalid:'비밀번호 조건과 휴대폰 번호 포함 여부를 확인하세요.',
      busy:'처리 중입니다. 90초 후 이 화면을 다시 여세요.',
      closed:'설정 가능 기간 또는 횟수가 지났습니다. 관리자에게 확인하세요.',
      changed:'계정 연결이 바뀌어 설정을 중지했습니다.',
      done:'6개 계정 설정 완료 · 다음 로그인부터 새 비밀번호로 문자 인증해 주세요.',
      customers:'고객사 4곳에 적용됐습니다. 기사 계정 변경을 확인하지 못했습니다. 90초 뒤 같은 새 비밀번호로 다시 설정하세요.',
      driver:'고객사와 기사에 적용됐습니다. 직원 계정 변경은 확인되지 않았습니다. 90초 뒤 같은 새 비밀번호로 다시 설정하세요.',
      finalizing:'6개에 적용됐으나 완료 기록을 확인하지 못했습니다. 새 비밀번호로 로그인 후 관리자에게 확인하세요.',
      uncertain:'변경 결과가 확인되지 않았습니다. 90초 후 이 주소를 다시 열어 확인하세요.'
    };
    status.textContent=messages[state]||'본인 계정과 인증 상태를 확인할 수 없습니다. 다시 로그인해 주세요.';
    form.hidden=!['ready','invalid'].includes(state);
    if(!form.hidden)one.focus();
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    if(button.disabled||form.hidden||!form.reportValidity())return;
    if(one.value!==two.value){status.textContent='비밀번호가 서로 다릅니다.';two.focus();return;}
    if(Array.from(one.value).length<12||!one.value.trim()||new TextEncoder().encode(one.value).length>72||/010[0-9]{8}/.test(one.value)){show('invalid');return;}
    checkSession();
    button.disabled=true;status.textContent='적용 중입니다. 창을 닫지 마세요.';
    const pending=staffAccountAction('own-portals',{action:'apply',password:one.value,confirm:true});
    form.reset();form.hidden=true;
    try{show((await pending).state);}catch{show('uncertain');}finally{button.disabled=false;}
  };
  try{checkSession();show((await staffAccountAction('own-portals',{action:'check'})).state);}catch{show('denied');}
}

async function repairDriver(view,checkSession){
 view.innerHTML=`<section class="card"><div class="card-body">
 <h2>내 기사 계정 전용 비밀번호</h2>
 <p>기사 앱 아이디는 등록된 본인 휴대폰 번호입니다. 배차·운행 이력과 직원·고객사 비밀번호는 유지됩니다.</p>
 <p role="status" aria-live="polite">직원 문자 인증과 본인 기사 계정을 확인하고 있습니다.</p>
 <form hidden autocomplete="off">
 <p>직원 비밀번호와 다르게 12자 이상, 최대 72바이트로 입력하세요. 휴대폰 번호와 앞뒤 공백은 제외하세요.</p>
 <div class="form-grid">
 <label class="field">새 기사 비밀번호<input type="password" autocomplete="new-password" required minlength="12" maxlength="72" autocapitalize="none" spellcheck="false"></label>
 <label class="field">새 기사 비밀번호 확인<input type="password" autocomplete="new-password" required minlength="12" maxlength="72" autocapitalize="none" spellcheck="false"></label>
 </div>
 <p><label><input type="checkbox" required> 본인 기사 계정만 변경하고 기존 기사 앱 인증을 종료합니다.</label></p>
 <button type="submit" class="btn btn-primary">기사 비밀번호 저장 및 로그인 검사</button>
 </form>
 <div data-continued hidden>
 <p>다음 단계에서 PC에 등록 휴대폰 번호와 새 기사 비밀번호를 입력하세요. 본인 휴대폰으로 QR을 스캔해 문자 인증을 완료하세요.</p>
 <a class="btn btn-primary" href="driver-app/?connect=phone" target="_blank" rel="noopener">PC에서 휴대폰 연결</a>
 <a class="btn btn-ghost" href="driver-app/" target="_blank" rel="noopener">기사 앱 직접 로그인</a>
 </div></div></section>`;
 const form=view.querySelector('form'),status=view.querySelector('[role=status]'),button=form.querySelector('button');
 const [pw,repeat]=form.querySelectorAll('input[type=password]');
 const show=state=>{
  form.hidden=!['ready','wait','invalid','driver-unavailable'].includes(state);
  view.querySelector('[data-continued]').hidden=!['complete','driver-review'].includes(state);
  status.textContent=({
   ready:'저장하면 실제 기사 계정으로 비밀번호를 검사합니다. 이 단계에서는 인증 문자가 발송되지 않습니다.',
   complete:'기사 전용 비밀번호 설정과 인증 서버 확인이 완료됐습니다. 휴대폰 문자 인증이 남았습니다.',
   reauth:'최근 20분 이내에 문자 인증한 직원 계정이 필요합니다. 업무를 저장한 후 다시 로그인해 주세요.',
   closed:'설정 가능 시간 또는 횟수가 지났습니다.',
   wait:'마지막 요청에서 90초가 지난 후 다시 시도하세요.',
   invalid:'비밀번호 길이와 앞뒤 공백, 휴대폰 번호 포함 여부를 확인하세요.',
   'driver-unavailable':'기사 비밀번호 변경을 확인하지 못했습니다. 기존과 다른 새 비밀번호를 사용해 주세요.',
   'driver-review':'비밀번호 저장 후 로그인 검사가 끝나지 않았습니다. 기사 앱에서 새 비밀번호로 로그인해 확인하세요.'
  })[state]||'설정 결과를 확인하지 못했습니다. 페이지를 다시 열어 상태를 확인하세요.';
 };
 form.onsubmit=async event=>{
  event.preventDefault();if(form.hidden||button.disabled||!form.reportValidity())return;
  if(pw.value!==repeat.value){status.textContent='두 비밀번호가 일치하지 않습니다.';repeat.focus();return;}
  if(pw.value!==pw.value.trim()||Array.from(pw.value).length<12||new TextEncoder().encode(pw.value).length>72||/010[0-9]{8}/.test(pw.value)){show('invalid');return;}
  checkSession();button.disabled=true;
  const result=staffAccountAction('own-portals',{action:'separate-set',password:pw.value,confirm:true});
  form.reset();form.hidden=true;status.textContent='기사 비밀번호 저장 및 로그인 검사 중입니다. 창을 닫지 마세요.';
  try{show((await result).state)}catch{show('unavailable')}finally{button.disabled=false}
 };
 try{checkSession();show((await staffAccountAction('own-portals',{action:'separate-check'})).state)}catch{show('unavailable')}
}
