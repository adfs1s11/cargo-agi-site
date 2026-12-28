import {openStaffMenuRights} from './staff-menu-rights.js';
import {directoryOrder} from '../core/directory-sort.js';
import {matchMany} from '../core/multi-search.js';
import {displayLoginIdentity,staffAccountId,TEST_ACCOUNT_DOMAIN} from '../core/test-account-identity.js';
import {initNamedAccountForm} from '../../../supabase-pilot/staff-named-account-ui.js?v=327';
import {initTestAccountForm} from '../../../supabase-pilot/staff-test-account-ui.js?v=327';

const roles={
  admin:'관리자',dispatch:'배차 담당',safety:'차량·안전 담당',settlement:'정산 담당',
  forwarding:'포워딩 담당',finance:'재무팀',executive:'경영진',field_inspector:'현장검차 담당',kgm_closing:'KGM 매출·매입 마감 전용'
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
      <button type="button" class="btn btn-primary" data-open="phones">휴대폰 등록 · 임시 비밀번호 일괄 발급</button>
      <button type="button" class="btn btn-primary" data-open="executives">경영진 일괄 발급</button>
      <button type="button" class="btn" data-open="register">신규 직원 등록</button>
      <button type="button" class="btn" data-open="test">테스트 계정</button>
      <button type="button" class="btn" data-open="history">초대 내역</button>
    </div>
    <p class="small muted">비밀번호 분실 시 해당 직원 행에서 ‘비밀번호 초기화 · 문자’를 누르세요. 현장검차 담당자는 <a href="./#/m/agent?task=yard" target="_blank" rel="noopener noreferrer">현장검차 전용 로그인</a>에서 아이디와 비밀번호만 사용합니다.</p>
    <p data-status role="status"></p><p data-error role="alert" class="text-danger"></p>
    <div class="staff-panel" hidden>
      <div class="row-between"><h3 data-title></h3><button type="button" class="btn btn-sm" data-close>닫기</button></div>
      <div data-panel="executives" hidden>
        <p>휴대폰 번호로 로그인하면 운송·손익·장비·사업계획을 조회할 수 있습니다. 본인 번호가 맞는지 확인하세요.</p>
        <p class="small muted">임시 비밀번호는 개별 문자로만 전달되며 24시간 유효합니다. 최초 로그인 시 문자 인증 후 본인이 비밀번호를 설정합니다.</p>
        <div class="scroll-x"><table class="data"><thead><tr><th>대상자</th><th>휴대폰</th><th>권한</th><th>상태</th></tr></thead><tbody data-exec-queue></tbody></table></div>
        <p role="status" data-progress-intake></p>
        <div class="row"><button class="btn btn-primary" type="button" data-approve-intake disabled>승인 및 발송</button>
        <button class="btn" type="button" data-refresh-intake>상태 다시 확인</button></div>
      </div>
      <div data-panel="phones" hidden>
        <p>① 휴대폰 아이디 확인 → ② 직원 선택 → ③ 발급 후 개별 전달 → ④ 직원 본인이 문자 인증 후 비밀번호 설정</p>
        <p>기존 휴대폰 로그인은 비밀번호를 재발급하면 중지됩니다. 새 번호는 저장 후 임시 비밀번호를 발급하세요.</p>
        <div class="row">
          <button type="button" class="btn btn-primary" data-group="all">전체 직원 선택</button>
          <button type="button" class="btn" data-group="team">통합관제팀 선택</button>
          <button type="button" class="btn" data-group="yard">현장검차 미발급 선택</button>
          <button type="button" class="btn" data-group="new">미발급 직원 선택</button>
          <button type="button" class="btn" data-group="clear">선택 해제</button>
          <strong data-selection role="status"></strong>
        </div>
        <p class="small">아래 목록 전체가 기준입니다. 휴대폰 미등록·중지 계정과 다른 관리자는 일괄 발급에서 제외됩니다.</p>
        <div class="scroll-x"><table class="data"><thead><tr><th>발급</th><th>직원</th><th>조직</th><th>휴대폰 아이디</th><th>진행 상태</th></tr></thead><tbody data-phone-list></tbody></table></div>
        <div class="row"><button class="btn" type="button" data-save-phone>입력한 번호 저장</button>
        <button class="btn btn-primary" type="button" data-issue-phone>선택 직원 임시 비밀번호 발급</button></div>
        <div data-credentials hidden><p>직원 본인에게만 개별 전달하세요. 임시 비밀번호는 24시간 유효하며 이 화면을 닫거나 5분이 지나면 다시 볼 수 없습니다.</p>
        <div data-results></div><button class="btn" type="button" data-hide>발급 결과 숨기기</button></div>
      </div>
      <form class="row" data-panel="register" hidden>
        <label>직원 이름<input class="input" name="name" required maxlength="100"></label>
        <label>본인 휴대폰 아이디<input class="input" name="phone" type="tel" required maxlength="13" autocomplete="off" placeholder="010-0000-0000"></label>
        <label>업무 권한<select name="role" class="select" required></select></label>
        <button class="btn btn-primary">등록 후 발급 준비</button>
      </form>
      <form class="row" data-panel="invite" hidden>
        <label>직원 이름<input class="input" name="name" maxlength="100" required></label>
        <label>직원 이메일<input class="input" name="email" type="email" maxlength="254" required></label>
        <label>업무 권한<select name="role" class="select" required></select></label>
        <button class="btn btn-primary">초대 메일 발송</button>
      </form>
      <div data-panel="batch" hidden></div>
      <div data-panel="test" id="test-accounts" hidden>
        <p>테스트 계정도 휴대폰 등록과 문자 인증이 필요합니다. 사용이 끝나면 목록에서 중지하세요.</p>
        <form class="row" id="test-account-form">
          <label>테스트 관리 코드<input class="input" name="username" required minlength="8" maxlength="32" pattern="test_[a-z0-9][a-z0-9_]{2,26}" placeholder="test_dispatch" autocomplete="off" autocapitalize="none"></label>
          <label>업무 권한<select class="select" name="role" required></select></label><button class="btn btn-primary">테스트 계정 발급</button>
        </form>
        <div id="test-account-result" hidden><p>관리 코드 <code data-username></code></p><p>비밀번호 <code data-password></code></p>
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
  let phones=new Map(),available=false,hideTimer;
  const phoneList=find('[data-phone-list]'),results=find('[data-results]');
  function clearResults(){
    clearTimeout(hideTimer);results.replaceChildren();find('[data-credentials]').hidden=true;
  }
  find('[data-hide]').onclick=clearResults;
  async function fetchPhones(){
    phones.clear();available=false;
    const response=await call('staff-day',{action:'list'});
    phones=new Map(response.rows.map(r=>[r.id,r]));available=true;
  }
  const selectable=()=>Array.from(phoneList.rows,tr=>tr.entry).filter(e=>e&&!e.pick.disabled);
  function refreshSelection(){
    const entries=selectable(),count=entries.filter(e=>e.pick.checked).length;
    find('[data-selection]').textContent='발급 가능 '+entries.length+'명 중 '+count+'명 선택';
    const issue=find('[data-issue-phone]');
    issue.disabled=!count;
    issue.textContent=count?count+'명 임시 비밀번호 발급':'선택 직원 임시 비밀번호 발급';
  }
  const groups={
    all:()=>true,
    team:e=>e.saved.org?.split('·')[0].trim()==='통합관제팀',
    new:e=>e.saved.state==='번호 등록',
    yard:e=>e.row.role==='field_inspector'&&e.saved.state==='번호 등록',
    clear:()=>false
  };
  for(const button of section.querySelectorAll('[data-group]')){
    button.onclick=()=>{
      for(const e of selectable())e.pick.checked=!!groups[button.dataset.group](e);
      refreshSelection();
    };
  }
  const orderedMembers=()=>directoryOrder(data.members,r=>phones.get(r.id)?.person||r.name,r=>r.email);
  function mobileRows(){
    phoneList.replaceChildren();
    refreshSelection();
    if(!available){cell(phoneList.insertRow(),'인증 서버 응답을 확인한 뒤 새로고침하세요.').colSpan=5;return;}
    for(const row of orderedMembers().filter(m=>m.active&&(m.role==='kgm_closing'||regularRoles.includes(m.role)||m.id===data.self&&m.role==='admin'||m.role==='field_inspector'&&phones.get(m.id)?.phone))){
      const saved=phones.get(row.id),tr=phoneList.insertRow();
      const name=saved?.person||row.name;
      const pick=document.createElement('input');pick.type='checkbox';pick.disabled=!saved?.phone;
      pick.onchange=refreshSelection;
      pick.setAttribute('aria-label',name+' 발급 선택');
      const input=document.createElement('input');input.type='tel';input.autocomplete='off';input.maxLength=13;
      if(row.role==='field_inspector'){input.readOnly=true;input.title='명부에서 확인한 현장검차 전용 번호입니다.';}
      input.className='input';input.value=saved?.phone||'';input.placeholder='010-0000-0000';input.setAttribute('aria-label',name+' 휴대폰');
      cell(tr,'').append(pick);cell(tr,name+(row.id===data.self?' (나)':''));cell(tr,saved?.org||label(row.role));cell(tr,'').append(input);
      cell(tr,saved?.state||'번호 미등록');
      tr.entry={row,saved,pick,input,name};
    }
    refreshSelection();
  }
  function processPhones(issue){return work(async()=>{
    if(!available)throw Error('새로고침 후 다시 확인하세요.');
    if(results.childElementCount)throw Error('앞서 발급된 결과를 전달한 후 숨기기를 눌러 주세요.');
    const entries=Array.from(phoneList.rows,tr=>tr.entry).map(e=>({...e,phone:e.input.value.trim().replace(/[ -]/g,'')}));
    const targets=entries.filter(e=>issue?!e.pick.disabled&&e.pick.checked:e.phone&&e.phone!==e.saved?.phone)
      .sort((a,b)=>Number(a.row.id===data.self)-Number(b.row.id===data.self));
    if(!targets.length)throw Error(issue?'발급 대상을 선택하세요.':'저장할 변경 번호가 없습니다.');
    if(issue&&targets.length>1&&entries.some(e=>e.phone!==(e.saved?.phone||'')))throw Error('번호 변경은 먼저 별도로 처리한 뒤 일괄 발급하세요.');
    for(const e of targets){
      if(!/^010[0-9]{8}$/.test(e.phone)||entries.filter(t=>t.phone===e.phone).length!==1)throw Error(e.name+' 번호의 길이와 중복을 확인하세요.');
      if(!issue&&e.saved&&e.saved.state!=='번호 등록')throw Error('전환한 직원은 변경된 번호를 확인한 후 해당 직원을 선택해 재발급하세요.');
      if(issue&&e.saved?.phone!==e.phone&&e.saved?.state==='번호 등록')throw Error('번호를 먼저 저장하세요.');
    }
    const reissue=targets.filter(e=>e.saved?.state!=='번호 등록').length;
    if(issue&&!confirm(targets.map(e=>e.name+(e.row.id===data.self?' (나)':'')+' · '+e.phone.slice(-4)).join('\n')+
      '\n총 '+targets.length+'명 (재발급 '+reissue+'명 포함)에게 각각 다른 임시 비밀번호를 발급할까요?\n기존 로그인과 이전 임시 비밀번호가 중단됩니다. 24시간 안에 본인에게 개별 전달하세요. 자동 문자 발송은 없습니다.'))return;
    let count=0;
    try{
      for(const e of targets){
        if(!section.isConnected)break;
        status.textContent=e.name+' 처리 중 · '+(count+1)+' / '+targets.length+'명';
        let result;
        try{
          result=await call('staff-day',{action:issue?'issue':'prepare',target:e.row.id,revision:e.saved?.revision,phone:e.phone});
          if(!result.ok||(issue&&!result.temp))throw Error('처리 결과 확인 필요');
        }catch(err){
          if(err.status===401||err.status===403||err.code==='42501')throw err;
          throw Error(e.name+' 처리 중 중단되었습니다. '+(err.message||'응답 확인 필요')+' 처리 상태를 확인하고 남은 직원만 선택하세요.');
        }
        count++;
        if(issue){
          const line=document.createElement('p'),secret=document.createElement('code');
          const toggle=action('보기',()=>{
            const show=!secret.textContent;
            secret.textContent=show?result.temp:'';
            toggle.textContent=show?'가리기':'보기';
          });
          toggle.setAttribute('aria-label',e.name+' 임시 비밀번호 표시 전환');
          line.append(e.name+' · '+e.phone.slice(-4)+'  ',toggle,' ',secret);results.append(line);
          find('[data-credentials]').hidden=false;
          clearTimeout(hideTimer);hideTimer=setTimeout(clearResults,300000);
        }
      }
    }finally{
      status.textContent=(issue?'임시 비밀번호 발급 ':'번호 저장 ')+count+' / '+targets.length+'명';
      try{await fetchPhones();}finally{mobileRows();paint();}
    }
  });}
  find('[data-save-phone]').onclick=()=>processPhones(false);
  find('[data-issue-phone]').onclick=()=>processPhones(true);
  function closeEditor(){editor?.remove();editor=null;}
  function closePanel(){
    panel.hidden=true;clearResults();phoneList.replaceChildren();
    for(const item of section.querySelectorAll('[data-panel]'))item.hidden=true;
    for(const trigger of section.querySelectorAll('[data-open]'))trigger.setAttribute('aria-expanded','false');
    register.reset();invite.reset();clearBatch();clearTest();
  }
  function openPanel(key){
    const target=find('[data-panel="'+key+'"]');
    const trigger=find('[data-open="'+key+'"]');
    closeEditor();closePanel();
    panel.hidden=false;target.hidden=false;if(key==='phones')mobileRows();
    trigger.setAttribute('aria-expanded','true');
    find('[data-title]').textContent=trigger.textContent;
    target.querySelector('input,textarea')?.focus();
  }
  function paint(){
    closeEditor();members.replaceChildren();
    if(!data)return;
    const term=search.value.trim().toLowerCase();
    const adminCount=data.members.filter(r=>r.role==='admin'&&r.active).length;
    const visible=orderedMembers().filter(r=>
      (!roleFilter.value||r.role===roleFilter.value)&&
      (!stateFilter.value||String(r.active)===stateFilter.value)&&
      matchMany(([r.name,displayLoginIdentity(r.email),phones.get(r.id)?.person,phones.get(r.id)?.org,phones.get(r.id)?.phone].join(' ')).toLowerCase(), term)
    );
    const active=data.members.filter(r=>r.active).length;
    find('[data-count]').textContent='조회 '+visible.length+'명 / 전체 '+data.members.length+'명 · 사용 중 '+active+' · 중지 '+(data.members.length-active);
    if(!visible.length)cell(members.insertRow(),'조건에 맞는 직원이 없습니다.').colSpan=6;
    for(const row of visible){
      const tr=members.insertRow(),type=accountType(row.email);
      const identity=displayLoginIdentity(row.email);
      const mobile=phones.get(row.id);
      const title=cell(tr,(mobile?.person||row.name)+(row.id===data.self?' (나)':''));
      title.className='t-title';
      if(mobile?.org){const org=document.createElement('div');org.className='small muted';org.textContent=mobile.org;title.append(org);}
      cell(tr,mobile?'010-****-'+mobile.phone.slice(-4)+(mobile.enrolled||identity.startsWith('mob_')||row.role==='field_inspector'?'':' · 기존 '+identity):identity);
      cell(tr,row.role==='field_inspector'?(mobile?.state|| (available?'검차 아이디 · 문자 불필요':'인증 방식 확인 필요')):mobile?.state||type);cell(tr,label(row.role));
      const badge=document.createElement('span');
      badge.className='badge '+(row.active?'green':'gray');
      badge.textContent=row.active?'사용 중':'중지';
      cell(tr,'').append(badge);
      const controls=cell(tr,'');
      const lastAdmin=row.role==='admin'&&row.active&&adminCount===1;
      controls.append(action('정보 수정',()=>edit(tr,row,lastAdmin),'btn-primary'));
      if(regularRoles.includes(row.role)&&row.id!==data.self){
        const permissions=action('메뉴 권한',()=>openStaffMenuRights({row,name:mobile?.person||row.name,roleLabel:label(row.role),rpc}),'btn-primary');
        permissions.disabled=!row.active;
        permissions.title=row.active?'기본 업무 및 추가 업무와 배차 등록·수정 권한을 설정합니다.':'중지된 계정은 재개 후 설정할 수 있습니다.';
        controls.append(permissions);
      }else if(['admin','field_inspector','executive_dashboard','kgm_closing'].includes(row.role)){
        const fixed=document.createElement('span');fixed.className='small muted';fixed.textContent='고정 권한';controls.append(fixed);
      }
      if(row.active&&(regularRoles.includes(row.role)||row.role==='kgm_closing')&&mobile?.enrolled&&type!=='테스트'&&row.id!==data.self){
        controls.append(action('비밀번호 초기화 · 문자',()=>resetBySms(row,mobile),'btn-primary'));
      }
      if(!lastAdmin&&roles[row.role]){
        controls.append(action(row.active?'중지':'재개',()=>work(()=>update(row,row.name,row.role,!row.active)),row.active?'btn-danger':''));
      }
      if(row.role!=='field_inspector'&&!mobile?.enrolled&&type==='이메일'&&row.active&&row.email?.includes('@')){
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

  function resetBySms(row,mobile){
    const who=(mobile.person||row.name)+' · 010-****-'+mobile.phone.slice(-4);
    if(busy||!confirm(who+'\n등록된 번호로만 재설정 코드를 보낼까요?\n문자 접수 시 기존 직원 로그인이 중지됩니다. 본인이 30분 안에 비밀번호 칸에 코드를 입력하고 문자 인증 후 새 비밀번호를 정해야 합니다.'))return;
    return work(async()=>{
      clearResults();
      const args={target:row.id,revision:mobile.revision};
      status.textContent=who+' · 문자 접수를 확인하고 있습니다.';
      let result;
      try{
        result=await call('staff-reset-send',args);
      }catch(e){
        if(e.code==='42501'||[401,403].includes(e.status))throw e;
        status.textContent='';
        throw Error('문자 처리 결과를 확인할 수 없습니다. 다시 보내기 전에 새로고침 후 개인 변경 대기 여부를 확인하세요.');
      }
      const outcome={
        accepted:'문자 접수 완료 · 30분 이내에 코드 입력 후 문자 인증과 새 비밀번호 설정이 필요합니다.',
        stale:'직원 정보가 바뀌었거나 인증 중입니다. 최신 정보를 확인하세요.',
        rejected:'문자 접수 실패 · 기존 비밀번호를 유지했습니다.',
        limit:'요청 제한 · 2분 간격, 시간당 3회까지 가능합니다.'
      };
      status.textContent=who+' · '+(outcome[result?.state]||'접수 미확인 · 바로 재발송하지 말고 새로고침 후 변경 상태를 확인하세요.');
      await load();
    });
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
    const allowed=row.role==='kgm_closing'?['kgm_closing']:accountType(row.email)==='테스트'?testRoles:['admin',...regularRoles];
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
    data=next;
    try{await fetchPhones();}catch{error.textContent='직원 인증 현황을 불러오지 못했습니다. 새로고침하세요.';}
    paint();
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
  find('[data-refresh]').onclick=()=>work(async()=>{closePanel();await load();});
  search.oninput=roleFilter.onchange=stateFilter.onchange=paint;
  register.onsubmit=e=>{
    e.preventDefault();
    const fields=register.elements;
    work(async()=>{
      const name=fields.name.value.trim(),phone=fields.phone.value.replace(/[ -]/g,''),role=fields.role.value;
      if(!name||!regularRoles.includes(role))throw Error('이름과 업무 권한을 확인하세요.');
      if(!available||!/^010[0-9]{8}$/.test(phone))throw Error('인증 서버와 휴대폰 번호를 확인하세요.');
      if([...phones.values()].some(r=>r.phone===phone))throw Error('등록된 번호입니다. 기존 직원 목록을 확인하세요.');
      if(data.members.some(r=>r.name===name&&r.role===role))throw Error('같은 이름과 권한의 계정이 있습니다. 기존 계정의 번호를 확인하세요.');
      if(!confirm(name+' · '+phone.slice(-4)+' · '+label(role)+' 직원으로 등록할까요? 임시 비밀번호는 별도로 발급합니다.'))return;
      const username=staffAccountId('mob_'+crypto.randomUUID().replaceAll('-','').slice(0,24));
      const result=await call('staff-issue-account',{name,username,role,password:'Aa9!'+crypto.randomUUID()});
      if(!result.ok)throw Error('계정 등록 상태를 확인하세요.');
      closePanel();search.value=roleFilter.value=stateFilter.value='';
      status.textContent='계정 생성 완료 · 번호 연결이 끝나지 않으면 휴대폰 등록에서 기존 직원을 선택하세요.';
      await load();
      const target=data.members.find(r=>r.email===username+'@mm-staff.invalid');
      if(!target||!available)throw Error('직원 목록에서 번호 연결을 확인하세요.');
      await call('staff-day',{action:'prepare',target:target.id,phone});
      await load();openPanel('phones');
      status.textContent='직원과 번호 등록 완료 · 발급 대상에 체크하세요.';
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
  const launch=find('[data-open="executives"]');
  const startBtn=find('[data-approve-intake]'), progress=find('[data-progress-intake]');
  const stateText={ready:'승인 대기',working:'등록 확인 중',sending:'전송 확인 중',accepted:'문자 접수 · 첫 로그인 대기',unknown:'처리 결과 확인 필요 · 재전송 보류',duplicate:'중복 · 발급 제외',expired:'기한 만료 · 초기화 필요',rejected:'문자 거절 · 관리자 확인 필요',complete:'본인 인증 완료'};
  let queue=[];
  async function intakeList(){
    queue=[];startBtn.disabled=true;
    const table=find('[data-exec-queue]');table.replaceChildren();
    progress.textContent='명단 조회 중…';
    const items=await rpc('mm_exec_intake');
    for(const item of items){
      const row=table.insertRow();
      cell(row,item.name+' '+item.title);cell(row,'끝 '+item.tail);cell(row,'경영진');
      const detail=cell(row,stateText[item.state]||'확인 필요');
      if(item.state==='ready')queue.push({item,detail});
    }
    startBtn.disabled=!queue.length;
    startBtn.textContent=queue.length?'대기 '+queue.length+'명 승인 및 초기 문자 발송':'발급 대기 없음';
    progress.textContent=items.length?'승인 대기 대상만 발급합니다. 문자 접수는 발송 요청이 접수된 상태입니다. 첫 로그인 후 본인 인증 완료로 바뀝니다.':'등록된 승인 대상이 없습니다.';
  }
  launch.onclick=()=>work(async()=>{openPanel('executives');await intakeList();});
  find('[data-refresh-intake]').onclick=()=>work(intakeList);
  startBtn.onclick=()=>work(async()=>{
    if(!queue.length||!confirm(queue.map(({item:r})=>r.name+' '+r.title+' · 끝 '+r.tail).join('\n')+
      '\n\n위 직원에게 경영진 권한을 부여하고 각자 등록된 휴대폰으로 최초 로그인용 유료 문자 한 건씩을 보낼까요?'))return;
    startBtn.disabled=true;
    const current=queue;queue=[];
    for(const {item,detail} of current){
      if(!section.isConnected)return;
      progress.textContent=item.name+' 계정 등록 및 문자 발송 중…';
      try{
        const result=await call('staff-first-login',{id:item.id});
        detail.textContent=stateText[result.state]||'처리 상태 재조회 필요';
      }catch(e){
        detail.textContent='처리 상태 재조회 필요';
        if(e.status===401||e.status===403||e.code==='42501')throw e;
      }
    }
    await intakeList();
    await load();
  });
  if(location.hash==='#/staff-accounts?setup=executive')await work(async()=>{openPanel('executives');await intakeList();});
}
