import {workspaceRpc} from '../../core/supabase-session.js';
import {openModal,esc,confirmBox} from '../../core/utils.js';

export async function openCustomerContacts(grant,refresh) {
  const request=(p_action,fields={})=>workspaceRpc('mm_customer_contact_admin',{p_action,p_grant:grant.id,...fields});
  const status=await request('list');
  const link=new URL(grant.truck?'truck-customer/':'customer/',location.href);link.hash=new URLSearchParams({scope:grant.id}).toString();
  const rows=status.accounts.map(a=>`<tr><td>${esc(a.name)}</td><td>${esc(a.login)}</td><td>•••• ${esc(a.last4)}</td>
    <td>${a.active?'사용 중':'중지됨'}</td><td>${a.active?`<button class="btn btn-sm btn-ghost" data-disable="${esc(a.login)}">중지</button>`:''}
    <button class="btn btn-sm btn-danger" data-delete="${esc(a.id)}">계정 삭제</button></td></tr>`).join('');
  openModal({onClose:()=>{if(refresh)void refresh();},title:grant.truck?'상용트럭 담당자 계정 설정':'고객 담당자 계정',sub:grant.label,size:'wide',body:`
    <p>${grant.expired?'만료 또는 회수된 링크입니다. 기존 계정만 정리할 수 있습니다.':'이 거래처의 고객 계정과 휴대폰 문자 인증이 있어야 조회할 수 있습니다.'}</p>
    <p><a href="${esc(link.href)}" target="_blank" rel="noopener noreferrer">고객 로그인 페이지 열기</a></p>
    ${rows?`<table class="data"><thead><tr><th>담당자</th><th>아이디</th><th>휴대폰 끝자리</th><th>상태</th><th>관리</th></tr></thead><tbody>${rows}</tbody></table>`:'<p>아직 발급된 계정이 없습니다.</p>'}
    <div ${grant.expired?'hidden':''}><form class="form-grid" id="issue-contact"><label>고객사 담당자명<input required name="name" maxlength="60"></label>
    <label>인증 문자 수신 휴대폰<input required name="phone" type="tel" placeholder="010-0000-0000"></label>
    <label>아이디 (선택)<input name="login" maxlength="20" autocapitalize="none" spellcheck="false" autocomplete="off" placeholder="예: gs01"></label>
    <p class="small">영문으로 시작하는 영문·숫자 3~20자입니다. 비워 두면 mm001 형식으로 발급합니다.</p>
    <button type="submit" class="btn btn-primary">아이디·비밀번호 발급</button></form></div>
    <p role="status"></p>`,foot:'<button class="btn btn-ghost" data-close>닫기</button>',onMount(el,close){
    const message=el.querySelector('[role="status"]'), form=el.querySelector('form');
    form.onsubmit=async e=>{
      if(grant.expired){e.preventDefault();return;}
      e.preventDefault(); const button=form.querySelector('button'); if(button.disabled)return;
      button.disabled=true;
      try{
        const tel=form.elements.phone.value.replace(/[ -]/g,'');
        if(!/^010\d{8}$/.test(tel))throw Error('휴대폰 번호를 확인하세요.');
        if(!await confirmBox(`${grant.label} 조회 권한을 ${form.elements.name.value.trim()} 담당자(끝자리 ${tel.slice(-4)})에게 발급할까요?`,{title:'담당자 계정 발급',ok:'발급'}))return;
        const result=await request('issue',{p_name:form.elements.name.value,p_phone:tel,p_login:form.elements.login.value.trim().toLowerCase()});
        form.reset(); close();
        openModal({title:'담당자 계정을 발급했습니다',sub:grant.label,body:`<p>비밀번호는 이 창에서 한 번만 표시합니다. 확인한 담당자에게 개별 전달하세요.</p>
          <p>고객 로그인 주소 <a href="${esc(link.href)}" target="_blank" rel="noopener noreferrer">${esc(link.href)}</a></p>
          <label>아이디<input readonly value="${esc(result.login)}"></label><label>비밀번호<input readonly value="${esc(result.password)}" autocomplete="off"></label>`,foot:'<button class="btn btn-primary" data-close>확인 후 닫기</button>'});
      }catch(err){message.textContent=err.message;}finally{button.disabled=false;}
    };
    for(const button of el.querySelectorAll('[data-disable]'))button.onclick=async()=>{
      if(!await confirmBox('이 계정의 로그인과 현재 조회를 종료할까요?',{title:'고객 계정 중지',ok:'중지',danger:true}))return;
      button.disabled=true;
      try{await request('disable',{p_login:button.dataset.disable});button.closest('tr').cells[3].textContent='중지됨';button.remove();}
      catch(err){message.textContent=err.message;button.disabled=false;}
    };
    for(const button of el.querySelectorAll('[data-delete]'))button.onclick=async()=>{
      const account=status.accounts.find(a=>a.id===button.dataset.delete);
      if(!account||button.disabled)return;
      button.disabled=true;
      try{
        const detail=`${grant.label} · ${account.name} (${account.login}) 계정을 삭제할까요? 로그인 정보와 휴대폰 등록이 삭제되고 현재 조회 세션도 종료됩니다. 복구하려면 새로 발급해야 합니다.`;
        if(!await confirmBox(detail,{title:'고객 계정 삭제 확인',ok:'계정 삭제',danger:true}))return;
        await workspaceRpc('mm_customer_contact_delete',{p_grant:grant.id,p_account:account.id});
        const row=button.closest('tr'),table=row.closest('table');
        row.remove();
        if(!table.tBodies[0].rows.length)table.replaceWith('등록된 담당자 계정이 없습니다.');
        message.textContent=`${account.login} 계정을 삭제했습니다.`;
      }catch(err){message.textContent=err.message;}finally{button.disabled=false;}
    };
  }});
}
