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
  if(location.hash==='#/staff-accounts?setup=mobile-intake')return pendingMobile(view,checkSession);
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
async function pendingMobile(view,check,read=()=>workspaceRpc('mm_staff_pending_mobile'),send=staffAccountAction){
 view.innerHTML='<section class="card card-pad"><h2>신규 직원 발급 확인</h2><p>휴대폰 번호가 아이디입니다. 최초 로그인 시 문자 인증 후 본인이 비밀번호를 바꿉니다.</p><p role="status">관리자 인증과 중복 계정을 확인하고 있습니다.</p><div class="scroll-x"><table class="data"><thead><tr><th>직원</th><th>본인 휴대폰</th><th>업무 권한</th><th>발급 상태</th></tr></thead><tbody></tbody></table></div><div class="row"><button type="button" hidden class="btn btn-primary" data-approve></button><a class="btn" href="#/staff-accounts">직원 목록</a></div><p class="small muted">KGM 마감 전용은 타 부서 정산과 배차를 열 수 없습니다. 임시 비밀번호는 24시간 유효하고 발급 후 5분 동안 이 화면에서만 확인할 수 있습니다. 각 직원에게 개별 전달하세요. 문자는 자동 발송되지 않습니다.</p></section>';
 const find=s=>view.querySelector(s),table=find('tbody'),msg=find('[role=status]'),go=find('[data-approve]');
 const valid=()=>{check();if(!table.isConnected||!view.contains(table))throw Error('화면이 변경됐습니다.')};
 const label={dispatch:'배차 담당',kgm_closing:'KGM 매출·매입 마감 전용'},state={new:'신규 등록 대기',prepare:'번호 연결 대기',ready:'발급 대기',blocked:'중복 또는 정보 불일치',issued:'이미 발급됨'};
 const todo=x=>['new','prepare','ready'].includes(x.state);
 const readList=async()=>{valid();const xs=await read();valid();if(!Array.isArray(xs)||xs.length>2||xs.some(x=>!Object.hasOwn(label,x.role)||!Object.hasOwn(state,x.state)||todo(x)&&(!/^010[0-9]{8}$/.test(x.phone)||!x.phone.endsWith(x.last)||!(x.role==='kgm_closing'?/^mob_kgc[a-f0-9]{21}$/:/^mob_[a-f0-9]{24}$/).test(x.username))))throw Error('대조가 필요합니다.');return xs};
 function reveal(cell,temp){
  const btn=document.createElement('button'),code=document.createElement('code');
  btn.type='button';btn.className='btn btn-sm';btn.textContent='임시 비밀번호 보기';
  btn.onclick=()=>{valid();const show=!code.textContent;code.textContent=show?temp:'';btn.textContent=show?'가리기':'임시 비밀번호 보기'};
  cell.replaceChildren(btn,' ',code);setTimeout(()=>{temp='';btn.onclick=null;cell.textContent='발급 완료 · 표시 종료'},300000);
 }
 try{
  const jobs=await readList(),cells=new Map();
  for(const x of jobs){
   const tr=table.insertRow();
   for(const v of [x.name,'010-****-'+x.last,label[x.role]])tr.insertCell().textContent=v;
   const cell=tr.insertCell();cells.set(x.seq,cell);cell.textContent=state[x.state];
  }
  const waiting=jobs.filter(todo);
  msg.textContent=!jobs.length?'발급 대기 건이 없거나 기한이 지났습니다.':waiting.length?'이름과 휴대폰 끝자리, 업무 권한을 확인한 뒤 아래 버튼을 누르세요.':'발급할 대상이 없습니다. 기존 계정은 변경하지 않습니다.';
  if(!waiting.length)return;
  go.hidden=false;go.textContent=waiting.length+'명 확인 · 등록 및 임시 비밀번호 발급';
  go.onclick=async()=>{
   if(go.disabled)return;
   go.disabled=true;let done=0;
   for(const x of waiting){
    const cell=cells.get(x.seq);
    try{
     const reload=async()=>{const y=(await readList()).find(r=>r.seq===x.seq);
      if(!y||!todo(y)||y.username!==x.username||y.name!==x.name||y.phone!==x.phone||y.role!==x.role)throw Error('changed');return y};
     let target=await reload();
     msg.textContent=x.name+' · 등록 및 발급 중 ('+(done+1)+'/'+waiting.length+')';
     if(target.state==='new'){
      const result=await send('staff-issue-account',{username:x.username,name:x.name,role:'dispatch',password:'Aa9!'+crypto.randomUUID()});
      if(!result.ok)throw Error('register');
      target=await reload();
     }
     if(target.state==='prepare'&&target.id){
      const result=await send('staff-day',{action:'prepare',target:target.id,phone:x.phone});
      if(!result.ok)throw Error('prepare');
      target=await reload();
     }
     if(target.state!=='ready'||!target.revision||!target.id)throw Error('stale');
     const issued=await send('staff-day',{action:'issue',target:target.id,phone:x.phone,revision:target.revision});
     valid();if(!issued.ok||!issued.temp)throw Error('issue');
     reveal(cell,issued.temp);done++;
    }catch{
     cell.textContent='발급 상태 확인 필요';msg.textContent=done+'명 발급 완료 · 기존 결과를 먼저 전달한 후 새로고침하세요. 이미 발급된 직원은 건너뜁니다.';return;
    }
   }
   msg.textContent=done+'명 발급 완료 · 각 임시 비밀번호를 본인에게만 전달하세요.';
   go.hidden=true;
  };
 }catch{msg.textContent='등록 대상을 확인하지 못했습니다. 지정된 관리자 계정으로 문자 인증 후 다시 열어 주세요.'}
}
