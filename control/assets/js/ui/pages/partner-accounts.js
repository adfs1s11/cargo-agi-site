import {workspaceProfile,workspaceRpc,issuePartnerAccount} from '../../core/supabase-session.js';

export default async function render(view){
  if(workspaceProfile()?.role!=='admin'){
    view.textContent='직원 관리자 계정으로 로그인하세요.';
    return;
  }
  view.innerHTML=`<section class="card card-pad">
    <div class="row-between"><h2>협력사 계정 관리</h2><a class="btn" href="#/partner-orders">협력사 오더 관리</a></div>
    <h3>새 아이디·비밀번호 발급</h3>
    <p>업체를 선택하고 담당자에게 전달할 아이디와 비밀번호를 정하세요. 발급 후 담당자는 <a href="./partner/" target="_blank" rel="noopener">협력사 로그인 화면</a>에서 해당 업체의 오더를 조회하고 회신할 수 있습니다.</p>
    <form class="row" data-issue>
      <label>소속 협력사 <select class="select" name="company" required disabled></select></label>
      <label>새 아이디 <input class="input" name="id" autocomplete="off" required minlength="3" maxlength="32" placeholder="예: h1manager"></label>
      <label>초기 비밀번호 <input class="input" name="password" type="password" autocomplete="new-password" minlength="10" required placeholder="10자 이상"></label>
      <button class="btn btn-primary" type="submit" disabled>계정 발급</button>
    </form><p role="status" data-issue-status></p>
    <details><summary>기존 계정 연결 · 해제</summary><form class="row" data-link>
      <label>협력사 <select class="select" name="company" required disabled></select></label>
      <label>담당자 아이디 또는 이메일 <input class="input" name="email" required></label>
      <label>작업 <select class="select" name="action"><option value="link">계정 연결</option><option value="remove">연결 해제</option></select></label>
      <button class="btn btn-primary" type="submit" disabled>적용</button>
    </form><p role="status" data-link-status></p></details>
    <p role="status" data-load-status></p><button class="btn" type="button" data-retry hidden>업체 다시 조회</button>
  </section>`;
  const issue=view.querySelector('[data-issue]'),issueButton=issue.querySelector('button'),issued=view.querySelector('[data-issue-status]');
  const form=view.querySelector('[data-link]'),{company,email,action}=form.elements;
  const submit=form.querySelector('button'),message=view.querySelector('[data-link-status]'),retry=view.querySelector('[data-retry]'),loading=view.querySelector('[data-load-status]');
  async function load(){
    retry.hidden=true;issue.elements.company.disabled=issueButton.disabled=company.disabled=submit.disabled=true;loading.textContent='협력사 목록을 불러오는 중입니다.';
    try{
      const names=await workspaceRpc('mm_partner_companies',{});
      if(!form.isConnected)return;
      if(!names?.length)throw Error('등록된 운송 협력사가 없습니다.');
      for(const select of [company,issue.elements.company])select.replaceChildren(new Option('업체 선택',''),...names.map(name=>new Option(name,name)));
      issue.elements.company.disabled=issueButton.disabled=company.disabled=submit.disabled=false;loading.textContent='';
    }catch(e){loading.textContent=e.message;retry.hidden=false;}
  }
  retry.onclick=load;
  issue.onsubmit=async event=>{
    event.preventDefault();if(issueButton.disabled)return;
    const fields=issue.elements,id=fields.namedItem('id').value.trim().toLowerCase(),partner=fields.company.value;
    if(!/^[a-z0-9][a-z0-9_-]{2,31}$/.test(id)){issued.textContent='아이디는 영문·숫자로 시작하는 3~32자로 입력하세요. 밑줄과 하이픈도 쓸 수 있습니다.';return;}
    issueButton.disabled=true;issued.textContent='계정을 발급하는 중입니다.';
    try{
      const result=await issuePartnerAccount({id,partner,password:fields.password.value});
      if(!result?.ok)throw Error('발급 결과를 확인하세요.');
      issue.reset();issued.textContent=partner+' · '+id+' 발급 완료. 담당자에게 협력사 로그인 주소와 로그인 정보를 전달하세요.';
    }catch(e){issued.textContent=e.message;}finally{fields.password.value='';issueButton.disabled=false;}
  };
  form.onsubmit=async event=>{
    event.preventDefault();if(submit.disabled)return;
    const remove=action.value==='remove',partner=company.value,login=email.value.trim().toLowerCase(),address=login.includes('@')?login:login+'@mm-partner.invalid';
    if(!confirm(partner+' · '+address+' 계정을 '+(remove?'연결 해제':'연결')+'할까요?'))return;
    submit.disabled=company.disabled=email.disabled=action.disabled=true;
    try{await workspaceRpc('mm_partner_account',{p_partner:partner,p_email:address,p_remove:remove});
      message.textContent=partner+' · '+address+' 계정 '+(remove?'연결 해제':'연결')+' 완료';form.reset();
    }catch(e){message.textContent=e.message;}
    finally{submit.disabled=company.disabled=email.disabled=action.disabled=false;}
  };
  await load();
}
