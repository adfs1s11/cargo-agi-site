import {displayLoginIdentity,staffAccountId,TEST_ACCOUNT_DOMAIN} from '../core/test-account-identity.js';
import {initNamedAccountForm} from '../../../supabase-pilot/staff-named-account-ui.js?v=327';
import {initTestAccountForm} from '../../../supabase-pilot/staff-test-account-ui.js?v=327';

const roles={
  admin:'관리자',dispatch:'배차 담당',safety:'차량·안전 담당',settlement:'정산 담당',
  forwarding:'포워딩 담당',finance:'재무팀',executive:'경영진',field_inspector:'현장검차 담당'
};
const regularRoles=['dispatch','safety','settlement','forwarding','finance','executive'];
const testRoles=['dispatch','settlement','executive','finance'];
const inviteRoles=['admin','dispatch','safety','settlement','executive','finance'];
const label=role=>roles[role]||'별도 권한';
function options(select,values,placeholder){
  select.replaceChildren(new Option(placeholder,''),...values.map(role=>new Option(label(role),role)));
}
function cell(tr,value){
  const td=tr.insertCell();
  td.textContent=value;
  return td;
}
function action(text,handler,style=''){
  const button=document.createElement('button');
  button.type='button';
  button.className='btn btn-sm '+style;
  button.textContent=text;
  button.onclick=handler;
  return button;
}
function accountType(email){
  if(email?.endsWith('@'+TEST_ACCOUNT_DOMAIN))return '테스트';
  return email?.endsWith('.invalid')?'직원 ID':'이메일';
}

