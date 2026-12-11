import {workspaceProfile,workspaceRpc,issuePartnerAccount} from '../../core/supabase-session.js';

export default async function render(view){
  if(workspaceProfile()?.role!=='admin'){
    view.textContent='직원 관리자 계정으로 로그인하세요.';
    return;
  }
  view.innerHTML=`<section class="card card-pad">
    <div class="row-between"><h2>협력사 계정 관리</h2><a class="btn" href="#/partner-orders">협력사 오더 관리</a></div>
    <h3>협력사 이메일 계정 발급</h3>
    <p>업체와 담당자 이메일을 선택한 후 일회용 등록 링크를 담당자에게 전달하세요. 첫 접속 때 담당자가 비밀번호를 설정합니다. 담당자는 이 이메일로 <a href="./partner/" target="_blank" rel="noopener">협력사 로그인 화면</a>에서 오더를 조회하고 회신할 수 있습니다.</p>
    <form class="row" data-issue>
      <label>소속 협력사 <select class="select" name="company" required disabled></select></label>
      <label>담당자 이메일 (로그인 아이디) <input class="input" type="email" name="email" autocomplete="off" autocapitalize="none" spellcheck="false" required maxlength="254" placeholder="name@company.co.kr"></label>

      <button class="btn btn-primary" type="submit" disabled>계정 발급</button>
    </form><p role="status" data-issue-status></p>
    <section><h3>발급 계정</h3><div data-accounts></div></section><details><summary>기존 계정 연결 · 중지</summary><form class="row" data-link>
      <label>협력사 <select class="select" name="company" required disabled></select></label>
      <label>등록 이메일 <input class="input" type="email" name="email" autocapitalize="none" spellcheck="false" required></label>
      <label>작업 <select class="select" name="action"><option value="link">계정 연결</option><option value="remove">연결 해제</option></select></label>
      <button class="btn btn-primary" type="submit" disabled>적용</button>
    </form><p role="status" data-link-status></p></details>
    <p role="status" data-load-status></p><button class="btn" type="button" data-retry hidden>업체 다시 조회</button>
  </section>`;
  const issue=view.querySelector('[data-issue]'),issueButton=issue.querySelector('button'),issued=view.querySelector('[data-issue-status]');
  const form=view.querySelector('[data-link]'),{company,email,action}=form.elements;
  const submit=form.querySelector('button'),message=view.querySelector('[data-link-status]'),retry=view.querySelector('[data-retry]'),loading=view.querySelector('[data-load-status]');
  async function listAccounts(){
    const box=view.querySelector('[data-accounts]');
    try{
      const rows=await workspaceRpc('mm_partner_admin_accounts');
      box.replaceChildren();
      if(!rows.length)box.textContent='발급한 계정이 없습니다.';
      for(const account of rows){
        const row=document.createElement('p');
        row.textContent=[account.partner,account.email,!account.active?'중지':account.pending?'비밀번호 설정 대기':'사용 중'].join(' · ')+' ';
        for(const task of (account.active?['중지']:['재개','삭제'])){
          const button=document.createElement('button');button.type='button';button.className=task==='삭제'?'btn btn-danger':'btn';
          button.textContent=task;
          button.onclick=async()=>{
            if(!confirm(account.partner+' · '+account.email+' 계정을 '+task+'할까요?'))return;
            row.querySelectorAll('button').forEach(b=>b.disabled=true);
            try{
              if(task==='삭제')await workspaceRpc('mm_partner_admin_delete',{p_id:account.id,p_company:account.partner,p_email:account.email});
              else await workspaceRpc('mm_partner_account',{p_partner:account.partner,p_email:account.email,p_remove:task==='중지'});
            }catch(e){message.textContent=e.message;}
            await listAccounts();
          };
          row.append(button);
        }
        box.append(row);
      }
    }catch(e){box.textContent='계정 목록 확인 필요 · '+e.message;}
  }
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
  void listAccounts();
  issue.onsubmit=async event=>{
    event.preventDefault();if(issueButton.disabled)return;
    const fields=issue.elements,email=fields.email.value.trim().toLowerCase(),partner=fields.company.value;
    issueButton.disabled=true;issued.textContent='계정을 발급하는 중입니다.';
    try{
      const result=await issuePartnerAccount({email,partner});
      if(!result?.ok)throw Error('발급 결과를 확인하세요.');
      if(!result.setupLink)throw Error('일회용 등록 주소를 확인하지 못했습니다.');
      issue.reset();issued.textContent=partner+' · '+email+' 발급 완료. 아래 일회용 링크를 담당자에게 개별 전달하세요. ';
      const link=document.createElement('input');link.className='input';link.readOnly=true;link.value=result.setupLink;
      link.setAttribute('aria-label','일회용 비밀번호 등록 링크');link.onclick=()=>link.select();issued.append(link);
      await listAccounts();
    }catch(e){issued.textContent=e.message;}finally{issueButton.disabled=false;}
  };
  form.onsubmit=async event=>{
    event.preventDefault();if(submit.disabled)return;
    const remove=action.value==='remove',partner=company.value,address=email.value.trim().toLowerCase();
    if(!confirm(partner+' · '+address+' 계정을 '+(remove?'연결 해제':'연결')+'할까요?'))return;
    submit.disabled=company.disabled=email.disabled=action.disabled=true;
    try{await workspaceRpc('mm_partner_account',{p_partner:partner,p_email:address,p_remove:remove});
      message.textContent=partner+' · '+address+' 계정 '+(remove?'연결 해제':'연결')+' 완료';form.reset();await listAccounts();
    }catch(e){message.textContent=e.message;}
    finally{submit.disabled=company.disabled=email.disabled=action.disabled=false;}
  };
  await load();
}
