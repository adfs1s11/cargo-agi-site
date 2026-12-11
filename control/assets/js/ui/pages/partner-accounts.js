import {workspaceProfile,workspaceRpc,issuePartnerAccount} from '../../core/supabase-session.js';

function button(label,action,primary=false){
  const b=document.createElement('button');
  b.type='button';b.className=primary?'btn btn-primary':'btn';b.textContent=label;b.onclick=action;
  return b;
}
function cell(row,text){
  const td=row.insertCell();td.textContent=text;return td;
}
function mobile(input){
  const number=input.value.replace(/[\s-]/g,'');
  if(!/^010\d{8}$/.test(number))throw Error('휴대폰 번호를 010으로 시작하는 11자리로 입력하세요.');
  return number;
}

export default async function render(view){
  if(workspaceProfile()?.role!=='admin'){view.textContent='직원 관리자 계정으로 로그인하세요.';return;}
  view.innerHTML=`<section class="card card-pad"><div class="row-between"><h2>협력사 계정 관리</h2>
    <a class="btn" href="./partner/" target="_blank" rel="noopener">협력사 로그인 화면 ↗</a></div>
    <div class="row"><button class="btn btn-primary" data-new disabled>이메일 아이디 등록</button>
    <button class="btn" data-refresh>새로고침</button><a class="btn" href="#/partner-orders">협력사 오더</a></div>
    <form data-create hidden><h3>새 담당자 등록</h3><div class="row">
    <label>협력사 <select class="select" name="company" required></select></label>
    <label>이메일 아이디 <input class="input" type="email" name="email" maxlength="254" required autocomplete="off"></label>
    <label>문자 인증 휴대폰 <input class="input" type="tel" name="phone" required></label>
    <button class="btn btn-primary">등록 링크 발급</button><button type="button" class="btn" data-cancel>취소</button></div></form>
    <p role="status" data-status></p><div data-link></div>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>협력사</th><th>이메일 아이디</th><th>문자 인증 휴대폰</th><th>상태</th><th>계정 관리</th></tr></thead><tbody></tbody></table></div>
    <p>담당자는 처음 받은 등록 링크에서 비밀번호를 설정합니다. 로그인할 때마다 등록된 휴대폰으로 인증번호를 받습니다.</p>
    </section>`;
  const find=s=>view.querySelector(s),body=find('tbody'),create=find('[data-create]'),status=find('[data-status]'),linkBox=find('[data-link]'),add=find('[data-new]'),refresh=find('[data-refresh]');
  let editing=null,busy=false,companies=[],accounts=[];
  function closeEditor(){editing?.remove();editing=null;}
  function hideCreate(){create.reset();create.hidden=true;}
  async function reload(){
    const [names,rows]=await Promise.all([workspaceRpc('mm_partner_companies',{}),workspaceRpc('mm_partner_directory',{})]);
    if(!body.isConnected)return;
    companies=names;accounts=rows;
    create.elements.company.replaceChildren(new Option('업체 선택',''),...names.map(n=>new Option(n,n)));
    paint();
  }
  async function run(task){
    if(busy)return;busy=true;
    find('section').setAttribute('aria-busy','true');refresh.disabled=add.disabled=true;
    try{await task();}catch(e){status.textContent=e.message||'요청을 처리하지 못했습니다.';}
    finally{busy=false;refresh.disabled=false;add.disabled=!companies.length;view.querySelector('section')?.removeAttribute('aria-busy');}
  }
  function paint(){
    closeEditor();body.replaceChildren();
    for(const name of companies){
      const rows=accounts.filter(a=>a.partner===name);
      if(!rows.length){
        const tr=body.insertRow();cell(tr,name);cell(tr,'—');cell(tr,'—');cell(tr,'미등록');
        cell(tr,'').append(button('아이디 등록',()=>openCreate(name)));continue;
      }
      for(const a of rows){
        const tr=body.insertRow();cell(tr,name);cell(tr,a.email);
        cell(tr,a.phone?'010-••••-'+a.phone.slice(-4):'번호 등록 필요');
        cell(tr,!a.active?'중지':a.pending?'첫 비밀번호 설정 대기':!a.phone?'문자 인증 대기':'사용 중');
        const actions=cell(tr,'');
        actions.append(button(a.phone?'휴대폰 수정':'휴대폰 등록',()=>edit(tr,a,'phone'),!a.phone));
        if(a.active&&!a.pending)actions.append(button('비밀번호 변경',()=>edit(tr,a,'password')));
        if(a.active&&a.pending)actions.append(button('등록 링크 재발급',()=>openCreate(name,a)));
        for(const task of a.active?['중지']:['재개','삭제']){
          actions.append(button(task,()=>run(async()=>{
            if(!confirm(name+' · '+a.email+' 계정을 '+task+'할까요?'))return;
            if(task==='삭제')await workspaceRpc('mm_partner_admin_delete',{p_id:a.id,p_company:name,p_email:a.email});
            else await workspaceRpc('mm_partner_account',{p_partner:name,p_email:a.email,p_remove:task==='중지'});
            linkBox.replaceChildren();status.textContent=task+'했습니다.';await reload();
          })));
        }
      }
    }
  }
  function openCreate(name='',account=null){
    if(busy)return;closeEditor();hideCreate();linkBox.replaceChildren();create.hidden=false;
    create.elements.company.value=name;create.elements.email.value=account?.email||'';
    create.elements.phone.value=account?.phone||'';create.elements.email.focus();
  }
  function edit(row,a,type){
    if(busy)return;hideCreate();closeEditor();linkBox.replaceChildren();status.textContent='';
    editing=body.insertRow(row.sectionRowIndex+1);const area=editing.insertCell();area.colSpan=5;
    const form=document.createElement('form');form.className='row';area.append(form);
    const phone=type==='phone';
    form.innerHTML=phone?`<label>인증 휴대폰 <input class="input" type="tel" name="value" required></label>`:
      `<label>새 비밀번호 <input class="input" type="password" autocomplete="new-password" name="value" minlength="12" maxlength="72" required></label>
       <label>새 비밀번호 확인 <input class="input" type="password" autocomplete="new-password" name="repeat" required></label>`;
    const save=document.createElement('button');save.className='btn btn-primary';save.textContent='저장';
    form.append(save,button('취소',()=>{if(!busy)closeEditor();}));
    const input=form.elements.namedItem('value');if(phone)input.value=a.phone||'';input.focus();
    form.onsubmit=e=>{e.preventDefault();run(async()=>{
      if(phone)await workspaceRpc('mm_partner_mobile',{p_id:a.id,p_company:a.partner,p_email:a.email,p_phone:mobile(input),p_previous:a.phone});
      else{
        if(input.value!==form.elements.repeat.value)throw Error('두 비밀번호가 일치하지 않습니다.');
        await issuePartnerAccount({action:'changePassword',id:a.id,partner:a.partner,email:a.email,newPassword:input.value});
      }
      form.reset();closeEditor();status.textContent=a.partner+' · '+(phone?'인증 휴대폰을 저장했습니다.':'비밀번호를 변경했습니다. 다음 로그인부터 적용됩니다.');await reload();
    });};
  }
  add.onclick=()=>openCreate();find('[data-cancel]').onclick=()=>{if(!busy)hideCreate();};
  create.onsubmit=e=>{e.preventDefault();run(async()=>{
    const {company,email,phone}=create.elements;
    const result=await issuePartnerAccount({partner:company.value,email:email.value.trim(),phone:mobile(phone)});
    if(!result?.setupLink)throw Error('등록 링크를 확인하지 못했습니다.');
    hideCreate();linkBox.replaceChildren();status.textContent='발급했습니다. 아래 일회용 링크를 해당 담당자에게 개별 전달하세요.';
    const link=document.createElement('input');link.className='input';link.readOnly=true;link.value=result.setupLink;link.setAttribute('aria-label','일회용 등록 링크');link.onclick=()=>link.select();
    linkBox.append(link,button('링크 닫기',()=>linkBox.replaceChildren()));await reload();
  });};
  refresh.onclick=()=>run(async()=>{status.textContent='';linkBox.replaceChildren();await reload();});
  await run(reload);
}
