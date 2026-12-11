import {workspaceProfile,workspaceRpc} from '../../core/supabase-session.js';

export default async function render(view){
  if(workspaceProfile()?.role!=='admin'){
    view.textContent='직원 관리자 계정으로 로그인하세요.';
    return;
  }
  view.innerHTML=`<section class="card card-pad">
    <div class="row-between"><h2>협력사 계정 관리</h2><a class="btn" href="#/partner-orders">협력사 오더 관리</a></div>
    <p>미리 발급한 협력사 담당자 이메일을 해당 업체에 연결하세요. 연결하면 담당자는 그 업체에 전달된 오더를 조회하고 회신할 수 있습니다.</p>
    <form class="row">
      <label>협력사 <select class="select" name="company" required disabled></select></label>
      <label>담당자 계정 <input class="input" type="email" name="email" required></label>
      <label>작업 <select class="select" name="action"><option value="link">계정 연결</option><option value="remove">연결 해제</option></select></label>
      <button class="btn btn-primary" type="submit" disabled>적용</button>
    </form><p role="status" aria-live="polite"></p><button class="btn" type="button" data-retry hidden>업체 다시 조회</button>
  </section>`;
  const form=view.querySelector('form'),{company,email,action}=form.elements;
  const submit=form.querySelector('button'),message=view.querySelector('[role=status]'),retry=view.querySelector('[data-retry]');
  async function load(){
    retry.hidden=true;company.disabled=submit.disabled=true;message.textContent='협력사 목록을 불러오는 중입니다.';
    try{
      const names=await workspaceRpc('mm_partner_companies',{});
      if(!form.isConnected)return;
      if(!names?.length)throw Error('등록된 운송 협력사가 없습니다.');
      company.replaceChildren(new Option('업체 선택',''),...names.map(name=>new Option(name,name)));
      company.disabled=submit.disabled=false;message.textContent='';
    }catch(e){message.textContent=e.message;retry.hidden=false;}
  }
  retry.onclick=load;
  form.onsubmit=async event=>{
    event.preventDefault();if(submit.disabled)return;
    const remove=action.value==='remove',partner=company.value,address=email.value.trim();
    if(!confirm(partner+' · '+address+' 계정을 '+(remove?'연결 해제':'연결')+'할까요?'))return;
    submit.disabled=company.disabled=email.disabled=action.disabled=true;
    try{await workspaceRpc('mm_partner_account',{p_partner:partner,p_email:address,p_remove:remove});
      message.textContent=partner+' · '+address+' 계정 '+(remove?'연결 해제':'연결')+' 완료';form.reset();
    }catch(e){message.textContent=e.message;}
    finally{submit.disabled=company.disabled=email.disabled=action.disabled=false;}
  };
  await load();
}