export async function mountStaffDirectory(root,{rpc,call,recover,initial}){
  root.innerHTML=`<section class="card card-pad staff-admin">
    <div class="row-between"><h2>직원 목록</h2><button type="button" class="btn" data-refresh>새로고침</button></div>
    <div class="row staff-toolbar">
      <button type="button" class="btn btn-primary" data-open="register">직원 아이디 등록</button>
      <button type="button" class="btn" data-open="invite">이메일 초대</button>
      <button type="button" class="btn" data-open="batch">일괄 초대</button>
      <button type="button" class="btn" data-open="test">테스트 계정</button>
      <button type="button" class="btn" data-open="history">초대 내역</button>
    </div>
    <p data-status role="status"></p><p data-error role="alert" class="text-danger"></p>
    <div class="staff-panel" hidden>
      <div class="row-between"><h3 data-title></h3><button type="button" class="btn btn-sm" data-close>닫기</button></div>
      <form class="row" data-panel="register" hidden>
        <label>직원 이름<input class="input" name="name" required maxlength="100"></label>
        <label>직원 아이디<input class="input" name="username" required minlength="4" maxlength="32" autocomplete="off" autocapitalize="none" placeholder="영문으로 시작하는 4~32자"></label>
        <label>업무 권한<select name="role" class="select" required></select></label>
        <label>초기 비밀번호<input class="input" name="password" type="password" required autocomplete="new-password" minlength="12" maxlength="128" placeholder="12자 이상"></label>
        <label>비밀번호 확인<input class="input" name="repeat" type="password" required autocomplete="new-password"></label>
        <button class="btn btn-primary">아이디 발급</button>
      </form>
      <form class="row" data-panel="invite" hidden>
        <label>직원 이름<input class="input" name="name" maxlength="100" required></label>
        <label>직원 이메일<input class="input" name="email" type="email" maxlength="254" required></label>
        <label>업무 권한<select name="role" class="select" required></select></label>
        <button class="btn btn-primary">초대 메일 발송</button>
      </form>
      <div data-panel="batch" hidden></div>
      <div data-panel="test" id="test-accounts" hidden>
        <p>테스트 계정도 운영 자료에 접근할 수 있습니다. 사용이 끝나면 목록에서 중지하세요.</p>
        <form class="row" id="test-account-form">
          <label>테스트 아이디<input class="input" name="username" required minlength="8" maxlength="32" pattern="test_[a-z0-9][a-z0-9_]{2,26}" placeholder="test_dispatch" autocomplete="off" autocapitalize="none"></label>
          <label>업무 권한<select class="select" name="role" required></select></label><button class="btn btn-primary">테스트 계정 발급</button>
        </form>
        <div id="test-account-result" hidden><p>아이디 <code data-username></code></p><p>비밀번호 <code data-password></code></p>
          <p>비밀번호는 이 화면에서 한 번만 확인할 수 있습니다.</p><button class="btn" type="button" id="test-account-hide">발급 정보 숨기기</button></div>
      </div>
      <div data-panel="history" class="scroll-x" hidden>
        <table class="data"><thead><tr><th>직원 이름</th><th>이메일</th><th>업무 권한</th><th>처리 상태</th></tr></thead><tbody data-invites></tbody></table>
      </div>
    </div>
    <div class="row staff-filters">
      <input class="input" type="search" data-search aria-label="직원 검색" placeholder="이름 · 아이디 · 이메일 검색">
      <select class="select" data-role aria-label="권한 필터"></select>
      <select class="select" data-state aria-label="사용 상태 필터"><option value="">전체 상태</option><option value="true">사용 중</option><option value="false">중지</option></select>
      <strong data-count></strong>
    </div>
    <div class="scroll-x"><table class="data"><thead><tr><th>직원 이름</th><th>로그인 아이디</th><th>구분</th><th>업무 권한</th><th>상태</th><th>계정 관리</th></tr></thead><tbody data-members></tbody></table></div>
    <p class="small muted">계정을 중지하면 변경 이력이 보존됩니다. 마지막 관리자는 중지하거나 권한을 낮출 수 없습니다.</p>
  </section>`;
  const find=selector=>root.querySelector(selector);
  const section=find('.staff-admin'),members=find('[data-members]'),panel=find('.staff-panel');
  const search=find('[data-search]'),roleFilter=find('[data-role]'),stateFilter=find('[data-state]');
  const status=find('[data-status]'),error=find('[data-error]');
  const register=find('[data-panel="register"]'),invite=find('[data-panel="invite"]');
  let data=null,busy=false,editor=null;
  options(roleFilter,Object.keys(roles),'전체 권한');
  options(register.elements.role,regularRoles,'권한 선택');
  options(invite.elements.role,inviteRoles,'권한 선택');
  options(find('#test-account-form').elements.role,testRoles,'권한 선택');

  async function work(task){
    if(busy||!section.isConnected)return;
    busy=true;error.textContent='';status.textContent='';
    section.inert=true;
    section.setAttribute('aria-busy','true');
    try{await task();}
    catch(e){
      if(e.code==='42501'||e.status===401||e.status===403){
        closePanel();closeEditor();members.replaceChildren();find('[data-invites]').replaceChildren();
        data=null;find('[data-count]').textContent='';
      }
      error.textContent=['AbortError','TimeoutError'].includes(e.name)?'응답이 지연됩니다. 새로고침 후 처리 상태를 확인하세요.':e.message;
    }finally{
      busy=false;section.inert=false;section.removeAttribute('aria-busy');
    }
  }
  function closeEditor(){editor?.remove();editor=null;}
  function closePanel(){
    panel.hidden=true;
    for(const item of section.querySelectorAll('[data-panel]'))item.hidden=true;
    for(const trigger of section.querySelectorAll('[data-open]'))trigger.setAttribute('aria-expanded','false');
    register.reset();invite.reset();clearBatch();clearTest();
  }
  function openPanel(key){
    const target=find('[data-panel="'+key+'"]');
    const trigger=find('[data-open="'+key+'"]');
    closeEditor();closePanel();
    panel.hidden=false;target.hidden=false;
    trigger.setAttribute('aria-expanded','true');
    find('[data-title]').textContent=trigger.textContent;
    target.querySelector('input,textarea')?.focus();
  }
  function paint(){
    closeEditor();members.replaceChildren();
    if(!data)return;
    const term=search.value.trim().toLowerCase();
    const adminCount=data.members.filter(r=>r.role==='admin'&&r.active).length;
    const visible=data.members.filter(r=>
      (!roleFilter.value||r.role===roleFilter.value)&&
      (!stateFilter.value||String(r.active)===stateFilter.value)&&
      (r.name+' '+displayLoginIdentity(r.email)).toLowerCase().includes(term)
    );
    const active=data.members.filter(r=>r.active).length;
    find('[data-count]').textContent='조회 '+visible.length+'명 / 전체 '+data.members.length+'명 · 사용 중 '+active+' · 중지 '+(data.members.length-active);
    if(!visible.length)cell(members.insertRow(),'조건에 맞는 직원이 없습니다.').colSpan=6;
    for(const row of visible){
      const tr=members.insertRow(),type=accountType(row.email);
      const identity=displayLoginIdentity(row.email);
      cell(tr,row.name+(row.id===data.self?' (나)':'')).className='t-title';
      cell(tr,identity);cell(tr,type);cell(tr,label(row.role));
      const badge=document.createElement('span');
      badge.className='badge '+(row.active?'green':'gray');
      badge.textContent=row.active?'사용 중':'중지';
      cell(tr,'').append(badge);
      const controls=cell(tr,'');
      const lastAdmin=row.role==='admin'&&row.active&&adminCount===1;
      controls.append(action('정보 수정',()=>edit(tr,row,lastAdmin),'btn-primary'));
      if(!lastAdmin&&roles[row.role]){
        controls.append(action(row.active?'중지':'재개',()=>work(()=>update(row,row.name,row.role,!row.active)),row.active?'btn-danger':''));
      }
      if(type==='이메일'&&row.active&&row.email?.includes('@')){
        controls.append(action('비밀번호 재설정 메일',()=>work(async()=>{
          if(confirm(identity+' 주소로 비밀번호 재설정 메일을 보낼까요?'))status.textContent=await recover(row.email);
        })));
      }
      if(type==='테스트'){
        controls.append(action('비밀번호 변경',()=>{
          openPanel('test');
          const fields=find('#test-password-form').elements;
          fields.usernames.value=identity;fields.password.focus();
        }));
      }
    }
  }

  async function update(row,name,role,active){
    if(!name||!role)throw Error('직원 이름과 권한을 입력하세요.');
    if(row.name===name&&row.role===role&&row.active===active){closeEditor();return;}
    if(!confirm(displayLoginIdentity(row.email)+' 계정을 '+name+' · '+label(role)+' · '+(active?'사용 중':'중지')+' 상태로 저장할까요?'))return;
    try{
      await rpc('tms_staff_update',{p_id:row.id,p_name:name,p_role:role,p_active:active,p_revision:row.revision});
    }catch(e){
      if(e.code!=='40001')throw e;
      await load();
      throw Error('다른 관리자가 수정해 최신 목록을 불러왔습니다. 내용을 확인한 뒤 다시 수정하세요.');
    }
    status.textContent='계정 설정과 변경 이력을 저장했습니다.';
    await load();
  }
  function edit(tr,row,lastAdmin){
    closePanel();closeEditor();
    editor=members.insertRow(tr.sectionRowIndex+1);
    const area=editor.insertCell();area.colSpan=6;area.className='staff-edit';
    const form=document.createElement('form');form.className='row';
    form.innerHTML=`<label>직원 이름<input class="input" name="name" maxlength="100" required></label>
      <label>업무 권한<select class="select" name="role" required></select></label>
      <label>사용 상태<select class="select" name="active"><option value="true">사용 중</option><option value="false">중지</option></select></label>
      <button class="btn btn-primary">저장</button>`;
    const fields=form.elements;
    fields.name.value=row.name;
    const allowed=accountType(row.email)==='테스트'?testRoles:['admin',...regularRoles];
    const locked=lastAdmin||!allowed.includes(row.role);
    options(fields.role,locked?[row.role]:allowed,'권한 선택');
    fields.role.value=row.role;fields.role.disabled=locked;
    fields.active.value=String(row.active);fields.active.disabled=lastAdmin||!roles[row.role];
    form.append(action('취소',closeEditor));area.append(form);fields.name.focus();
    form.onsubmit=e=>{e.preventDefault();work(()=>update(row,fields.name.value.trim(),fields.role.value,fields.active.value==='true'));};
  }
  async function load(snapshot){
    const next=snapshot??await rpc('tms_staff_list');
    if(!section.isConnected)return;
    data=next;paint();
    const history=find('[data-invites]');history.replaceChildren();
    for(const r of data.invitations){
      const tr=history.insertRow();
      cell(tr,r.name);cell(tr,r.email);cell(tr,label(r.role));
      cell(tr,({prepared:'처리 확인 필요',sent:'발송 완료',failed:'발송 실패',cancelled:'취소'})[r.status]||r.status);
    }
    if(!data.invitations.length)cell(history.insertRow(),'초대 내역이 없습니다.').colSpan=4;
  }
  const clearBatch=initNamedAccountForm({root:find('[data-panel="batch"]'),call,load,work});
  const clearTest=initTestAccountForm({root:section,call,load,work});
  for(const trigger of section.querySelectorAll('[data-open]')){
    trigger.setAttribute('aria-expanded','false');
    trigger.onclick=()=>find('[data-panel="'+trigger.dataset.open+'"]').hidden?openPanel(trigger.dataset.open):closePanel();
  }
  find('[data-close]').onclick=closePanel;
  find('[data-refresh]').onclick=()=>work(load);
  search.oninput=roleFilter.onchange=stateFilter.onchange=paint;
  register.onsubmit=e=>{
    e.preventDefault();
    const fields=register.elements;
    work(async()=>{
      const name=fields.name.value.trim(),username=staffAccountId(fields.username.value),role=fields.role.value;
      if(!name||!regularRoles.includes(role))throw Error('이름과 업무 권한을 확인하세요.');
      if(fields.password.value.length<12)throw Error('초기 비밀번호를 12자 이상으로 입력하세요.');
      if(fields.password.value!==fields.repeat.value)throw Error('입력한 비밀번호가 일치하지 않습니다.');
      if(!confirm(name+' · '+username+' · '+label(role)+' 계정을 발급할까요?'))return;
      try{
        const result=await call('/functions/v1/staff-issue-account',{name,username,role,password:fields.password.value});
        if(!result.ok)throw Error('계정 발급 상태를 확인하세요.');
        status.textContent=result.message||'계정을 등록했습니다.';
        closePanel();search.value=roleFilter.value=stateFilter.value='';await load();
      }finally{fields.password.value=fields.repeat.value='';}
    });
  };
  invite.onsubmit=e=>{
    e.preventDefault();
    const fields=invite.elements;
    work(async()=>{
      const email=fields.email.value.trim(),name=fields.name.value.trim(),role=fields.role.value;
      if(!name||!inviteRoles.includes(role))throw Error('이름과 업무 권한을 확인하세요.');
      if(!confirm(email+' 주소로 '+label(role)+' 권한의 초대 메일을 발송할까요?'))return;
      await call('/functions/v1/staff-invite',{email,name,role});
      closePanel();status.textContent='직원 초대 메일을 발송했습니다.';await load();
    });
  };
  await work(async()=>{status.textContent='직원 목록 조회 중…';try{await load(initial);}finally{status.textContent='';}});
}
