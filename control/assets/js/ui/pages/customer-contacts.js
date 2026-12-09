import {workspaceRpc} from '../../core/supabase-session.js';
import {openModal,esc,confirmBox} from '../../core/utils.js';

export async function openCustomerContacts(grant) {
  const request=(p_action,fields={})=>workspaceRpc('mm_customer_contact_admin',{p_action,p_grant:grant.id,...fields});
  const status=await request('list');
  const rows=status.accounts.map(a=>`<tr><td>${esc(a.name)}</td><td>${esc(a.login)}</td><td>•••• ${esc(a.last4)}</td><td>${a.active?`<button class="btn btn-sm btn-danger" data-disable="${esc(a.login)}">계정 중지</button>`:'중지됨'}</td></tr>`).join('');
  openModal({title:'고객 담당자 계정',sub:grant.label,size:'wide',body:`
    <p>${status.protected?'이 조회 범위에는 로그인과 문자 인증이 필요합니다.':'첫 계정을 발급하면 이 거래처의 기존 조회 링크에도 로그인과 문자 인증이 적용됩니다.'}</p>
    <p><a href="customer/" target="_blank" rel="noopener noreferrer">고객 로그인 페이지 열기</a></p>
    ${rows?`<table class="data"><thead><tr><th>담당자</th><th>아이디</th><th>휴대폰 끝자리</th><th>상태</th></tr></thead><tbody>${rows}</tbody></table>`:'<p>아직 발급된 계정이 없습니다.</p>'}
    <form class="form-grid" id="issue-contact"><label>고객사 담당자명<input required name="name" maxlength="60"></label>
    <label>인증 문자 수신 휴대폰<input required name="phone" type="tel" placeholder="010-0000-0000"></label>
    <button type="submit" class="btn btn-primary">아이디·비밀번호 발급</button></form>
    <p role="status"></p>`,foot:'<button class="btn btn-ghost" data-close>닫기</button>',onMount(el,close){
    const message=el.querySelector('[role="status"]'), form=el.querySelector('form');
    form.onsubmit=async e=>{
      e.preventDefault(); const button=form.querySelector('button'); if(button.disabled)return;
      button.disabled=true;
      try{
        const tel=form.elements.phone.value.replace(/[ -]/g,'');
        if(!/^010\d{8}$/.test(tel))throw Error('휴대폰 번호를 확인하세요.');
        if(!await confirmBox(`${grant.label} 조회 권한을 ${form.elements.name.value.trim()} 담당자(끝자리 ${tel.slice(-4)})에게 발급할까요?`,{title:'담당자 계정 발급',ok:'발급'}))return;
        const result=await request('issue',{p_name:form.elements.name.value,p_phone:tel});
        form.reset(); close();
        openModal({title:'담당자 계정을 발급했습니다',sub:grant.label,body:`<p>비밀번호는 이 창에서 한 번만 표시합니다. 확인한 담당자에게 개별 전달하세요.</p>
          <p>고객 로그인 주소 <a href="customer/" target="_blank" rel="noopener noreferrer">${esc(new URL('customer/',location.href).href)}</a></p>
          <label>아이디<input readonly value="${esc(result.login)}"></label><label>비밀번호<input readonly value="${esc(result.password)}" autocomplete="off"></label>`,foot:'<button class="btn btn-primary" data-close>확인 후 닫기</button>'});
      }catch(err){message.textContent=err.message;}finally{button.disabled=false;}
    };
    for(const button of el.querySelectorAll('[data-disable]'))button.onclick=async()=>{
      if(!await confirmBox('이 계정의 로그인과 현재 조회를 종료할까요?',{title:'고객 계정 중지',ok:'중지',danger:true}))return;
      button.disabled=true;
      try{await request('disable',{p_login:button.dataset.disable});button.replaceWith('중지됨');}
      catch(err){message.textContent=err.message;button.disabled=false;}
    };
  }});
}
